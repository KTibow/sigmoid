// sigmoid.web: full browsing of a site in a frame via scramjet, with requests going
// through the same pulsar tunnel. The /web/ service worker routes the frame's requests
// back to the scramjet controller, which lives here in the host window.
import scramjetUrl from '@scramjet-dist/scramjet.js?url';
import scramjetWasmUrl from '@scramjet-dist/scramjet.wasm?url';
import injectUrl from '@mercuryworkshop/scramjet-controller/dist/controller.inject.js?url';
import { getSession, libcurl } from './tunnel';

export const SCOPE = '/web/';
const SW_URL = '/web/worker.js';

type RawHeaders = [string, string][];

// scramjet-controller's ProxyTransport, backed by libcurl-over-pulsar (from 0k's tunnel.ts).
const transport = {
  ready: true,
  async init() {},
  async request(
    remote: URL,
    method: string,
    body: BodyInit | null,
    headers: RawHeaders,
    signal?: AbortSignal,
  ) {
    try {
      const session = await getSession();
      const res = await session.fetch(remote.href, {
        method,
        headers,
        body:
          body && method != 'GET' && method != 'HEAD'
            ? await new Response(body).arrayBuffer()
            : undefined,
        redirect: 'manual',
        signal,
      });
      return {
        status: res.status,
        statusText: res.statusText,
        headers: Array.isArray(res.raw_headers) ? res.raw_headers : [...res.headers],
        body: res.body ?? new ArrayBuffer(0),
      };
    } catch (e) {
      const msg = `sigmoid.web: tunnel request failed: ${e instanceof Error ? e.message : e}`;
      return {
        status: 502,
        statusText: 'Bad Gateway',
        headers: [['content-type', 'text/plain']],
        body: msg,
      };
    }
  },
  connect(
    url: URL,
    protocols: string[],
    requestHeaders: RawHeaders,
    onopen: (protocol: string, extensions: string) => void,
    onmessage: (data: any) => void,
    onclose: (code: number, reason: string) => void,
    onerror: (error: string) => void,
  ) {
    let socket: WebSocket | undefined;
    let closed = false;
    void getSession().then(
      () => {
        if (closed) return;
        const s: WebSocket = (socket = new libcurl.WebSocket(url.href, protocols, {
          headers: requestHeaders,
        }));
        s.binaryType = 'arraybuffer';
        s.onopen = () => onopen('', '');
        s.onclose = (e) => onclose(e.code, e.reason);
        s.onerror = () => onerror('tunnel websocket failed');
        s.onmessage = (e) => onmessage(e.data);
      },
      (e) => {
        onerror(String(e));
        onclose(1011, String(e));
      },
    );
    return [
      (data: any) => {
        if (data instanceof Blob) void data.arrayBuffer().then((b) => socket?.send(b));
        else socket?.send(data);
      },
      (code: number, reason: string) => {
        closed = true;
        socket?.close(code, reason);
      },
    ] as [(data: any) => void, (code: number, reason: string) => void];
  },
};

const loadScript = (src: string) =>
  new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`failed to load ${src}`));
    document.head.append(s);
  });

const activeWorker = (reg: ServiceWorkerRegistration) =>
  new Promise<ServiceWorker>((resolve) => {
    if (reg.active) return resolve(reg.active);
    const sw = (reg.installing || reg.waiting)!;
    sw.addEventListener('statechange', () => {
      if (sw.state == 'activated') resolve(sw);
    });
  });

let controller: Promise<any> | undefined;
const getController = () =>
  (controller ??= (async () => {
    // The host page is outside the scope, so it's never controlled and
    // navigator.serviceWorker.ready never resolves here: wait on the registration.
    const reg = await navigator.serviceWorker.register(SW_URL, { scope: SCOPE });
    await activeWorker(reg);
    await loadScript(scramjetUrl); // defines globalThis.$scramjet, needed before the controller loads
    const { default: sc } =
      await import('@mercuryworkshop/scramjet-controller/dist/controller.api.js');
    const abs = (u: string) => new URL(u, location.href).href;
    sc.config.prefix = SCOPE;
    sc.config.scramjetPath = abs(scramjetUrl);
    sc.config.wasmPath = abs(scramjetWasmUrl);
    sc.config.injectPath = abs(injectUrl);
    const c = new sc.Controller({
      // always talk to the current active worker, so an updated SW still gets re-inits
      serviceworker: {
        postMessage: (m: unknown, t?: any) => reg.active!.postMessage(m, t),
      } as unknown as ServiceWorker,
      transport,
    });
    await c.wait();
    return c;
  })().catch((e) => {
    controller = undefined;
    throw e;
  }));

export const warmUp = () => Promise.all([getController(), getSession()]).catch(() => {});

export async function openWeb(win: Window & typeof globalThis, url: string, element?: Element) {
  const doc = win.document;
  let iframe: HTMLIFrameElement;
  if (element?.tagName == 'IFRAME') {
    iframe = element as HTMLIFrameElement;
  } else {
    iframe = doc.createElement('iframe');
    iframe.style.cssText = element
      ? 'border:0;width:100%;height:100%;display:block'
      : 'border:0;position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;background:#fff';
    (element ?? doc.body).append(iframe);
  }
  const c = await getController();
  void getSession().catch(() => {}); // start the tunnel alongside the first navigation
  const frame = c.createFrame(iframe);
  frame.go(new URL(url).href);
  return {
    iframe,
    go: (u: string) => frame.go(new URL(u).href),
    get url() {
      try {
        return (globalThis as any).$scramjet.unrewriteUrl(
          iframe.contentWindow!.location.href,
          frame.context,
        );
      } catch {
        return url;
      }
    },
  };
}
