// Sigmoid's model list, made at build time so the page never asks a server for it: which models
// Hack Club and Anthropic serve (provider-mappings), with brokierouter's Singularity Index scores,
// reasoning efforts and context windows, and OpenRouter's recent speeds. The site redeploys
// nightly, so new models show up within a day.
import { THINKING, type Model, type Route } from '../src/lib/ai/catalog.ts';

const MAPPINGS = 'https://kendell.dev/provider-mappings';
const BROKIE =
  'https://raw.githubusercontent.com/trigonometry-app/brokierouter/refs/heads/main/models.json';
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
type BrokieModel = {
  id: string;
  si?: Record<string, number> | null;
  token_use_direct?: number;
  token_use_thinking?: number;
  providers: { provider: string; context_length: number; reasoning_efforts: (string | null)[] }[];
};

const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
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

/** A host's main id for each model it serves (not a free tier, fixed mode or variant) */
const mainIds = (rows: Record<string, Row>) => {
  const ids = new Map<string, string>();
  for (const [id, row] of Object.entries(rows))
    if (!row.main && !row.free && !row.mode && !ids.has(row.model)) ids.set(row.model, id);
  return ids;
};

export const buildModels = async (): Promise<Model[]> => {
  const [hosts, infos, speeds, brokie] = await Promise.all([
    getJSON<Record<string, Record<string, Row>>>(`${MAPPINGS}/model-hosts.json`),
    getJSON<Record<string, Info>>(`${MAPPINGS}/models.json`),
    // Speeds are a nicety: without them every model gets the default
    getJSON<{ models: Record<string, Speed[]> }>(`${MAPPINGS}/speeds.json`).catch(() => ({
      models: {} as Record<string, Speed[]>,
    })),
    getJSON<BrokieModel[]>(BROKIE),
  ]);
  const scored = new Map(brokie.map((m) => [m.id, m]));
  const hackclub = mainIds(hosts[HACKCLUB_HOST] || {});
  const anthropic = mainIds(hosts[ANTHROPIC_HOST] || {});

  // Unscored models rank with the lowest score
  const lowest = Math.min(...brokie.flatMap((m) => Object.values(m.si || {})));
  const unscored = Number.isFinite(lowest) ? lowest : 0;

  const models: Model[] = [];
  for (const id of new Set([...hackclub.keys(), ...anthropic.keys()])) {
    const info = infos[id];
    if (!info?.output?.includes('text') || !(info.input || ['text']).includes('text')) continue;
    const b = scored.get(id);
    const name = info.name.replace(/^[^:]*: /, '');
    const vision = Boolean(info.input?.includes('image'));
    const price = info.reference_price?.output;
    const score = (effort: string | null) =>
      b?.si && Object.keys(b.si).length ? scoreAt(b.si, effort) : unscored;

    // What brokierouter says each way in takes: efforts and context
    const via = (provider: string) => b?.providers.filter((p) => p.provider == provider) || [];
    const endpoints = [
      ...(hackclub.has(id)
        ? [
            {
              via: 'hackclub' as const,
              id: hackclub.get(id)!,
              from: via('hack-club'),
              speedOf: 'any',
            },
          ]
        : []),
      ...(anthropic.has(id)
        ? [
            {
              via: 'anthropic' as const,
              id: anthropic.get(id)!,
              from: via('anthropic'),
              speedOf: 'anthropic',
            },
          ]
        : []),
    ].map((e) => {
      const efforts = [...new Set(e.from.flatMap((p) => p.reasoning_efforts))];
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
        efforts: efforts.length ? efforts : [null],
        context: Math.max(0, ...e.from.map((p) => p.context_length)) || DEFAULT_CONTEXT,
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
      return effort === undefined ? [] : [route(e, effort, b?.token_use_direct || TOKENS.direct)];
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
          .map((e) => route(e, effort, b?.token_use_thinking || TOKENS.thinking)),
      });
  }
  if (!models.length) throw new Error('No models: provider-mappings has none for Hack Club');
  return models;
};
