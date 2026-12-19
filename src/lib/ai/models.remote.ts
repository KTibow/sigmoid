import { fn } from 'monoserve';
import * as env from '$env/static/private';
import { HACKCLUB_URL } from './catalog';
import { THINKING, type Model, type ModelList, type Route } from './catalog';

// The data cosine's picker ranks on: endpoints with prices, speeds and efforts, and
// Singularity Index scores by effort. Sigmoid uses its Hack Club and Anthropic endpoints.
const BROKIE =
  'https://raw.githubusercontent.com/trigonometry-app/brokierouter/refs/heads/main/models.json';

type BrokieProvider = {
  provider: string;
  /** "model;endpoint" */
  model_id: string;
  context_length: number;
  per_mtok?: { prompt: number; completion: number };
  input_modalities: string[];
  output_modalities: string[];
  tps?: number;
  /** ms */
  ttfb?: number;
  reasoning_efforts: (string | null)[];
};
type BrokieModel = {
  id: string;
  name: string;
  si?: Record<string, number> | null;
  token_use_direct?: number;
  token_use_thinking?: number;
  providers: BrokieProvider[];
};

const claude = (name: string, id: string, completion: number, efforts: string[]): BrokieModel => ({
  id: `anthropic/${id.replace(/-(\d)-(\d)$/, '-$1.$2')}`,
  name,
  providers: [
    {
      provider: 'anthropic',
      model_id: id,
      context_length: 1_000_000,
      per_mtok: { prompt: completion / 5, completion },
      input_modalities: ['text', 'image'],
      output_modalities: ['text'],
      reasoning_efforts: efforts,
    },
  ],
});
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// Used when the model list is down: straight to Anthropic
const ANTHROPIC_ONLY = [
  claude('Claude Sonnet 5.5', 'claude-sonnet-5-5', 10, EFFORTS),
  claude('Claude Opus 5.5', 'claude-opus-5-5', 20, EFFORTS),
  claude('Claude Haiku 5.5', 'claude-haiku-5-5', 0.5, ['none', ...EFFORTS]),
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

// Scoring and speed, as in cosine's ModelPickerLogic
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

/** Each model as Direct and Thinking entries, each with the endpoints that can serve it */
const variants = (brokie: BrokieModel[], hackclub: boolean): Model[] => {
  // Unscored models rank with the lowest score
  const lowest = Math.min(...brokie.flatMap((m) => Object.values(m.si || {})));
  const unscored = Number.isFinite(lowest) ? lowest : 0;

  const models: Model[] = [];
  for (const m of brokie) {
    if (m.id.endsWith(':batch')) continue;
    const endpoints = m.providers.filter(
      (p) =>
        (p.provider == 'anthropic' || (hackclub && p.provider == 'hack-club')) &&
        p.output_modalities.includes('text'),
    );
    if (!endpoints.length) continue;
    const route = (p: BrokieProvider, effort: string | null, tokens: number): Route => {
      const [id, tag] = p.model_id.split(';');
      return {
        via: p.provider == 'anthropic' ? 'anthropic' : 'hackclub',
        id,
        tag,
        effort,
        price: p.per_mtok?.completion,
        context: p.context_length,
        vision: p.input_modalities.includes('image'),
        // At 0 tps, never the fastest (Infinity doesn't survive the trip to the browser)
        speed: Math.min(
          (p.ttfb ?? DEFAULT_TTFB) / 1000 + tokens / (p.tps ?? DEFAULT_TPS),
          Number.MAX_VALUE,
        ),
      };
    };
    const score = (effort: string | null) =>
      m.si && Object.keys(m.si).length ? scoreAt(m.si, effort) : unscored;

    // Direct: the endpoint's first non-thinking effort
    const direct = endpoints.flatMap((p) => {
      const [effort] = p.reasoning_efforts.filter((e) => !thinks(e));
      return effort === undefined ? [] : [route(p, effort, m.token_use_direct || TOKENS.direct)];
    });
    if (direct.length)
      models.push({
        id: m.id,
        name: m.name,
        thinking: false,
        score: score(direct[0].effort!),
        routes: direct,
      });

    // Thinking: at medium, as cosine picks, else the first effort there is
    const efforts = endpoints.flatMap((p) => p.reasoning_efforts.filter(thinks)) as string[];
    const effort = efforts.includes('medium') ? 'medium' : efforts[0];
    if (effort)
      models.push({
        id: m.id + THINKING,
        name: `${m.name} Thinking`,
        thinking: true,
        score: score(effort),
        routes: endpoints
          .filter((p) => p.reasoning_efforts.includes(effort))
          .map((p) => route(p, effort, m.token_use_thinking || TOKENS.thinking)),
      });
  }
  return models;
};

// The last ranking data that loaded, so a failed fetch of it doesn't take Hack Club down
let lastBrokie: BrokieModel[] | undefined;
const build = async (): Promise<ModelList> => {
  const [hackclub, fetched] = await Promise.all([isUp(), getJSON<BrokieModel[]>(BROKIE)]);
  const brokie = fetched?.length ? (lastBrokie = fetched) : lastBrokie;
  if (!brokie) return { hackclub: false, models: variants(ANTHROPIC_ONLY, false) };
  return { hackclub, models: variants(brokie, hackclub) };
};

// A list with Hack Club up lasts 5 minutes; down or capped is checked again sooner
let cache: { at: number; ttl: number; list: Promise<ModelList> } | undefined;
export default fn(async () => {
  if (!cache || Date.now() - cache.at > cache.ttl) {
    const c = (cache = { at: Date.now(), ttl: 5 * 60 * 1000, list: build() });
    c.list.then(
      (l) => (c.ttl = l.hackclub ? c.ttl : 45 * 1000),
      () => (c.ttl = 0),
    );
  }
  return await cache.list;
});
