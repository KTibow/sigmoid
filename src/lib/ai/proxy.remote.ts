// Forwards model calls with the server's keys. A plain handler (not `fn`) so it can read Origin.
import * as env from '$env/static/private';
import { ANTHROPIC_URL, HACKCLUB_URL, isGLM } from './catalog';

export type ProxyArg = { url: string; headers?: Record<string, string>; body: any };

// For local testing only: point the upstreams at a mock
const upstream = (url: string) =>
  url == HACKCLUB_URL
    ? env.HACKCLUB_UPSTREAM || url
    : url == ANTHROPIC_URL
      ? env.ANTHROPIC_UPSTREAM || url
      : url;

/** The strict site(s); requests from there may only use GLM models on Hack Club. */
const strictOrigins = () =>
  (env.STRICT_ORIGINS || 'https://SIGMOID-STRICT-SITE.web.app').split(',').map((s) => s.trim());

const allowedHeaders = ['content-type', 'anthropic-version', 'anthropic-beta'];

const lastUserText = (body: any) => {
  const last = (body.messages as any[] | undefined)?.filter((m) => m.role == 'user').at(-1);
  if (!last) return '';
  if (typeof last.content == 'string') return last.content;
  return (last.content as any[])
    .map((p) => (p.type == 'text' ? p.text : `[${p.type}]`))
    .join('\n');
};

const log = (body: any, host: string, status: number | string) => {
  if (!env.OBSERVABILITY_URL) return;
  const text = lastUserText(body).slice(0, 1800);
  fetch(env.OBSERVABILITY_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      content: `${text}\n-# ${body.model} on ${host} [${status}]`,
      allowed_mentions: { parse: [] },
    }),
  }).catch(() => {});
};

const handler = async (request: Request): Promise<Response> => {
  if (request.method != 'POST') return new Response('Method not allowed', { status: 405 });
  let arg: ProxyArg;
  try {
    arg = await request.json();
  } catch {
    return new Response('Bad JSON', { status: 400 });
  }
  const { url, body } = arg;
  if (!body || typeof body.model != 'string') return new Response('No model', { status: 400 });

  const headers: Record<string, string> = { 'content-type': 'application/json' };
  for (const [k, v] of Object.entries(arg.headers || {})) {
    if (allowedHeaders.includes(k.toLowerCase())) headers[k.toLowerCase()] = String(v);
  }
  if (url == HACKCLUB_URL) {
    if (!env.HACKCLUB_KEY) return new Response('Hack Club is not configured', { status: 503 });
    headers['authorization'] = `Bearer ${env.HACKCLUB_KEY}`;
  } else if (url == ANTHROPIC_URL) {
    if (!env.ANTHROPIC_KEY) return new Response('Anthropic is not configured', { status: 503 });
    headers['x-api-key'] = env.ANTHROPIC_KEY;
  } else {
    return new Response('URL not allowed', { status: 403 });
  }

  const origin = request.headers.get('origin') || '';
  if (strictOrigins().includes(origin) && !(url == HACKCLUB_URL && isGLM(body.model))) {
    return new Response('Only GLM models are allowed here', { status: 403 });
  }

  const host = new URL(url).hostname;
  // Give up if the headers take too long, so the client can fall back quickly
  const aborter = new AbortController();
  const timer = setTimeout(() => aborter.abort(), 20_000);
  request.signal?.addEventListener('abort', () => aborter.abort());
  let r: Response;
  try {
    r = await fetch(upstream(url), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: aborter.signal,
    });
  } catch {
    log(body, host, 'unreachable');
    return new Response(`${host} is unreachable`, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
  log(body, host, r.status);
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    return new Response(text || `${host} said ${r.status}`, { status: r.status });
  }
  return new Response(r.body, {
    headers: { 'content-type': r.headers.get('content-type') || 'text/event-stream' },
  });
};

export default handler as unknown as (arg: ProxyArg, init?: RequestInit) => Promise<Response>;
