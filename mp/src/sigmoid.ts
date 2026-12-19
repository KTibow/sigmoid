// sigmoid multiplayer: rooms with 4-digit codes, signaled over nostr, data + media over WebRTC.
import { Keys, Pool, DEFAULT_RELAYS, KIND, utf8, unutf8, type NEvent } from "./nostr";

export { DEFAULT_RELAYS };

export interface Peer {
  id: string;
  name: string;
}
export interface Options {
  /** Your display name, shown to others in `room.peers`. */
  name?: string;
  /** Namespace for codes, so different apps never meet. Host and joiners must use the same value. */
  app?: string;
  /** Host only: ask for a specific 4-digit code. Rejects if it is taken. */
  code?: string;
  /** Override the nostr relays used for signaling. */
  relays?: string[];
  /** Override STUN (and add TURN) servers. */
  iceServers?: RTCIceServer[];
  /** Join only: give up after this many ms (default 20000). */
  timeout?: number;
}
export type SendTarget = string | { to?: string; lossy?: boolean };
type Events = {
  message: (data: any, from: string) => void;
  join: (peer: Peer) => void;
  leave: (peer: Peer) => void;
  track: (event: RTCTrackEvent, from: string) => void;
  close: (reason: string) => void;
};

export const HOST = "host";
const ICE: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  { urls: "stun:stun.cloudflare.com:3478" },
];
const CHUNK = 16 * 1024;
const PROBE_MS = 1500;
const HELLO_EVERY_MS = 2500;
const BIN = "\u0000b";

const tagFor = (app: string, code: string) => ["x", `sigmoid1:${app}:${code}`];
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rid = () => Math.random().toString(36).slice(2, 8);
const normCode = (code: string) => {
  const c = String(code).replace(/\D/g, "");
  if (c.length !== 4) throw new Error(`sigmoid: room codes are 4 digits, got "${code}"`);
  return c;
};

// ---- message framing ----
// frame = [u32 header length][header JSON][body JSON][binary blobs...]
// Binary values anywhere in the data are lifted out of the JSON and appended raw.
function encode(header: any, data?: unknown): Uint8Array {
  const blobs: Uint8Array[] = [];
  let body = new Uint8Array(0);
  if (data !== undefined) {
    const json = JSON.stringify(data, (_k, v) => {
      if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
        const b = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
        blobs.push(b);
        return { [BIN]: blobs.length - 1 };
      }
      return v;
    });
    body = utf8(json ?? "null");
    header = { ...header, j: body.length, bl: blobs.map((b) => b.length) };
  }
  return reframe(header, body, ...blobs);
}
function reframe(header: any, ...parts: Uint8Array[]): Uint8Array {
  const h = utf8(JSON.stringify(header));
  const out = new Uint8Array(4 + h.length + parts.reduce((n, p) => n + p.length, 0));
  new DataView(out.buffer).setUint32(0, h.length);
  out.set(h, 4);
  let o = 4 + h.length;
  for (const p of parts) out.set(p, o), (o += p.length);
  return out;
}
function decodeHeader(frame: Uint8Array): [any, Uint8Array] {
  const n = new DataView(frame.buffer, frame.byteOffset).getUint32(0);
  return [JSON.parse(unutf8(frame.subarray(4, 4 + n))), frame.subarray(4 + n)];
}
function decodeBody(h: any, rest: Uint8Array): unknown {
  const blobs: Uint8Array[] = [];
  let o = h.j;
  for (const len of h.bl || []) blobs.push(rest.slice(o, o + len)), (o += len);
  return JSON.parse(unutf8(rest.subarray(0, h.j)), (_k, v) =>
    v && typeof v === "object" && BIN in v ? blobs[v[BIN]] : v,
  );
}

// Non-trickle ICE: wait for gathering, but not for the full timeout. Chrome often never reaches
// "complete" (unreachable IPv6 STUN), so stop shortly after the first public (srflx/relay) candidate.
function waitGathered(pc: RTCPeerConnection, cap = 2000): Promise<void> {
  return new Promise((res) => {
    if (pc.iceGatheringState === "complete") return res();
    const t = setTimeout(res, cap);
    const done = () => (clearTimeout(t), res());
    pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && done());
    pc.addEventListener("icecandidate", (e) => {
      if (!e.candidate) done();
      else if (e.candidate.type === "srflx" || e.candidate.type === "relay") setTimeout(done, 250);
    });
  });
}

