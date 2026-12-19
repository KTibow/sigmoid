/// <reference lib="webworker" />
// Service worker for sigmoid.web, registered by the host at /web/worker.js with scope /web/.
// It forwards /web/<controller>/<frame>/... requests to the scramjet controller in the host
// window (via a MessagePort that controller sends on init).
// @ts-expect-error untyped
import sc from '@mercuryworkshop/scramjet-controller/dist/controller.sw.js';
declare const self: ServiceWorkerGlobalScope;

const { shouldRoute, route } = sc;
const SCOPE = new URL(self.registration.scope).pathname;

self.addEventListener('install', () => void self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Controllers only live in this worker's memory. If the browser stopped the worker, a request
// can arrive before any controller has re-registered: ask every same-origin window (the host is
// *not* controlled by this worker, hence includeUncontrolled) to re-send its init, then wait.
let reviving: Promise<void> | undefined;
const revive = (e: FetchEvent) =>
  (reviving ??= (async () => {
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      c.postMessage({ $controller$swrevive: {} });
    for (let i = 0; i < 60 && !shouldRoute(e); i++) await new Promise((r) => setTimeout(r, 50));
  })().finally(() => (reviving = undefined)));

self.addEventListener('fetch', (e) => {
  const path = new URL(e.request.url).pathname;
  if (!path.startsWith(SCOPE) || path == SCOPE + 'worker.js') return;
  e.respondWith(
    (async () => {
      if (!shouldRoute(e)) await revive(e);
      if (shouldRoute(e)) return route(e);
      return new Response('sigmoid.web: this proxied page lost its controller; reload the app.', {
        status: 503,
        headers: { 'content-type': 'text/plain' },
      });
    })(),
  );
});
