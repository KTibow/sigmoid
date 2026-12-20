import { getStorage } from 'monoidentity';
import models from 'virtual:models';
import {
  CHAT_MODEL,
  CODE_MODEL,
  FALLBACK_MODEL,
  STRICT_DEFAULT_MODEL,
  isExpensive,
  isGLM,
  THINKING,
  type Model,
  type ModelList,
} from './catalog';

const config = getStorage('config');

/** Built with the site (scripts/models.ts), so there's a model on first load */
export const catalog: { list: ModelList } = $state({ list: { hackclub: true, models } });

/** Where a request goes when Hack Club fails and its model has no Anthropic route */
export const fallbackRoute = () =>
  catalog.list.models.find((m) => m.id == FALLBACK_MODEL)?.routes.find((r) => r.via == 'anthropic');

/** Hack Club said the key is out for today: skip it for a while */
export const hackclubCapped = () => {
  if (!catalog.list.hackclub) return;
  catalog.list = { ...catalog.list, hackclub: false };
  setTimeout(() => (catalog.list = { ...catalog.list, hackclub: true }), 5 * 60 * 1000);
};

/** Why there's no model to use, as the picker says it */
export const noModel = () => (catalog.list.hackclub ? 'No models' : 'Hack Club is down');

/** Persisted picker settings */
export const prefs = {
  get expensive(): boolean {
    return !SIGMOID_STRICT && Boolean(config.expensive);
  },
  set expensive(v: boolean) {
    config.expensive = v;
  },
  /** The saved pick, if any */
  get model(): string | undefined {
    return SIGMOID_STRICT ? config.strictModel : config.model;
  },
  set model(id: string) {
    if (SIGMOID_STRICT) config.strictModel = id;
    else config.model = id;
  },
};

const defaultModel = (page: Page = 'chat') =>
  SIGMOID_STRICT ? STRICT_DEFAULT_MODEL : page == 'code' ? CODE_MODEL : CHAT_MODEL;

type Page = 'chat' | 'code';
/** What the conversation needs from a model, as cosine's picker filtered on, and which page asks */
export type Needs = { minContext?: number; useImageInput?: boolean; page?: Page };

/**
 * Every model this site may use, given the Expensive toggle and what the conversation needs.
 * As in cosine, each endpoint is filtered on its own, and a model is as fast as its fastest one.
 */
export const allowed = (
  models: Model[],
  expensive: boolean,
  { minContext = 0, useImageInput = false }: Needs = {},
) => {
  // Round up to the next 1k, as cosine did
  const min = Math.ceil(minContext / 1024) * 1024;
  return models.flatMap((m) => {
    if (SIGMOID_STRICT && !isGLM(m.id)) return [];
    const routes = m.routes.filter(
      (r) =>
        (SIGMOID_STRICT ? r.via == 'hackclub' : expensive || !isExpensive(r)) &&
        r.context >= min &&
        (!useImageInput || r.vision),
    );
    if (!routes.length) return [];
    return [{ ...m, routes, speed: Math.min(...routes.map((r) => r.speed)) }];
  });
};

/** Best first, by score then speed, marking the score-vs-speed Pareto frontier (as cosine did). */
export const rank = (models: Model[]) => {
  const sorted = [...models].sort((a, b) => b.score - a.score || (a.speed ?? 0) - (b.speed ?? 0));
  // On the frontier when it's faster than everything that scores higher
  const pareto = new Set<Model>();
  let fastestAbove = Infinity;
  for (let i = 0; i < sorted.length;) {
    const score = sorted[i].score;
    const speed = sorted[i].speed ?? Infinity;
    let j = i;
    for (; j < sorted.length && sorted[j].score == score; j++)
      if (speed < fastestAbove && sorted[j].speed == speed) pareto.add(sorted[j]);
    fastestAbove = Math.min(fastestAbove, speed);
    i = j;
  }
  return sorted.map((model) => ({ model, pareto: pareto.has(model) }));
};

/** A saved id, or an id from before the Thinking/Direct split, in what's offered */
const find = (models: Model[], id: string) =>
  models.find((m) => m.id == id) ||
  models.find((m) => m.id == id + THINKING) ||
  models.find((m) => m.id + THINKING == id);

/** The model to use: the saved choice if it's still offered, else the default, else the best. */
export const currentModel = (needs?: Needs): Model | undefined => {
  const ok = allowed(catalog.list.models, prefs.expensive, needs);
  const saved = prefs.model;
  return (saved && find(ok, saved)) || find(ok, defaultModel(needs?.page)) || rank(ok)[0]?.model;
};