/** One RTCPeerConnection to one peer, with perfect-negotiation renegotiation for media. */
class Link {
  pc: RTCPeerConnection;
  dc?: RTCDataChannel;
  lossy?: RTCDataChannel;
  private queue: Uint8Array<ArrayBuffer>[] = [];
  private makingOffer = false;
  private ignoreOffer = false;
  /** Signaling path for renegotiation; set once the link can carry it. */
  signal?: (d: any) => void;
  dead = false;
  name?: string;
  onDead = () => {};
  onFrame = (_f: Uint8Array) => {};

  constructor(
    public peerId: string,
    private polite: boolean,
    ice: RTCIceServer[],
    withData: boolean,
    onTrack: (e: RTCTrackEvent, from: string) => void,
  ) {
    const pc = (this.pc = new RTCPeerConnection({ iceServers: ice }));
    if (withData) {
      this.dc = this.channel(pc.createDataChannel("sigmoid", { negotiated: true, id: 0 }));
      this.lossy = this.channel(
        pc.createDataChannel("sigmoid-lossy", { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 }),
      );
      this.dc.onclose = () => this.kill();
    }
    pc.ontrack = (e) => onTrack(e, peerId);
    pc.onnegotiationneeded = async () => {
      if (!this.signal) return;
      try {
        this.makingOffer = true;
        await pc.setLocalDescription();
        this.signal({ description: pc.localDescription });
      } catch (err) {
        console.warn("sigmoid: renegotiation failed", err);
      } finally {
        this.makingOffer = false;
      }
    };
    pc.onicecandidate = (e) => e.candidate && this.signal?.({ candidate: e.candidate });
    let timer: any;
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      clearTimeout(timer);
      if (s === "failed" || s === "closed") this.kill();
      else if (s === "disconnected") timer = setTimeout(() => this.kill(), 5000);
    };
  }

  private channel(dc: RTCDataChannel) {
    dc.binaryType = "arraybuffer";
    dc.bufferedAmountLowThreshold = 256 * 1024;
    dc.onbufferedamountlow = dc.onopen = () => this.pump();
    let parts: Uint8Array[] = [];
    dc.onmessage = (e) => {
      const b = new Uint8Array(e.data);
      parts.push(b.subarray(1));
      if (b[0] === 0) {
        const all = parts.length === 1 ? parts[0] : concat(parts);
        parts = [];
        try {
          this.onFrame(all);
        } catch (err) {
          console.error("sigmoid: bad message", err);
        }
      }
    };
    return dc;
  }

  /** Reliable, ordered send of one frame, split into chunks with back-pressure. */
  send(frame: Uint8Array, lossy = false) {
    if (this.dead) return;
    if (lossy && this.lossy?.readyState === "open" && frame.length < CHUNK) {
      const b = new Uint8Array(frame.length + 1);
      b.set(frame, 1);
      return this.lossy.send(b);
    }
    for (let o = 0; o < frame.length || o === 0; o += CHUNK) {
      const end = Math.min(o + CHUNK, frame.length);
      const b = new Uint8Array(end - o + 1);
      b[0] = end < frame.length ? 1 : 0;
      b.set(frame.subarray(o, end), 1);
      this.queue.push(b);
      if (end === frame.length) break;
    }
    this.pump();
  }

  private pump() {
    const dc = this.dc;
    if (!dc || dc.readyState !== "open") return;
    while (this.queue.length && dc.bufferedAmount < 1024 * 1024) dc.send(this.queue.shift()!);
  }

  async onSignal({ description, candidate }: any) {
    const pc = this.pc;
    try {
      if (description) {
        const collision = description.type === "offer" && (this.makingOffer || pc.signalingState !== "stable");
        this.ignoreOffer = !this.polite && collision;
        if (this.ignoreOffer) return;
        await pc.setRemoteDescription(description);
        if (description.type === "offer") {
          await pc.setLocalDescription();
          this.signal?.({ description: pc.localDescription });
        }
      } else if (candidate) {
        await pc.addIceCandidate(candidate).catch((e) => {
          if (!this.ignoreOffer) throw e;
        });
      }
    } catch (err) {
      console.warn("sigmoid: signaling error", err);
    }
  }

  opened(): Promise<void> {
    const dc = this.dc!;
    return new Promise((res, rej) => {
      if (dc.readyState === "open") return res();
      dc.addEventListener("open", () => res());
      const prev = this.onDead;
      this.onDead = () => (prev(), rej(new Error("connection failed")));
    });
  }

  kill() {
    if (this.dead) return;
    this.dead = true;
    this.pc.close();
    this.onDead();
  }
}

function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) out.set(p, o), (o += p.length);
  return out;
}

