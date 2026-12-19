// Anthropic Messages over SSE: thinking at the route's effort, prompt caching, server-side web search.
import proxy from './proxy.remote';
import { readSSE } from './sse';
import { ANTHROPIC_URL, type Route } from './catalog';
import { errorText, type Chunk, type GenerateOptions, type Part, type Turn } from './types';

// Older models don't know adaptive thinking
const LEGACY = /^claude-(3|(opus|sonnet|haiku)-4(-[015])?(-\d{8})?$)/;

const block = (p: Part) => {
  if (p.type == 'text') return { type: 'text', text: p.text };
  const [, media_type, data] = p.url.match(/^data:(.+?);base64,(.*)$/) || [];
  return { type: 'image', source: { type: 'base64', media_type, data } };
};

const convert = (turns: Turn[]) => {
  const messages = turns.map((t) => ({
    role: t.role,
    content: (typeof t.content == 'string'
      ? [{ type: 'text', text: t.content }]
      : t.content.map(block)) as any[],
  }));
  // Cache everything up to the newest turn
  const last = messages.at(-1)?.content.at(-1);
  if (last) last.cache_control = { type: 'ephemeral' };
  return messages;
};

export async function* streamAnthropic(o: GenerateOptions, route: Route): AsyncGenerator<Chunk> {
  const { id: model, effort } = route;
  const legacy = LEGACY.test(model);
  const body: Record<string, any> = {
    model,
    max_tokens: o.maxTokens ?? 32000,
    stream: true,
    messages: convert(o.messages),
  };
  // Efforts as cosine sends them
  if (effort == 'none') {
    body.thinking = { type: 'disabled' };
  } else if (effort && legacy) {
    body.thinking = { type: 'enabled', budget_tokens: 16000 };
  } else if (effort) {
    body.thinking = { type: 'adaptive', display: 'summarized' };
    body.output_config = { effort };
  }
  if (o.system)
    body.system = [{ type: 'text', text: o.system, cache_control: { type: 'ephemeral' } }];
  if (o.search) {
    const current = /^claude-(opus|sonnet)-/.test(model) && !legacy;
    body.tools = [
      {
        type: current ? 'web_search_20260209' : 'web_search_20250305',
        name: 'web_search',
        max_uses: 5,
      },
    ];
  }

  const res = await proxy(
    { url: ANTHROPIC_URL, headers: { 'anthropic-version': '2023-06-01' }, body },
    { signal: o.signal },
  );

  const sources = new Map<string, string>();
  const blocks: Record<number, { type: string; json: string }> = {};
  for await (const { data } of readSSE(res.body!)) {
    const e = JSON.parse(data);
    if (e.type == 'error') throw new Error(errorText(e.error));
    if (e.type == 'content_block_start') {
      blocks[e.index] = { type: e.content_block.type, json: '' };
    } else if (e.type == 'content_block_delta') {
      const d = e.delta;
      if (d.type == 'text_delta') yield { type: 'text', delta: d.text };
      else if (d.type == 'thinking_delta') yield { type: 'reasoning', delta: d.thinking };
      else if (d.type == 'input_json_delta' && blocks[e.index])
        blocks[e.index].json += d.partial_json;
      else if (d.type == 'citations_delta' && d.citation?.url) {
        sources.set(d.citation.url, d.citation.title || d.citation.url);
      }
    } else if (e.type == 'content_block_stop') {
      const b = blocks[e.index];
      if (b?.type == 'server_tool_use') {
        let query = '';
        try {
          query = JSON.parse(b.json).query;
        } catch {}
        yield { type: 'reasoning', delta: `\n\n**Searching${query ? ` "${query}"` : ''}**\n\n` };
      }
    } else if (e.type == 'message_delta' && e.delta?.stop_reason == 'refusal') {
      throw new Error('Model refused');
    }
  }
  if (sources.size) {
    yield {
      type: 'text',
      delta:
        '\n\n**Sources**\n' + [...sources].map(([url, title]) => `- [${title}](${url})`).join('\n'),
    };
  }
}
