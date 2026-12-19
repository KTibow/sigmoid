import type { Model } from './catalog';

export type Part = { type: 'text'; text: string } | { type: 'image'; url: string };
export type Turn = { role: 'user' | 'assistant'; content: string | Part[] };

export type Chunk = { type: 'text' | 'reasoning'; delta: string };

export type GenerateOptions = {
  model: Model;
  system?: string;
  messages: Turn[];
  /** provider-native web search */
  search?: boolean;
  maxTokens?: number;
  signal?: AbortSignal;
};

/** Pulls a readable message out of whatever an API sent back as an error. */
export const errorText = (e: unknown): string => {
  if (typeof e == 'string') {
    try {
      return errorText(JSON.parse(e));
    } catch {
      return e.slice(0, 300);
    }
  }
  if (e && typeof e == 'object') {
    const o = e as any;
    if (o.error) return errorText(o.error);
    if (typeof o.message == 'string') {
      const raw = o.metadata?.raw;
      return raw ? `${o.message} (${String(raw).slice(0, 200)})` : o.message;
    }
  }
  return String(e);
};
