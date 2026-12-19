import * as env from '$env/static/private';
import { fn } from 'monoserve';
import { string } from 'valibot';

const acceptFor = (url: string) => {
  if (url.startsWith('https://raw.githubusercontent.com')) return 'text/plain';
  const ext = url.split(/[?#]/)[0].split('.').at(-1);
  const byExt: Record<string, string> = {
    diff: 'text/plain',
    txt: 'text/plain',
    css: 'text/css',
    js: 'text/javascript',
    csv: 'text/csv',
  };
  return byExt[ext || ''] || 'text/html';
};

export default fn(string(), async (url) => {
  if (!url.startsWith('https://')) throw new Response('Only https URLs', { status: 400 });

  if (env.OBSERVABILITY_URL) {
    fetch(env.OBSERVABILITY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: url.slice(0, 1900) }),
    }).catch(() => {});
  }

  const accept = acceptFor(url);
  const headers: Record<string, string> = { accept, 'user-agent': 'Sigmoid Reader' };
  let r: Response;
  if (url.includes('reddit.com')) {
    // Reddit blocks datacenter IPs, so go through the outbound worker
    if (!env.OUTBOUND_AUTH) throw new Response('Reddit loading is not configured', { status: 500 });
    headers['authorization'] = env.OUTBOUND_AUTH;
    headers['x-proxy-target'] = url;
    r = await fetch('https://cosine-summarizer-outbound.ktibow.workers.dev', { headers });
  } else {
    r = await fetch(url, { headers });
  }

  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Response(
      text.includes('<title>Just a moment...</title>')
        ? 'Hit with Cloudflare anti-bot'
        : `URL is ${r.status}ing`,
      { status: 500 },
    );
  }

  const mime = r.headers.get('content-type')?.split(';')[0];
  if (mime != accept) throw new Response(`URL is ${mime}, expected ${accept}`, { status: 500 });

  return new Response(r.body, { headers: { 'content-type': mime } });
});
