// Sigmoid's model list, made at build time so the page never asks a server for it: which models
// Hack Club and Anthropic serve (provider-mappings), with Singularity Index scores, OpenRouter's
// reasoning efforts and context windows, and OpenRouter's recent speeds. The site redeploys
// nightly, so new models show up within a day.
import { THINKING, type Model, type Route } from '../src/lib/ai/catalog.ts';

const MAPPINGS = 'https://kendell.dev/provider-mappings';
const OPENROUTER = 'https://openrouter.ai/api/v1/models';
// Hack Club's account only routes frontier labs' models to endpoints on OpenRouter's ZDR list
const ZDR = 'https://openrouter.ai/api/v1/endpoints/zdr';
const ZDR_AUTHORS = ['anthropic', 'openai', 'google', 'x-ai'];
// Only routes inside the US, and Hack Club's proxy is in Germany
const GEOBLOCKED = /^meta\/muse-spark-1\.1/;
const SI = 'https://singularityindex.xyz';
// Priors shares SI's model ids and links many of them to OpenRouter
const PRIORS = 'https://mypriors.com/api/snapshot';
const HACKCLUB_HOST = 'ai.hackclub.com';
const ANTHROPIC_HOST = 'api.anthropic.com';

type Row = { model: string; main?: string; free?: boolean; mode?: string };
type Info = {
  name: string;
  input?: string[];
  output?: string[];
  reference_price?: { output: number };
};
type Speed = { provider: string; tps?: number; latency_ms?: number };
type ORModel = {
  id: string;
  context_length?: number;
  reasoning?: { mandatory?: boolean; supported_efforts?: string[] } | null;
};
type SIModels = { items: { id: string; name: string; si: number; ranked: boolean }[] };
type SIEfforts = { models: Record<string, { profiles: Record<string, { si: number }> }> };
type Priors = {
  snapshot: {
    models: { id: string; aliases?: string[] }[];
    variants: { id: string; modelId: string }[];
    observations: { benchmarkId: string; variantId: string; sourceUrl?: string }[];
  };
};

const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_ORDER = ['none', ...EFFORTS];
const DEFAULT_CONTEXT = 128_000;
const DEFAULT_TPS = 40;
const DEFAULT_TTFB = 1000;
const TOKENS = { direct: 100, thinking: 300 };
// With no score at effort none, take the lowest score minus this
const NONE_PENALTY = 5;

const thinks = (effort?: string | null) =>
  effort != null && effort != 'none' && effort != 'minimal';
const scoreAt = (si: Record<string, number>, effort?: string | null) => {
  const values = Object.values(si);
  if (!thinks(effort)) return si.none ?? si.minimal ?? Math.min(...values) - NONE_PENALTY;
  if (si[effort!] != null) return si[effort!];
  const want = EFFORTS.indexOf(effort!);
  const nearest = EFFORTS.filter((e) => si[e] != null).sort(
    (a, b) => Math.abs(EFFORTS.indexOf(a) - want) - Math.abs(EFFORTS.indexOf(b) - want),
  )[0];
  return si[nearest] ?? si.default ?? Math.max(...values);
};

const getJSON = async <T>(url: string): Promise<T> => {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return (await r.json()) as T;
};

/** OpenRouter's efforts for a model. Optional reasoning can be turned off even when OpenRouter
 * leaves "none" out; reasoning with no effort control is an on(/off) toggle */
const effortsOf = (m?: ORModel): (string | null)[] => {
  const r = m?.reasoning;
  if (!r) return [null];
  const efforts = new Set((r.supported_efforts || []).filter((e) => EFFORT_ORDER.includes(e)));
  if (!efforts.size) return r.mandatory ? ['medium'] : ['none', 'medium'];
  if (r.mandatory) efforts.delete('none');
  else efforts.add('none');
  return EFFORT_ORDER.filter((e) => efforts.has(e));
};