export class Room {
  /** Your peer id. The host's id is always "host". */
  id: string;
  /** The 4-digit room code. */
  code: string;
  isHost: boolean;
  name: string;
  /** Host only: set true to turn away new joiners. */
  locked = false;
  closed = false;
  private others = new Map<string, Peer>();
  private links = new Map<string, Link>();
  private handlers: { [K in keyof Events]?: Events[K][] } = {};
  private backlog: [keyof Events, any[]][] = [];
  /** @internal */ pool?: Pool;
  /** @internal */ ice: RTCIceServer[];
  private onUnload = () => this.close();

  /** @internal */
  constructor(id: string, code: string, name: string, ice: RTCIceServer[]) {
    this.id = id;
    this.code = code;
    this.isHost = id === HOST;
    this.name = name;
    this.ice = ice;
    addEventListener("pagehide", this.onUnload);
  }

  /** Everyone in the room except you. */
  get peers(): Peer[] {
    return [...this.others.values()];
  }
  peer(id: string): Peer | undefined {
    return id === this.id ? { id, name: this.name } : this.others.get(id);
  }

  on<K extends keyof Events>(event: K, fn: Events[K]): () => void {
    (this.handlers[event] ||= [] as any).push(fn);
    if (event === "message" || event === "track") {
      const keep = this.backlog.filter(([e]) => e !== event);
      const due = this.backlog.filter(([e]) => e === event);
      this.backlog = keep;
      for (const [, args] of due) (fn as any)(...args);
    }
    return () => this.off(event, fn);
  }
  off<K extends keyof Events>(event: K, fn: Events[K]) {
    this.handlers[event] = (this.handlers[event] || []).filter((f) => f !== fn) as any;
  }
  /** @internal */
  emit<K extends keyof Events>(event: K, ...args: Parameters<Events[K]>) {
    const hs = this.handlers[event];
    // Messages/tracks that arrive before anyone listens are kept and replayed to the first listener.
    if (!hs?.length) {
      if ((event === "message" || event === "track") && this.backlog.length < 1000) this.backlog.push([event, args]);
      return;
    }
    for (const h of [...hs])
      try {
        (h as any)(...args);
      } catch (err) {
        console.error(err);
      }
  }

  /**
   * Send to everyone (default), or to one peer: `send(data, peerId)`.
   * `send(data, { to, lossy: true })` uses an unordered, no-retransmit channel (for small, frequent updates).
   */
  send(data: unknown, target?: SendTarget) {
    if (this.closed) return;
    const { to, lossy } = typeof target === "string" ? { to: target } : target || {};
    if (to === this.id) return;
    if (this.isHost) {
      const frame = encode({ t: "m", f: HOST }, data ?? null);
      if (to) this.links.get(to)?.send(frame, lossy);
      else for (const l of this.links.values()) l.send(frame, lossy);
    } else {
      this.links.get(HOST)?.send(encode({ t: "m", to, l: lossy ? 1 : 0 }, data ?? null), lossy);
    }
  }

  /**
   * The RTCPeerConnection to a peer, for media: `room.connection(id).addTrack(track, stream)`.
   * Renegotiation is automatic. Guests get a direct connection to other guests on demand
   * (signaled through the host); data messages always go through the host.
   */
  connection(peerId: string): RTCPeerConnection | undefined {
    if (peerId === this.id || this.closed) return;
    const l = this.links.get(peerId) || (this.others.has(peerId) && !this.isHost ? this.direct(peerId) : undefined);
    return l?.pc;
  }

  private direct(peerId: string): Link {
    const l = new Link(peerId, this.id < peerId, this.ice, false, (e, f) => this.emit("track", e, f));
    l.signal = (d) => this.links.get(HOST)?.send(encode({ t: "sig", to: peerId, d }));
    l.onDead = () => this.links.get(peerId) === l && this.links.delete(peerId);
    this.links.set(peerId, l);
    return l;
  }

  /** @internal Wire a connected data link into the room. */
  attach(l: Link) {
    this.links.set(l.peerId, l);
    l.signal = (d) => l.send(encode({ t: "sig", d }));
    l.onFrame = (f) => this.onFrame(l, f);
    l.onDead = () => this.drop(l);
  }

