export type Model = {
  /** Hack Club model id */
  id: string;
  name: string;
  vendor: string;
  /** Anthropic API id, for Claude models: these fall back to Anthropic */
  native?: string;
  /** reference price, USD per 1M tokens */
  price?: { input: number; output: number };
  free?: boolean;
  /** best tokens/second among endpoints within the price cap */
  speed?: number;
  vision: boolean;
  /** how many hosts serve it; a rough popularity signal */
  hosts?: number;
};
export type ModelList = { hackclub: boolean; models: Model[] };

/** Hack Club may route to any endpoint up to this much over the reference price. */
export const MAX_PRICE_FACTOR = 1.25;
/** "Expensive" models: over this many USD per 1M output tokens */
export const EXPENSIVE = 20;

export const DEFAULT_MODEL = 'anthropic/claude-sonnet-5.5';
export const STRICT_DEFAULT_MODEL = 'z-ai/glm-5.4';
export const isGLM = (id: string) => /^z-ai\/glm-/.test(id);

export const isExpensive = (m: Model) => (m.price?.output ?? 0) > EXPENSIVE;

export const priceTier = (m: Model) => {
  if (m.free || m.price?.output === 0) return 'Free';
  if (!m.price) return '';
  const o = m.price.output;
  return o < 1 ? '$' : o < 5 ? '$$' : o <= EXPENSIVE ? '$$$' : '$$$$';
};

export const HACKCLUB_URL = 'https://ai.hackclub.com/proxy/v1/chat/completions';
export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
