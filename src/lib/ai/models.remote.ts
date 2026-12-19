import { fn } from 'monoserve';
import * as env from '$env/static/private';
import { HACKCLUB_URL } from './catalog';
import { MAX_PRICE_FACTOR, type Model, type ModelList } from './catalog';

const PM = 'https://kendell.dev/provider-mappings';

type Host = Record<string, { model: string; pin?: string; free?: boolean; mode?: string }>;
type Price = { input: number; output: number; host?: string; id?: string };
type Info = {
  name: string;
  input?: string[];
  output?: string[];
  reference_price?: Price;
};
type HackClubModels = { data: { id: string; context_length?: number }[] };
type Speeds = {
  models: Record<string, { tps: number; latency_ms?: number; input: number; output: number }[]>;
};

// Used when Hack Club is down: straight to Anthropic
const ANTHROPIC_ONLY: Model[] = [
  {
    id: 'anthropic/claude-sonnet-5.5',
    name: 'Claude Sonnet 5.5',
    vendor: 'Anthropic',
    native: 'claude-sonnet-5-5',
    price: { input: 2, output: 10 },
    context: 1_000_000,
    vision: true,
  },
  {
    id: 'anthropic/claude-opus-5.5',
    name: 'Claude Opus 5.5',
    vendor: 'Anthropic',
    native: 'claude-opus-5-5',
    price: { input: 4, output: 20 },
    context: 1_000_000,
    vision: true,
  },
  {
    id: 'anthropic/claude-haiku-5.5',
    name: 'Claude Haiku 5.5',
    vendor: 'Anthropic',
    native: 'claude-haiku-5-5',
    price: { input: 0.1, output: 0.5 },
    context: 1_000_000,
    vision: true,
  },
];

const getJSON = async <T>(url: string): Promise<T | undefined> => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    return r.ok ? await r.json() : undefined;
  } catch {
    return undefined;
  }
};

