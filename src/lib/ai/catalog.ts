/** One way to reach a model, as cosine's stacks listed them: an endpoint at one reasoning effort */
export type Route = {
  via: 'hackclub' | 'anthropic';
  /** Hack Club (OpenRouter) or Anthropic model id */
  id: string;
  effort?: string | null;
  /** USD per 1M output tokens */
  price?: number;
  /** context window, in tokens */
  context: number;
  vision: boolean;
  /** seconds for a typical reply: time to first token + tokens / tokens per second */
  speed: number;
};

/** A model at one kind of effort: Direct (no thinking) or Thinking, as in cosine */
export type Model = {
  /** Hack Club model id, with ":thinking" for the Thinking variant */
  id: string;
  /** "Claude Opus 5.6" or "Claude Opus 5.6 Thinking" */
  name: string;
  thinking: boolean;
  /** Singularity Index at this effort (unscored models get the lowest score) */
  score: number;
  /** fastest route's speed, once routes are filtered */
  speed?: number;
  routes: Route[];
};
export type ModelList = { hackclub: boolean; models: Model[] };

/** "Expensive" endpoints: over this many USD per 1M output tokens */
export const EXPENSIVE = 20;

export const CHAT_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
export const CODE_MODEL = CHAT_MODEL + ':thinking';
/** Used through Anthropic when Hack Club is down */
export const FALLBACK_MODEL = 'anthropic/claude-sonnet-5.6:thinking';
export const STRICT_DEFAULT_MODEL = 'z-ai/glm-5.4';
export const isGLM = (id: string) => /^z-ai\/glm-/.test(id);
export const THINKING = ':thinking';

export const isExpensive = (r: Route) => (r.price ?? 0) > EXPENSIVE;

export const HACKCLUB_URL = 'https://ai.hackclub.com/proxy/v1/chat/completions';
export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
