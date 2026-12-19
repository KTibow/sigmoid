// One shared pulsar connection + libcurl session for the whole host page.
import { connectDirect, connectNostr, libcurlTransport } from '@abndnce/pulsar-client';
import { libcurl } from 'libcurl.js';
import libcurlWasmUrl from 'libcurl.js/libcurl.wasm?url';

import { config } from './config';

type Conn = Awaited<ReturnType<typeof connectDirect>>;
let wasm: Promise<void> | undefined;
let conn: Promise<Conn> | undefined;
let session: any;

const alive = (c: Conn) => c.pc.connectionState == 'connected' && c.keepalive.readyState == 'open';

function drop() {
  conn?.then((c) => c.close()).catch(() => {});
  conn = undefined;
  session?.close();
  session = undefined;
}

const CONNECT_TIMEOUT = 8000;

// Gives up after CONNECT_TIMEOUT with a clear error (a dead server otherwise hangs for a long time);
// a connection that turns up after that is closed.
const open = () =>
  new Promise<Conn>((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reject(
        new Error(
          `sigmoid: couldn't connect to the network tunnel within ${CONNECT_TIMEOUT / 1000} s. It may be down; try again later.`,
        ),
      );
    }, CONNECT_TIMEOUT);
    connect().then(
      (c) => {
        if (late) return c.close();
        clearTimeout(timer);
        resolve(c);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });

const connect = async () => {
  const PULSAR = config.pulsar;
  const c = /^(pulsar)?[0-9a-f]{4}$/i.test(PULSAR)
    ? await connectNostr(PULSAR.replace(/^pulsar/i, ''))
    : await connectDirect(PULSAR.split(':')[0], +(PULSAR.split(':')[1] || 4393));
  c.pc.addEventListener('connectionstatechange', () => {
    if (['failed', 'disconnected', 'closed'].includes(c.pc.connectionState)) drop();
  });
  const factory = libcurlTransport(c.pc);
  // libcurl does `new transport(url)`, so this must be a constructible function, not an arrow
  (libcurl as any).transport = function (url: string) {
    return factory(url);
  };
  libcurl.set_websocket('wss://pulsar-tunnel.local/');
  return c;
};

/** Resolves to a libcurl HTTPSession routed through pulsar, (re)connecting as needed. */
export async function getSession() {
  wasm ??= libcurl.load_wasm(libcurlWasmUrl).catch((e: unknown) => {
    wasm = undefined;
    throw e;
  });
  const c = (conn ??= open().catch((e) => {
    conn = undefined;
    throw e;
  }));
  const [, ready] = await Promise.all([wasm, c]);
  if (!alive(ready)) {
    drop();
    return getSession();
  }
  return (session ??= new libcurl.HTTPSession());
}

export { libcurl };