// /up is about Hack Club's own OpenRouter account. Our key has a daily spending cap too, which no
// endpoint reports: Hack Club checks each request's estimated cost against it (402 when it doesn't
// fit) before sending it on. A request with no messages is then refused upstream at no cost, so
// this asks whether a big generation still fits today: 180k tokens at GLM 5.3's $1.40/M is $0.25.
const PROBE = { model: 'z-ai/glm-5.3', messages: [], max_tokens: 180_000 };
const keyHasBudget = async () => {
  if (!env.HACKCLUB_KEY) return true;
  try {
    const r = await fetch(env.HACKCLUB_UPSTREAM || HACKCLUB_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.HACKCLUB_KEY}` },
      body: JSON.stringify(PROBE),
      signal: AbortSignal.timeout(8000),
    });
    const text = await r.text().catch(() => '');
    return !(r.status == 402 || /spending limit/i.test(text));
  } catch {
    return true;
  }
};

const isUp = async () => {
  const [up, budget] = await Promise.all([
    getJSON<{ balanceRemaining?: number; dailyKeyUsageRemaining?: number }>(
      'https://ai.hackclub.com/up',
    ),
    keyHasBudget(),
  ]);
  if (!up || !budget) return false;
  return !((up.balanceRemaining ?? 1) <= 0 || (up.dailyKeyUsageRemaining ?? 1) <= 0);
};

const build = async (): Promise<ModelList> => {
  const [hackclub, hosts, infos, speeds, priors, listed] = await Promise.all([
    isUp(),
    getJSON<Record<string, Host>>(`${PM}/model-hosts.json`),
    getJSON<Record<string, Info>>(`${PM}/models.json`),
    getJSON<Speeds>(`${PM}/speeds.json`),
    getPriors(),
    getJSON<HackClubModels>('https://ai.hackclub.com/proxy/v1/models'),
  ]);
  const contexts = new Map(listed?.data.map((m) => [m.id, m.context_length]));
  const rows = hosts?.['ai.hackclub.com'];
  if (!hackclub || !rows || !infos) return { hackclub: false, models: ANTHROPIC_ONLY };

  const models: Model[] = [];
  const measured: Record<string, { tps: number; ttfb: number }> = {};
  for (const [id, row] of Object.entries(rows)) {
    const info = infos[row.model];
    // Skip floating aliases (duplicates), special modes, and non-chat models
    if (!info || row.pin == 'floating' || row.mode || !info.output?.includes('text')) continue;
    const ref = info.reference_price;
    const [vendor, ...rest] = info.name.split(': ');
    const model: Model = {
      id,
      name: rest.length ? rest.join(': ') : info.name,
      vendor: rest.length ? vendor : '',
      context: contexts.get(id) || undefined,
      vision: info.input?.includes('image') ?? false,
    };
    if (row.free) {
      model.free = true;
      model.name += ' (free)';
      model.price = { input: 0, output: 0 };
    } else if (ref) {
      model.price = { input: ref.input, output: ref.output };
      if (ref.host == 'api.anthropic.com' && ref.id) model.native = ref.id;
      const cap = (p: { input: number; output: number }) =>
        p.input <= ref.input * MAX_PRICE_FACTOR && p.output <= ref.output * MAX_PRICE_FACTOR;
      const best = (speeds?.models[row.model] || []).filter(cap).sort((a, b) => b.tps - a.tps)[0];
      if (best)
        measured[id] = { tps: best.tps, ttfb: (best.latency_ms ?? DEFAULT_TTFB * 1000) / 1000 };
    }
    models.push(model);
  }
  rate(models, rows, priors, measured);
  return { hackclub: true, models };
};

// Score and speed, as cosine ranked models. Score: the Singularity Index (from mypriors.com) at the
// effort a request with no effort set gets. Speed: seconds for a typical reply, ttfb + tokens / tps,
// from speeds.json when it covers the model, else OpenRouter's medians from mypriors, else defaults.
const PRIORS = 'https://mypriors.com/api/snapshot';
const DEFAULT_TPS = 40;
const DEFAULT_TTFB = 1;
const TOKENS = { direct: 100, thinking: 300 };
const NONE_PENALTY = 5;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

type Priors = {
  byAlias: Map<string, string>;
  si: Record<string, Record<string, number>>;
  tps: Record<string, number>;
  ttfb: Record<string, number>;
  defaultEffort: Record<string, string>;
  reasoning: Set<string>;
};
type Snapshot = {
  snapshot: {
    models: { id: string; reasoning?: boolean; aliases?: string[] }[];
    variants: {
      id: string;
      modelId: string;
      effort: string;
      sourceModel?: { metadata?: { release?: { defaultEffort?: { slug: string } } } };
    }[];
    observations: { benchmarkId: string; variantId: string; value: number }[];
  };
};

let priorsCache: { at: number; priors: Promise<Priors | undefined> } | undefined;
const getPriors = () => {
  if (!priorsCache || Date.now() - priorsCache.at > 60 * 60 * 1000) {
    const priors = loadPriors();
    priorsCache = { at: Date.now(), priors };
    // Try again next time rather than keep a failure for an hour
    priors.then((p) => p || (priorsCache = undefined));
  }
  return priorsCache.priors;
};
const loadPriors = async (): Promise<Priors | undefined> => {
  let data: Snapshot | undefined;
  try {
    const r = await fetch(PRIORS, { signal: AbortSignal.timeout(30000) });
    if (r.ok) data = await r.json();
  } catch {}
  if (!data) return undefined;
  const { models, variants, observations } = data.snapshot;
  const p: Priors = {
    byAlias: new Map(),
    si: {},
    tps: {},
    ttfb: {},
    defaultEffort: {},
    reasoning: new Set(),
  };
  for (const m of models) {
    for (const a of [m.id, ...(m.aliases || [])])
      if (!p.byAlias.has(a.toLowerCase())) p.byAlias.set(a.toLowerCase(), m.id);
    if (m.reasoning) p.reasoning.add(m.id);
  }
  const variant = new Map(variants.map((v) => [v.id, v]));
  for (const v of variants) {
    const effort = v.sourceModel?.metadata?.release?.defaultEffort?.slug;
    if (effort) p.defaultEffort[v.modelId] = effort;
  }
  for (const o of observations) {
    const v = variant.get(o.variantId);
    if (!v) continue;
    if (o.benchmarkId == 'singularity-index') (p.si[v.modelId] ||= {})[v.effort] = o.value;
    else if (o.benchmarkId == 'openrouter-tps') p.tps[v.modelId] = o.value;
    else if (o.benchmarkId == 'openrouter-latency') p.ttfb[v.modelId] = o.value;
  }
  return p;
};

const thinks = (effort?: string) => effort != null && effort != 'none' && effort != 'minimal';
const scoreAt = (si: Record<string, number>, effort?: string) => {
  const values = Object.values(si);
  if (!thinks(effort)) return si.none ?? si.minimal ?? Math.min(...values) - NONE_PENALTY;
  if (si[effort!] != null) return si[effort!];
  const want = EFFORTS.indexOf(effort!);
  const nearest = EFFORTS.filter((e) => si[e] != null).sort(
    (a, b) => Math.abs(EFFORTS.indexOf(a) - want) - Math.abs(EFFORTS.indexOf(b) - want),
  )[0];
  return si[nearest] ?? si.default ?? Math.max(...values);
};

const rate = (
  models: Model[],
  rows: Host,
  priors: Priors | undefined,
  measured: Record<string, { tps: number; ttfb: number }>,
) => {
  for (const m of models) {
    const model = rows[m.id].model.replace(/:.*/, '');
    const id = priors?.byAlias.get(model.toLowerCase()) ?? priors?.byAlias.get(model.split('/')[1]);
    // We don't set an effort, so it's the model's default
    const effort = id
      ? (priors!.defaultEffort[id] ??
        (priors!.si[id]?.default != null
          ? 'default'
          : priors!.reasoning.has(id)
            ? 'medium'
            : 'none'))
      : undefined;
    const si = id && priors!.si[id];
    if (si) m.score = scoreAt(si, effort);
    const { tps, ttfb } = measured[m.id] ?? {
      tps: (id && priors!.tps[id]) || DEFAULT_TPS,
      ttfb: (id && priors!.ttfb[id]) || DEFAULT_TTFB,
    };
    const tokens =
      id && priors!.reasoning.has(id) && thinks(effort) ? TOKENS.thinking : TOKENS.direct;
    m.speed = ttfb + tokens / tps;
  }
  // Unscored models rank with the lowest score
  const scores = models.map((m) => m.score).filter((s) => s != null);
  const lowest = scores.length ? Math.min(...scores) : 0;
  for (const m of models) m.score ??= lowest;
};

let cache: { at: number; list: Promise<ModelList> } | undefined;
export default fn(async () => {
  if (!cache || Date.now() - cache.at > 5 * 60 * 1000) {
    cache = { at: Date.now(), list: build() };
  }
  return await cache.list;
});
