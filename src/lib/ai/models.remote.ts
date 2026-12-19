import { fn } from 'monoserve';
import { MAX_PRICE_FACTOR, type Model, type ModelList } from './catalog';

const PM = 'https://kendell.dev/provider-mappings';

type Host = Record<string, { model: string; pin?: string; free?: boolean; mode?: string }>;
type Price = { input: number; output: number; host?: string; id?: string };
type Info = {
  name: string;
  input?: string[];
  output?: string[];
  hosts?: number;
  reference_price?: Price;
};
type Speeds = { models: Record<string, { tps: number; input: number; output: number }[]> };

// Used when Hack Club is down: straight to Anthropic
const ANTHROPIC_ONLY: Model[] = [
  {
    id: 'anthropic/claude-sonnet-5.5',
    name: 'Claude Sonnet 5.5',
    vendor: 'Anthropic',
    native: 'claude-sonnet-5-5',
    price: { input: 2, output: 10 },
    vision: true,
  },
  {
    id: 'anthropic/claude-opus-5.5',
    name: 'Claude Opus 5.5',
    vendor: 'Anthropic',
    native: 'claude-opus-5-5',
    price: { input: 4, output: 20 },
    vision: true,
  },
  {
    id: 'anthropic/claude-haiku-5.5',
    name: 'Claude Haiku 5.5',
    vendor: 'Anthropic',
    native: 'claude-haiku-5-5',
    price: { input: 1, output: 5 },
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

const isUp = async () => {
  const up = await getJSON<{ balanceRemaining?: number; dailyKeyUsageRemaining?: number }>(
    'https://ai.hackclub.com/up',
  );
  if (!up) return false;
  return !((up.balanceRemaining ?? 1) <= 0 || (up.dailyKeyUsageRemaining ?? 1) <= 0);
};

const build = async (): Promise<ModelList> => {
  const [hackclub, hosts, infos, speeds] = await Promise.all([
    isUp(),
    getJSON<Record<string, Host>>(`${PM}/model-hosts.json`),
    getJSON<Record<string, Info>>(`${PM}/models.json`),
    getJSON<Speeds>(`${PM}/speeds.json`),
  ]);
  const rows = hosts?.['ai.hackclub.com'];
  if (!hackclub || !rows || !infos) return { hackclub: false, models: ANTHROPIC_ONLY };

  const models: Model[] = [];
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
      vision: info.input?.includes('image') ?? false,
      hosts: info.hosts,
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
      const tps = (speeds?.models[row.model] || []).filter(cap).map((e) => e.tps);
      if (tps.length) model.speed = Math.max(...tps);
    }
    models.push(model);
  }
  return { hackclub: true, models };
};

let cache: { at: number; list: Promise<ModelList> } | undefined;
export default fn(async () => {
  if (!cache || Date.now() - cache.at > 5 * 60 * 1000) {
    cache = { at: Date.now(), list: build() };
  }
  return await cache.list;
});
