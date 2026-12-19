import { streamHackClub } from './openai';
import { streamAnthropic } from './anthropic';
import { errorText, type Chunk, type GenerateOptions, type Turn } from './types';

export type { Chunk, GenerateOptions, Turn, Part } from './types';

const clean = (messages: Turn[]) =>
  messages
    .map((m) => ({
      ...m,
      content:
        typeof m.content == 'string'
          ? m.content
          : m.content.filter((p) => p.type != 'text' || p.text.trim()),
    }))
    .filter((m) => m.content.length);

/**
 * One model call, streamed. Hack Club first when it's up; Claude models fall back to
 * Anthropic if Hack Club fails before sending anything.
 */
export async function* generate(
  o: GenerateOptions & { hackclub: boolean },
): AsyncGenerator<Chunk, void> {
  const opts = { ...o, messages: clean(o.messages) };
  const routes = [];
  if (o.hackclub) routes.push(streamHackClub);
  if (o.model.native && !SIGMOID_STRICT) routes.push(streamAnthropic);
  if (!routes.length) throw new Error("Hack Club is down and this model can't fall back");

  for (const [i, route] of routes.entries()) {
    let started = false;
    try {
      for await (const chunk of route(opts)) {
        started = true;
        yield chunk;
      }
      return;
    } catch (e) {
      if (o.signal?.aborted) throw e;
      const message = errorText(e instanceof Error ? e.message : e);
      if (started || i == routes.length - 1) throw new Error(message);
      console.warn('Falling back after:', message);
    }
  }
}
