// Minimal nostr client: ephemeral events only, a pool of relays, ECDH-sealed contents.
import { schnorr, getSharedSecret, utils } from "@noble/secp256k1";

/** Ephemeral (20000-29999) so relays forward but never store. Not used by pulsar (24393/34393). */
export const KIND = 25817;

export const DEFAULT_RELAYS = [
  "wss://relay.ru.ac.th",
  "wss://relay.dyne.org",
  "wss://relayone.soundhsa.com",
  "wss://relay.kilombino.com",
  "wss://relay1.privkey.io",
  "wss://strfry.bonsai.com",
];

export interface NEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}
export type Filter = Record<string, unknown>;

const te = new TextEncoder();
const td = new TextDecoder();
export const utf8 = (s: string) => te.encode(s);
export const unutf8 = (b: Uint8Array) => td.decode(b);
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => Uint8Array.from(s.match(/../g) || [], (h) => parseInt(h, 16));
const b64 = (b: Uint8Array) => btoa(Array.from(b, (c) => String.fromCharCode(c)).join(""));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const subtle = () => crypto.subtle;

/** A throwaway keypair: signs events and derives per-peer AES-GCM keys (ECDH -> HKDF). */
export class Keys {
  sk = utils.randomSecretKey();
  pk = hex(schnorr.getPublicKey(this.sk));
  private aes = new Map<string, Promise<CryptoKey>>();

  async event(tags: string[][], content: string): Promise<NEvent> {
    const e = { pubkey: this.pk, created_at: Math.floor(Date.now() / 1000), kind: KIND, tags, content };
    const ser = JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]);
    const id = new Uint8Array(await subtle().digest("SHA-256", utf8(ser)));
    const sig = await schnorr.signAsync(id, this.sk);
    return { ...e, id: hex(id), sig: hex(sig) };
  }

  private key(peer: string): Promise<CryptoKey> {
    let k = this.aes.get(peer);
    if (!k) {
      k = (async () => {
        const shared = getSharedSecret(this.sk, unhex("02" + peer)).slice(1);
        const base = await subtle().importKey("raw", shared, "HKDF", false, ["deriveKey"]);
        return subtle().deriveKey(
          { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: utf8("sigmoid-signal-v1") },
          base,
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"],
        );
      })();
      this.aes.set(peer, k);
    }
    return k;
  }

  async seal(peer: string, obj: unknown): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(
      await subtle().encrypt({ name: "AES-GCM", iv }, await this.key(peer), utf8(JSON.stringify(obj))),
    );
    const out = new Uint8Array(13 + ct.length);
    out[0] = 1;
    out.set(iv, 1);
    out.set(ct, 13);
    return b64(out);
  }

  /** Throws if the content wasn't sealed for us by `peer`. */
  async open(peer: string, content: string): Promise<any> {
    const raw = unb64(content);
    if (raw[0] !== 1) throw new Error("bad version");
    const pt = await subtle().decrypt({ name: "AES-GCM", iv: raw.slice(1, 13) }, await this.key(peer), raw.slice(13));
    return JSON.parse(unutf8(new Uint8Array(pt)));
  }
}

/** Connects to every relay at once; publishes to all, merges and de-duplicates what they send back. */
export class Pool {
  private sockets: WebSocket[] = [];
  private subs = new Map<string, { filters: Filter[]; cb: (e: NEvent) => void }>();
  private seen = new Set<string>();
  private closed = false;
  private n = 0;
  /** Recently published events, replayed to relays that connect late. */
  private recent: NEvent[] = [];
  /** Resolves once any relay is open; rejects if every relay fails. */
  ready: Promise<void>;
  private resolveReady!: () => void;

  constructor(
    private urls: string[],
    private persistent: boolean,
  ) {
    let failed = 0;
    let rejectReady!: (e: Error) => void;
    this.ready = new Promise((res, rej) => ((this.resolveReady = res), (rejectReady = rej)));
    this.ready.catch(() => {});
    for (const url of urls)
      this.open(url, 0, () => {
        if (++failed === urls.length) rejectReady(new Error("sigmoid: could not reach any signaling relay"));
      });
  }

  private open(url: string, attempt: number, onFail?: () => void) {
    if (this.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      onFail?.();
      return;
    }
    let opened = false;
    this.sockets.push(ws);
    ws.onopen = () => {
      opened = true;
      attempt = 0;
      for (const [id, s] of this.subs) ws.send(JSON.stringify(["REQ", id, ...s.filters]));
      for (const e of this.recent) ws.send(JSON.stringify(["EVENT", e]));
      this.resolveReady();
    };
    ws.onmessage = (m) => {
      let msg: any;
      try {
        msg = JSON.parse(m.data);
      } catch {
        return;
      }
      if (msg[0] !== "EVENT") return;
      const sub = this.subs.get(msg[1]);
      const e = msg[2] as NEvent;
      if (!sub || !e || typeof e.id !== "string" || this.seen.has(e.id)) return;
      this.seen.add(e.id);
      sub.cb(e);
    };
    ws.onclose = () => {
      this.sockets = this.sockets.filter((s) => s !== ws);
      if (!opened && attempt === 0) onFail?.();
      if (this.persistent && !this.closed)
        setTimeout(() => this.open(url, attempt + 1), Math.min(30000, 2000 * 2 ** attempt));
    };
  }

  sub(filters: Filter[], cb: (e: NEvent) => void): () => void {
    const id = "s" + ++this.n;
    this.subs.set(id, { filters, cb });
    this.each(["REQ", id, ...filters]);
    return () => {
      this.subs.delete(id);
      this.each(["CLOSE", id]);
    };
  }

  pub(e: NEvent) {
    this.seen.add(e.id);
    const old = Date.now() / 1000 - 8;
    this.recent = [...this.recent.filter((r) => r.created_at > old && r.id !== e.id), e];
    this.each(["EVENT", e]);
  }

  private each(msg: unknown[]) {
    const s = JSON.stringify(msg);
    for (const ws of this.sockets) if (ws.readyState === 1) ws.send(s);
  }

  close() {
    this.closed = true;
    for (const ws of this.sockets) ws.close();
    this.sockets = [];
  }
}
