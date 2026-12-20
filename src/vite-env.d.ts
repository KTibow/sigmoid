/// <reference types="svelte" />
/// <reference types="vite/client" />

/** True in the strict build (GLM models only, about:blank button). */
declare const SIGMOID_STRICT: boolean;
declare const SIGMOID_PULSAR: string;
declare module 'libcurl.js';
declare module 'virtual:models' {
  /** The model list, built with the site by scripts/models.ts */
  const models: import('./lib/ai/catalog').Model[];
  export default models;
}
