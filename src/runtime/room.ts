// One room carries both the page's live share and the app's own multiplayer, so one code
// does both. The page's messages are `{ page }` and the app's are `{ app }`, so they never mix.
import type { Peer, Room, SendTarget } from '../lib/mp/sigmoid.js';

type Held = { message: [unknown, string][]; track: [RTCTrackEvent, string][] };
type Channel = { held: Held; listening: { message: number; track: number } };
const channels = new WeakMap<Room, Channel>();

const isApp = (m: unknown): m is { app: unknown } =>
  typeof m == 'object' && m != null && 'app' in m;
const isPage = (m: unknown): m is { page: unknown } =>
  typeof m == 'object' && m != null && 'page' in m;

/**
 * Page side: call right after host()/join(), before any other handler. Page messages go to
 * `onPage`; the app's (and media) are kept until the app listens, since it loads later.
 */
export const bindRoom = (room: Room, onPage: (data: unknown, from: string) => void) => {
  const c: Channel = { held: { message: [], track: [] }, listening: { message: 0, track: 0 } };
  channels.set(room, c);
  const hold = <K extends keyof Held>(kind: K, item: Held[K][number]) => {
    if (!c.listening[kind] && c.held[kind].length < 500)
      (c.held[kind] as Held[K][number][]).push(item);
  };
  room.on('message', (m, from) => {
    if (isPage(m)) onPage(m.page, from);
    else if (isApp(m)) hold('message', [m.app, from]);
  });
  room.on('track', (e, from) => hold('track', [e, from]));
};

export type AppRoom = {
  readonly code: string;
  readonly id: string;
  readonly isHost: boolean;
  readonly peers: Peer[];
  send(data: unknown, target?: SendTarget): void;
  on(event: 'message', fn: (data: any, from: string) => void): () => void;
  on(event: 'join' | 'leave', fn: (peer: Peer) => void): () => void;
  on(event: 'track', fn: (event: RTCTrackEvent, from: string) => void): () => void;
  on(event: 'close', fn: (reason: string) => void): () => void;
  connection(peerId: string): RTCPeerConnection | undefined;
  close(): void;
};

/** The app's view of the page's room. Its handlers go away with `subs` (when the app's document does). */
export const appRoom = (room: Room, subs: Set<() => void>): AppRoom => {
  const c = channels.get(room);
  const on = (event: string, fn: (...args: any[]) => void) => {
    const off =
      event == 'message'
        ? room.on('message', (m, from) => isApp(m) && fn(m.app, from))
        : room.on(event as 'join', fn);
    let stop = off;
    if (c && (event == 'message' || event == 'track')) {
      const kind = event;
      c.listening[kind]++;
      const held = c.held[kind].splice(0);
      // After `on` returns, so the app finishes setting up first
      queueMicrotask(() => held.forEach((args) => fn(...args)));
      stop = () => (off(), c.listening[kind]--);
    }
    let done = false;
    const unsubscribe = () => {
      if (done) return;
      done = true;
      subs.delete(unsubscribe);
      stop();
    };
    subs.add(unsubscribe);
    return unsubscribe;
  };
  return Object.freeze({
    get code() {
      return room.code;
    },
    get id() {
      return room.id;
    },
    get isHost() {
      return room.isHost;
    },
    get peers() {
      return room.peers;
    },
    send: (data: unknown, target?: SendTarget) => room.send({ app: data }, target),
    on: on as AppRoom['on'],
    connection: (peerId: string) => room.connection(peerId),
    close: () => room.close(),
  });
};
