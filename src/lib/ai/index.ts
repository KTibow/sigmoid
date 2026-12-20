import { streamHackClub } from './openai';
import { streamAnthropic } from './anthropic';
import { errorText, type Chunk, type GenerateOptions, type Turn } from './types';
import type { Route } from './catalog';
import { fallbackRoute, hackclubCapped } from './models.svelte';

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
 * One model call, streamed. Hack Club first when it's up, over the model's endpoints fastest
 * first; Claude models fall back to Anthropic if Hack Club fails before sending anything.
 */
export async function* generate(
  o: GenerateOptions & { hackclub: boolean },
): AsyncGenerator<Chunk, void> {
  const opts = { ...o, messages: clean(o.messages) };
  const routes: { hackclub: boolean; run: () => AsyncGenerator<Chunk> }[] = [];
  // One Hack Club request per model and effort, listing its endpoints in order
  const tries: Route[][] = [];
  const hackclub = o.model.routes.filter((r) => r.via == 'hackclub');
  for (const r of hackclub.toSorted((a, b) => a.speed - b.speed)) {
    const last = tries.find((t) => t[0].id == r.id && t[0].effort == r.effort);
    if (last) last.push(r);
    else tries.push([r]);
  }
  if (o.hackclub)
    for (const t of tries) routes.push({ hackclub: true, run: () => streamHackClub(opts, t) });
  if (!SIGMOID_STRICT)
    for (const r of o.model.routes.filter((r) => r.via == 'anthropic'))
      routes.push({ hackclub: false, run: () => streamAnthropic(opts, r) });
  // A model only Hack Club serves falls back to Claude, so a Hack Club outage doesn't stop chat
  const fallback = fallbackRoute();
  if (!SIGMOID_STRICT && fallback && !o.model.routes.some((r) => r.via == 'anthropic'))
    routes.push({ hackclub: false, run: () => streamAnthropic(opts, fallback) });
  if (!routes.length) throw new Error('Hack Club is down');

  for (const [i, route] of routes.entries()) {
    // Only text counts: a route that fails while still thinking can still fall back
    let started = false;
    try {
      for await (const chunk of route.run()) {
        if (chunk.type == 'text') started = true;
        yield chunk;
      }
      if (!started) throw new Error('Empty reply');
      return;
    } catch (e) {
      if (o.signal?.aborted) throw e;
      const message = errorText(e instanceof Error ? e.message : e);
      if (route.hackclub && /spending limit/i.test(message)) hackclubCapped();
      if (started || i == routes.length - 1) throw new Error(message);
      console.warn('Falling back after:', message);
    }
  }
}
