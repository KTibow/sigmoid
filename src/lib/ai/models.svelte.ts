import { getStorage } from 'monoidentity';
import fetchModels from './models.remote';
import {
  DEFAULT_MODEL,
  STRICT_DEFAULT_MODEL,
  isExpensive,
  isGLM,
  type Model,
  type ModelList,
} from './catalog';

const config = getStorage('config');

export const catalog: { list?: ModelList; error?: string } = $state({});
let loading: Promise<unknown> | undefined;
export const loadModels = () =>
  (loading ||= fetchModels()
    .then((list) => {
      catalog.list = list;
    })
    .catch((e) => {
      catalog.error = e instanceof Error ? e.message : String(e);
      loading = undefined;
    }));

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

/** Every model this site may use, given the Expensive toggle and what the conversation needs. */
export const allowed = (
  models: Model[],
  expensive: boolean,
  { minContext = 0, useImageInput = false }: Needs = {},
) => {
  // Round up to the next 1k, as cosine did
  const min = Math.ceil(minContext / 1024) * 1024;
  const ok = models.filter(
    (m) =>
      (SIGMOID_STRICT ? isGLM(m.id) : expensive || !isExpensive(m)) &&
      (m.context ?? Infinity) >= min &&
      (!useImageInput || m.vision),
  );
  // A free copy is only worth listing when the paid one isn't
  const ids = new Set(ok.map((m) => m.id));
  return ok.filter((m) => !m.free || !ids.has(m.id.replace(/:free$/, '')));
};

/** Best first, by score then speed, marking the score-vs-speed Pareto frontier (as cosine did). */
export const rank = (models: Model[]) => {
  const sorted = [...models].sort(
    (a, b) => (b.score ?? 0) - (a.score ?? 0) || (a.speed ?? 0) - (b.speed ?? 0),
  );
  // On the frontier when it's faster than everything that scores higher
  const pareto = new Set<Model>();
  let fastestAbove = Infinity;
  for (let i = 0; i < sorted.length;) {
    const score = sorted[i].score ?? 0;
    const speed = sorted[i].speed ?? Infinity;
    let j = i;
    for (; j < sorted.length && (sorted[j].score ?? 0) == score; j++)
      if (speed < fastestAbove && sorted[j].speed == speed) pareto.add(sorted[j]);
    fastestAbove = Math.min(fastestAbove, speed);
    i = j;
  }
  return sorted.map((model) => ({ model, pareto: pareto.has(model) }));
};

/** The model to use: the saved choice if it's still offered, else the default, else the best. */
export const currentModel = (needs?: Needs): Model | undefined => {
  const models = catalog.list?.models;
  if (!models) return undefined;
  const ok = allowed(models, prefs.expensive, needs);
  return (
    ok.find((m) => m.id == prefs.model) ||
    ok.find((m) => m.id == defaultModel()) ||
    ok.find((m) => m.native) ||
    rank(ok)[0]?.model
  );
};