/** Singularity Index scores by effort (or one "default"), for each model id SI ranks */
const siScores = async (models: { id: string; name: string }[]) => {
  const [siModels, siEfforts, { snapshot }] = await Promise.all([
    getJSON<SIModels>(`${SI}/api/v1/models.json`),
    getJSON<SIEfforts>(`${SI}/data/efforts.json`),
    getJSON<Priors>(PRIORS),
  ]);
  const scores = new Map<string, Record<string, number>>();
  for (const m of siModels.items) {
    if (!m.ranked) continue;
    const profiles = Object.entries(siEfforts.models[m.id]?.profiles || {});
    scores.set(
      m.id,
      profiles.length
        ? Object.fromEntries(profiles.map(([effort, p]) => [effort, p.si]))
        : { default: m.si },
    );
  }

  // Priors' own OpenRouter links first, then names and ids ignoring case and punctuation
  const variantModel = new Map(snapshot.variants.map((v) => [v.id, v.modelId]));
  const bySlug = new Map<string, string>();
  for (const o of snapshot.observations) {
    const slug = o.sourceUrl?.match(/^https:\/\/openrouter\.ai\/([^/?#]+\/[^/?#]+)$/)?.[1];
    const mid = variantModel.get(o.variantId);
    if (slug && mid && o.benchmarkId.startsWith('openrouter-')) bySlug.set(slug, mid);
  }
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliases = new Map(snapshot.models.map((m) => [m.id, m.aliases || []]));
  const byKey = new Map<string, string>();
  for (const m of siModels.items) {
    if (!scores.has(m.id)) continue;
    for (const n of [m.name, m.id, m.id.replace(/^aa-/, ''), ...(aliases.get(m.id) || [])])
      if (!byKey.has(key(n))) byKey.set(key(n), m.id);
  }

  const out = new Map<string, Record<string, number>>();
  for (const { id, name } of models) {
    const slug = bySlug.get(id);
    const mid =
      (slug && scores.has(slug) ? slug : undefined) ??
      [name, id.split('/').at(-1)!, id.replace('/', '-')]
        .map((n) => byKey.get(key(n)))
        .find(Boolean);
    if (mid) out.set(id, scores.get(mid)!);
  }
  return out;
};

/** A host's main id for each model it serves (not a free tier, fixed mode or variant) */
const mainIds = (rows: Record<string, Row>) => {
  const ids = new Map<string, string>();
  for (const [id, row] of Object.entries(rows))
    if (!row.main && !row.free && !row.mode && !ids.has(row.model)) ids.set(row.model, id);
  return ids;
};

export const buildModels = async (): Promise<Model[]> => {
  const [hosts, infos, speeds, openrouter, zdr] = await Promise.all([
    getJSON<Record<string, Record<string, Row>>>(`${MAPPINGS}/model-hosts.json`),
    getJSON<Record<string, Info>>(`${MAPPINGS}/models.json`),
    // Speeds are a nicety: without them every model gets the default
    getJSON<{ models: Record<string, Speed[]> }>(`${MAPPINGS}/speeds.json`).catch(() => ({
      models: {} as Record<string, Speed[]>,
    })),
    getJSON<{ data: ORModel[] }>(OPENROUTER),
    getJSON<{ data: { model_id: string }[] }>(ZDR),
  ]);
  const zdrModels = new Set(zdr.data.map((e) => e.model_id));
  const or = new Map(openrouter.data.map((m) => [m.id, m]));
  const hackclub = mainIds(hosts[HACKCLUB_HOST] || {});
  for (const id of hackclub.keys())
    if (GEOBLOCKED.test(id) || (ZDR_AUTHORS.includes(id.split('/')[0]) && !zdrModels.has(id)))
      hackclub.delete(id);
  const anthropic = mainIds(hosts[ANTHROPIC_HOST] || {});
  // Floating aliases (~vendor/…-latest) would only repeat a model
  const ids = [...new Set([...hackclub.keys(), ...anthropic.keys()])].filter(
    (id) => !id.startsWith('~'),
  );
  const nameOf = (id: string) => (infos[id]?.name || id).replace(/^[^:]*: /, '');
  const si = await siScores(ids.map((id) => ({ id, name: nameOf(id) })));

  // Unscored models rank with the lowest score
  const lowest = Math.min(...[...si.values()].flatMap((s) => Object.values(s)));
  const unscored = Number.isFinite(lowest) ? lowest : 0;

  const models: Model[] = [];
  for (const id of ids) {
    const info = infos[id];
    if (!info?.output?.includes('text') || !(info.input || ['text']).includes('text')) continue;
    const scores = si.get(id);
    const name = nameOf(id);
    const vision = Boolean(info.input?.includes('image'));
    const price = info.reference_price?.output;
    const score = (effort: string | null) =>
      scores && Object.keys(scores).length ? scoreAt(scores, effort) : unscored;

    // Both ways in take what OpenRouter lists: Hack Club proxies it, and Anthropic is its first party
    const orEfforts = effortsOf(or.get(id));
    const context = or.get(id)?.context_length || DEFAULT_CONTEXT;
    const endpoints = [
      ...(hackclub.has(id)
        ? [
            {
              via: 'hackclub' as const,
              id: hackclub.get(id)!,
              speedOf: 'any',
            },
          ]
        : []),
      ...(anthropic.has(id)
        ? [
            {
              via: 'anthropic' as const,
              id: anthropic.get(id)!,
              speedOf: 'anthropic',
            },
          ]
        : []),
    ].map((e) => {
      // Hack Club asks OpenRouter for its fastest endpoint, so take the fastest one listed
      const measured = (speeds.models[id] || []).filter(
        (s) => s.tps && (e.speedOf == 'any' || s.provider == e.speedOf),
      );
      const speed = (tokens: number) =>
        Math.min(
          ...(measured.length ? measured : [{ tps: DEFAULT_TPS, latency_ms: DEFAULT_TTFB }]).map(
            (s) => (s.latency_ms ?? DEFAULT_TTFB) / 1000 + tokens / s.tps!,
          ),
        );
      return {
        ...e,
        efforts: orEfforts,
        context,
        speed,
      };
    });
    const route = (
      e: (typeof endpoints)[number],
      effort: string | null,
      tokens: number,
    ): Route => ({
      via: e.via,
      id: e.id,
      effort,
      price,
      context: e.context,
      vision,
      speed: e.speed(tokens),
    });

    // Direct: each endpoint's first non-thinking effort
    const direct = endpoints.flatMap((e) => {
      const effort = e.efforts.find((x) => !thinks(x));
      return effort === undefined ? [] : [route(e, effort, TOKENS.direct)];
    });
    if (direct.length)
      models.push({ id, name, thinking: false, score: score(direct[0].effort!), routes: direct });

    // Thinking: at medium, as cosine picks, else the first effort there is
    const efforts = endpoints.flatMap((e) => e.efforts.filter(thinks)) as string[];
    const effort = efforts.includes('medium') ? 'medium' : efforts[0];
    if (effort)
      models.push({
        id: id + THINKING,
        name: `${name} Thinking`,
        thinking: true,
        score: score(effort),
        routes: endpoints
          .filter((e) => e.efforts.includes(effort))
          .map((e) => route(e, effort, TOKENS.thinking)),
      });
  }
  if (!models.length) throw new Error('No models: provider-mappings has none for Hack Club');
  return models;
};
