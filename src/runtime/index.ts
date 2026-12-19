// Host side of the sigmoid app runtime. This module is tiny; the tunnel (libcurl wasm)
// and the web proxy (scramjet) are dynamic imports that load on first use.
//
// The heavy parts run in the *host* window, not in the app iframe: the scramjet
// controller needs an http(s) location (a blob:/srcdoc document can't resolve its
// /web/ URLs), and one pulsar connection can then serve every app run.
import { config } from './config';
import { host, join, type Options, type Room } from '../lib/mp/sigmoid.js';

export type SigmoidWebFrame = {
  iframe: HTMLIFrameElement;
  go(url: string): void;
  readonly url: string;
};

export type Sigmoid = {
  fetch(input: string | URL, init?: RequestInit): Promise<Response>;
  web(url: string, element?: Element): Promise<SigmoidWebFrame>;
  room: {
    host(opts?: Options): Promise<Room>;
    join(code: string, opts?: Options): Promise<Room>;
  };
};

/** Default namespace for apps' room codes (apps can pass their own `app`). */
const ROOM_APP = 'sigmoid-app';

const KEY = '__sigmoidRuntime';

const attach = (win: Window & typeof globalThis): Sigmoid => {
  // Rooms live in the host window, so close them when the app's document goes away
  // (it's replaced on every edit and while generating).
  const rooms = new Set<Room>();
  win.addEventListener('pagehide', () => rooms.forEach((r) => r.close('app closed')));
  const track = async (p: Promise<Room>) => {
    const room = await p;
    rooms.add(room);
    room.on('close', () => rooms.delete(room));
    return room;
  };
  return Object.freeze({
    fetch: (input, init) => import('./fetch').then((m) => m.tunnelFetch(win, input, init)),
    web: (url, element) => import('./web').then((m) => m.openWeb(win, url, element)),
    room: Object.freeze({
      host: (opts?: Options) => track(host({ app: ROOM_APP, ...opts })),
      join: (code: string, opts?: Options) => track(join(code, { app: ROOM_APP, ...opts })),
    }),
  });
};

/** Call once in the host page. */
export const installRuntime = (options: Partial<typeof config> = {}) => {
  Object.assign(config, options);
  (window as any)[KEY] = { attach };
};

/** Start loading the heavy parts ahead of time (optional). */
export const preload = (what: { fetch?: boolean; web?: boolean } = { fetch: true }) => {
  if (what.fetch) void import('./fetch').then((m) => m.warmUp());
  if (what.web) void import('./web').then((m) => m.warmUp());
};

// A classic inline script, so `sigmoid` exists before any of the app's own scripts run.
const BOOT = `<script>window.sigmoid=parent.${KEY}.attach(window)</script>`;

/** Put the runtime bootstrap at the top of a generated app's HTML. */
export const withRuntime = (html: string) => {
  for (const re of [/<head\b[^>]*>/i, /<html\b[^>]*>/i, /<!doctype[^>]*>/i]) {
    const m = re.exec(html);
    if (m) return html.slice(0, m.index + m[0].length) + BOOT + html.slice(m.index + m[0].length);
  }
  return BOOT + html;
};