  private onFrame(l: Link, frame: Uint8Array) {
    const [h, rest] = decodeHeader(frame);
    if (this.isHost) {
      const from = l.peerId;
      if (h.t === "m") {
        if (!h.to || h.to === HOST) this.emit("message", decodeBody(h, rest), from);
        if (h.to !== HOST) {
          const out = reframe({ ...h, f: from, to: undefined }, rest);
          for (const [id, other] of this.links) if (id !== from && (!h.to || h.to === id)) other.send(out, !!h.l);
        }
      } else if (h.t === "sig") {
        if (h.to) this.links.get(h.to)?.send(encode({ t: "sig", f: from, d: h.d }));
        else l.onSignal(h.d);
      } else if (h.t === "bye") l.kill();
      return;
    }
    // guest: everything comes from the host link
    if (h.t === "m") this.emit("message", decodeBody(h, rest), h.f || HOST);
    else if (h.t === "sig") {
      if (!h.f) l.onSignal(h.d);
      else if (this.others.has(h.f)) (this.links.get(h.f) || this.direct(h.f)).onSignal(h.d);
    } else if (h.t === "join") {
      this.others.set(h.peer.id, h.peer);
      this.emit("join", h.peer);
    } else if (h.t === "leave") {
      const p = this.others.get(h.id);
      this.links.get(h.id)?.kill();
      if (p) this.others.delete(h.id), this.emit("leave", p);
    } else if (h.t === "welcome") {
      this.welcome?.(h);
    }
  }
  /** @internal */ welcome?: (h: any) => void;

  /** @internal Host: a guest's data channel just opened. */
  admit(l: Link, name: string) {
    const peer = { id: l.peerId, name };
    this.attach(l);
    l.send(encode({ t: "welcome", id: peer.id, peers: [{ id: HOST, name: this.name }, ...this.peers] }));
    for (const [id, other] of this.links) if (id !== peer.id) other.send(encode({ t: "join", peer }));
    this.others.set(peer.id, peer);
    this.emit("join", peer);
  }

  /** @internal */ addPeer(p: Peer) {
    this.others.set(p.id, p);
  }

  private drop(l: Link) {
    if (this.links.get(l.peerId) !== l) return;
    this.links.delete(l.peerId);
    if (!this.isHost) return this.close("host left");
    const p = this.others.get(l.peerId);
    if (!p) return;
    this.others.delete(l.peerId);
    for (const other of this.links.values()) other.send(encode({ t: "leave", id: p.id }));
    this.emit("leave", p);
  }

  /** Host only: disconnect a guest. */
  kick(peerId: string) {
    if (this.isHost) this.links.get(peerId)?.kill();
  }

  /** Leave the room. If the host closes, the room ends for everyone. */
  close(reason = "closed") {
    if (this.closed) return;
    this.closed = true;
    removeEventListener("pagehide", this.onUnload);
    this.pool?.close();
    for (const l of this.links.values()) {
      l.onDead = () => {};
      l.kill();
    }
    this.links.clear();
    this.others.clear();
    this.emit("close", reason);
  }
}

/** Create a room. Resolves once a free 4-digit code is reserved (about 2 s). */
export async function host(opts: Options = {}): Promise<Room> {
  const app = opts.app || "";
  const keys = new Keys();
  const pool = new Pool(opts.relays || DEFAULT_RELAYS, true);
  try {
    await pool.ready;
  } catch (e) {
    pool.close();
    throw e;
  }
  const fixed = opts.code != null ? normCode(opts.code) : null;

  // Pick a code nobody is hosting: announce a probe, listen for a live host (or a rival probe) answering.
  let code = "";
  for (let attempt = 0; ; attempt++) {
    code = fixed || String(Math.floor(Math.random() * 10000)).padStart(4, "0");
    let taken = false;
    const stop = pool.sub([{ kinds: [KIND], "#x": [tagFor(app, code)[1]] }, { kinds: [KIND], "#p": [keys.pk] }], (e) => {
      if (e.pubkey === keys.pk) return;
      if (e.content === "taken" || e.content === "probe") taken = true;
    });
    // Probe twice so relays that connected late hear it too.
    pool.pub(await keys.event([tagFor(app, code)], "probe"));
    await delay(PROBE_MS / 2);
    pool.pub(await keys.event([tagFor(app, code), ["n", rid()]], "probe"));
    await delay(PROBE_MS / 2);
    stop();
    if (!taken || attempt >= 4) break;
    if (fixed) {
      pool.close();
      throw new Error(`sigmoid: room code ${code} is already in use`);
    }
  }

  const room = new Room(HOST, code, opts.name || "Host", opts.iceServers || ICE);
  room.pool = pool;
  // Joiners mid-handshake, by their nostr pubkey.
  const pending = new Map<string, { link: Link; offer?: NEvent }>();

  pool.sub([{ kinds: [KIND], "#x": [tagFor(app, code)[1]] }, { kinds: [KIND], "#p": [keys.pk] }], async (e) => {
    if (room.closed || e.pubkey === keys.pk) return;
    if (e.content === "probe") return pool.pub(await keys.event([["p", e.pubkey]], "taken"));
    const p = pending.get(e.pubkey);
    if (e.content === "hello") {
      if (p) return p.offer && pool.pub(p.offer); // they may have missed our offer
      if (room.locked || pending.size >= 20) return;
      // A new joiner: offer them a connection, sealed to their key.
      let id = rid();
      while (room.peer(id)) id = rid();
      const link = new Link(id, false, room.ice, true, (ev, f) => room.emit("track", ev, f));
      const entry: { link: Link; offer?: NEvent } = { link };
      pending.set(e.pubkey, entry);
      const timer = setTimeout(() => link.kill(), 30000);
      link.onDead = () => (pending.delete(e.pubkey), clearTimeout(timer));
      link.opened().then(
        () => {
          clearTimeout(timer);
          pending.delete(e.pubkey);
          if (room.closed) link.kill();
          else room.admit(link, String(link.name || "Guest").slice(0, 100));
        },
        () => {},
      );
      await link.pc.setLocalDescription();
      await waitGathered(link.pc);
      if (link.dead) return;
      const sealed = await keys.seal(e.pubkey, { t: "offer", sdp: link.pc.localDescription!.sdp });
      pool.pub((entry.offer = await keys.event([["p", e.pubkey]], sealed)));
      return;
    }
    if (!p) return;
    let msg: any;
    try {
      msg = await keys.open(e.pubkey, e.content);
    } catch {
      return;
    }
    if (msg.t !== "answer" || p.link.pc.signalingState !== "have-local-offer") return;
    p.link.name = msg.name;
    await p.link.pc.setRemoteDescription({ type: "answer", sdp: msg.sdp }).catch(() => p.link.kill());
  });
  return room;
}

