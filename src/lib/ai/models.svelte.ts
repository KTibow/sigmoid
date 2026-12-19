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

/** Every model this site may use, given the Expensive toggle. */
export const allowed = (models: Model[], expensive: boolean) =>
  models.filter((m) => (SIGMOID_STRICT ? isGLM(m.id) : expensive || !isExpensive(m)));

/** The short list: models with speed data, topped up with widely hosted ones while speed data is thin. */
export const shortList = (models: Model[]) => {
  const fast = models.filter((m) => m.speed).sort((a, b) => b.speed! - a.speed!);
  if (fast.length >= 12) return fast;
  const popular = models
    .filter((m) => !m.speed)
    .sort((a, b) => (b.hosts || 0) - (a.hosts || 0))
    .slice(0, 12 - fast.length);
  return [...fast, ...popular];
};

/** The model to use: the saved choice if it's still offered, else the default, else anything. */
export const currentModel = (): Model | undefined => {
  const models = catalog.list?.models;
  if (!models) return undefined;
  const ok = allowed(models, prefs.expensive);
  return (
    ok.find((m) => m.id == prefs.model) ||
    ok.find((m) => m.id == defaultModel()) ||
    ok.find((m) => m.native) ||
    ok[0]
  );
};
