// Host side of the sigmoid app runtime. This module is tiny; the tunnel (libcurl wasm)
// and the web proxy (scramjet) are dynamic imports that load on first use.
//
// The heavy parts run in the *host* window, not in the app iframe: the scramjet
// controller needs an http(s) location (a blob:/srcdoc document can't resolve its
// /web/ URLs), and one pulsar connection can then serve every app run.
import { config } from './config';
import type { Room } from '../lib/mp/sigmoid.js';
import { appRoom, type AppRoom } from './room';

export { bindRoom } from './room';

export type SigmoidWebFrame = {
  iframe: HTMLIFrameElement;
  go(url: string): void;
  readonly url: string;
};

export type Sigmoid = {
  fetch(input: string | URL, init?: RequestInit): Promise<Response>;
  web(url: string, element?: Element): Promise<SigmoidWebFrame>;
  /** The page's room (the one its share code opens), started if needed */
  room(): Promise<AppRoom>;
};

/** Gives apps the page's room; without one, apps can't be multiplayer */
let getRoom: (() => Promise<Room>) | undefined;

const KEY = '__sigmoidRuntime';

const attach = (win: Window & typeof globalThis): Sigmoid => {
  // The room belongs to the page and outlives the app's document (it's replaced on every
  // edit and while generating), so only the app's handlers go away with it.
  const subs = new Set<() => void>();
  win.addEventListener('pagehide', () => subs.forEach((off) => off()));
  return Object.freeze({
    fetch: (input, init) => import('./fetch').then((m) => m.tunnelFetch(win, input, init)),
    web: (url, element) => import('./web').then((m) => m.openWeb(win, url, element)),
    room: async () => {
      if (!getRoom) throw new Error("Multiplayer isn't available here");
      return appRoom(await getRoom(), subs);
    },
  });
};

/** Call once in the host page. */
export const installRuntime = ({
  room,
  ...options
}: Partial<typeof config> & { room?: () => Promise<Room> } = {}) => {
  Object.assign(config, options);
  getRoom = room;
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