/** Join a room by its 4-digit code. Resolves once connected to the host. */
export async function join(code: string, opts: Options = {}): Promise<Room> {
  code = normCode(code);
  const app = opts.app || "";
  const timeout = opts.timeout ?? 20000;
  const ice = opts.iceServers || ICE;
  const keys = new Keys();
  const pool = new Pool(opts.relays || DEFAULT_RELAYS, false);
  let done = false;
  let hostPk = "";
  let link: Link | undefined;
  let answer: NEvent | undefined;
  let timer: any;
  try {
    return await new Promise<Room>((resolve, reject) => {
      const fail = (msg: string) => reject(new Error(`sigmoid: ${msg}`));
      timer = setTimeout(
        () => fail(hostPk ? "found the room but could not connect (a firewall may be blocking peer-to-peer)" : `no room with code ${code}`),
        timeout,
      );
      pool.ready.catch((e) => reject(e));
      pool.sub([{ kinds: [KIND], "#p": [keys.pk] }], async (e) => {
        if (hostPk) return; // first host to answer wins
        let msg: any;
        try {
          msg = await keys.open(e.pubkey, e.content);
        } catch {
          return;
        }
        if (msg.t !== "offer" || hostPk) return;
        hostPk = e.pubkey;
        const room = new Room("", code, opts.name || "Guest", ice);
        const l = (link = new Link(HOST, true, ice, true, (ev, f) => room.emit("track", ev, f)));
        room.welcome = (h) => {
          room.id = h.id;
          for (const p of h.peers) room.addPeer(p);
          done = true;
          resolve(room);
        };
        room.attach(l);
        l.onDead = () => (done ? room.close("host left") : fail("connection to host failed"));
        try {
          await l.pc.setRemoteDescription({ type: "offer", sdp: msg.sdp });
          await l.pc.setLocalDescription();
          await waitGathered(l.pc);
          const sealed = await keys.seal(hostPk, { t: "answer", sdp: l.pc.localDescription!.sdp, name: room.name });
          pool.pub((answer = await keys.event([["p", hostPk]], sealed)));
        } catch (err) {
          fail("connection setup failed: " + err);
        }
      });
      (async () => {
        await pool.ready.catch(() => {});
        // Relays don't store ephemeral events, so repeat until a host answers (and our answer lands).
        while (!done) {
          if (!hostPk) pool.pub(await keys.event([tagFor(app, code), ["n", rid()]], "hello"));
          else if (answer) pool.pub(answer);
          await delay(HELLO_EVERY_MS);
        }
      })();
    });
  } catch (e) {
    link?.kill();
    throw e;
  } finally {
    done = true;
    clearTimeout(timer);
    pool.close();
  }
}
