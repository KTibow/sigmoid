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
  /** Singularity Index at the default effort (unscored models get the lowest score) */
  score?: number;
  /** seconds for a typical reply: time to first token + tokens / tokens per second */
  speed?: number;
  /** context window, in tokens */
  context?: number;
  vision: boolean;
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

export const HACKCLUB_URL = 'https://ai.hackclub.com/proxy/v1/chat/completions';
export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
