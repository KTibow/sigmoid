// sigmoid.fetch: HTTPS through pulsar (TLS terminates in libcurl wasm, so no CORS).
import { getSession } from './tunnel';

const NULL_BODY = [101, 204, 205, 304];

export const warmUp = () => getSession().catch(() => {});

export async function tunnelFetch(
  win: Window & typeof globalThis,
  input: string | URL | Request,
  init: RequestInit = {},
): Promise<Response> {
  let url: URL;
  if (input instanceof win.Request || input instanceof Request) {
    const req = input as Request;
    init = {
      method: req.method,
      headers: req.headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer(),
      redirect: req.redirect,
      signal: req.signal,
      ...init,
    };
    url = new URL(req.url);
  } else {
    url = new URL(String(input));
  }
  if (url.protocol != 'https:')
    throw new TypeError(`sigmoid.fetch only supports https: URLs (got ${url.href})`);

  const method = (init.method || 'GET').toUpperCase();
  const body =
    init.body != null && method != 'GET' && method != 'HEAD'
      ? await new Response(init.body as BodyInit).arrayBuffer()
      : undefined;
  const headers = [...new Headers(init.headers as HeadersInit)];

  const session = await getSession();
  const res: Response = await session.fetch(url.href, {
    method,
    headers,
    body,
    redirect: init.redirect ?? 'follow',
    signal: init.signal ?? undefined,
  });

  // Rebuild in the app's realm so `instanceof Response` etc. behave there.
  const out = new win.Response(NULL_BODY.includes(res.status) ? null : res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
  Object.defineProperties(out, {
    url: { value: res.url || url.href },
    redirected: { value: res.redirected },
  });
  return out;
}
