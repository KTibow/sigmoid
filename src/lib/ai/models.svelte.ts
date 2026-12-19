import { getStorage } from 'monoidentity';
import fetchModels from './models.remote';
import {
  DEFAULT_MODEL,
  STRICT_DEFAULT_MODEL,
  isExpensive,
  isGLM,
  THINKING,
  type Model,
  type ModelList,
} from './catalog';

const config = getStorage('config');

export const catalog: { list?: ModelList; error?: string } = $state({});
let loading: Promise<unknown> | undefined;
/** When the list is fetched again: sooner while Hack Club is down */
let staleAt = 0;
export const loadModels = () => {
  if (catalog.list && Date.now() > staleAt) loading = undefined;
  return (loading ||= fetchModels()
    .then((list) => {
      catalog.list = list;
      catalog.error = undefined;
      staleAt = Date.now() + (list.hackclub ? 5 * 60 * 1000 : 45 * 1000);
    })
    .catch((e) => {
      catalog.error = e instanceof Error ? e.message : String(e);
      loading = undefined;
    }));
};

/** Hack Club said the key is out for today: drop its routes until the list is fetched again */
export const hackclubCapped = () => {
  const list = catalog.list;
  if (!list?.hackclub) return;
  const models = list.models
    .map((m) => ({ ...m, routes: m.routes.filter((r) => r.via != 'hackclub') }))
    .filter((m) => m.routes.length);
  catalog.list = { hackclub: false, models };
  staleAt = Date.now() + 5 * 60 * 1000;
};

/** Why there's no model to use, as the picker says it */
export const noModel = () =>
  catalog.error
    ? 'Models unavailable'
    : catalog.list
      ? catalog.list.hackclub
        ? 'No models'
        : 'Hack Club is down'
      : 'Loading';

/** Persisted picker settings */
export const prefs = {
  get expensive(): boolean {
    return !SIGMOID_STRICT && Boolean(config.expensive);
  },
  set expensive(v: boolean) {
    config.expensive = v;
  },
  get model(): string {
    return (SIGMOID_STRICT ? config.strictModel : config.model) || defaultModel();
  },
  set model(id: string) {
    if (SIGMOID_STRICT) config.strictModel = id;
    else config.model = id;
  },
};

const defaultModel = () => (SIGMOID_STRICT ? STRICT_DEFAULT_MODEL : DEFAULT_MODEL);

/** What the conversation needs from a model, as cosine's picker filtered on */
export type Needs = { minContext?: number; useImageInput?: boolean };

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
  const models = catalog.list?.models;
  if (!models) return undefined;
  const ok = allowed(models, prefs.expensive, needs);
  return find(ok, prefs.model) || find(ok, defaultModel()) || rank(ok)[0]?.model;
};
