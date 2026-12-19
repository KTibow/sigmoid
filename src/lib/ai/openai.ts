// OpenAI chat-completions over SSE, as Hack Club speaks it.
import proxy from './proxy.remote';
import { readSSE } from './sse';
import { HACKCLUB_URL, MAX_PRICE_FACTOR } from './catalog';
import { errorText, type Chunk, type GenerateOptions, type Turn } from './types';

const convert = (turn: Turn) => {
  if (typeof turn.content == 'string') return { role: turn.role, content: turn.content };
  return {
    role: turn.role,
    content: turn.content.map((p) =>
      p.type == 'text' ? p : { type: 'image_url', image_url: { url: p.url } },
    ),
  };
};

export async function* streamHackClub(o: GenerateOptions): AsyncGenerator<Chunk> {
  const body: Record<string, any> = {
    model: o.model.id,
    messages: [
      ...(o.system ? [{ role: 'system', content: o.system }] : []),
      ...o.messages.map(convert),
    ],
    stream: true,
    max_tokens: o.maxTokens ?? 8000,
  };
  const price = o.model.price;
  if (price && !o.model.free) {
    // "Nitro with max price": fastest endpoint that isn't much pricier than the reference
    const cap = (n: number) => Math.round(n * MAX_PRICE_FACTOR * 1000) / 1000;
    body.provider = {
      sort: 'throughput',
      max_price: { prompt: cap(price.input), completion: cap(price.output) },
    };
  }
  if (o.search) body.tools = [{ type: 'openrouter:web_search' }];

  const res = await proxy({ url: HACKCLUB_URL, body }, { signal: o.signal });

  const sources = new Map<string, string>();
  // Some models put their thinking in <think> tags instead of a separate field
  let inThink: boolean | undefined;
  for await (const { data } of readSSE(res.body!)) {
    if (data == '[DONE]') break;
    const json = JSON.parse(data);
    if (json.error) throw new Error(errorText(json.error));
    const choice = json.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta || {};
    const reasoning = delta.reasoning || delta.reasoning_content;
    if (reasoning) yield { type: 'reasoning', delta: reasoning };
    let text: string = delta.content || '';
    if (inThink === undefined && text.trim()) inThink = text.trimStart().startsWith('<think>');
    if (inThink && text) {
      const [thought, ...after] = text.replace('<think>', '').split('</think>');
      if (thought) yield { type: 'reasoning', delta: thought };
      text = after.join('</think>');
      if (after.length) inThink = false;
    }
    if (text) yield { type: 'text', delta: text };
    for (const image of delta.images || []) {
      const url = image.image_url?.url;
      if (url) yield { type: 'text', delta: `\n\n![Generated image](${url})\n\n` };
    }
    for (const a of delta.annotations || []) {
      if (a.type == 'url_citation')
        sources.set(a.url_citation.url, a.url_citation.title || a.url_citation.url);
    }
    if (choice.finish_reason == 'error') throw new Error('The model stopped with an error');
  }
  if (sources.size) {
    yield {
      type: 'text',
      delta:
        '\n\n**Sources**\n' + [...sources].map(([url, title]) => `- [${title}](${url})`).join('\n'),
    };
  }
}
