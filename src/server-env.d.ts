// Server-side secrets and settings for the monoserve functions (all optional at build time).
declare module '$env/static/private' {
  export const HACKCLUB_KEY: string | undefined;
  export const ANTHROPIC_KEY: string | undefined;
  /** Discord webhook that prompts are logged to */
  export const OBSERVABILITY_URL: string | undefined;
  /** Auth for the outbound worker used to load Reddit */
  export const OUTBOUND_AUTH: string | undefined;
  /** Comma-separated origins of the strict site */
  export const STRICT_ORIGINS: string | undefined;
  /** Local testing only: mock upstreams */
  export const HACKCLUB_UPSTREAM: string | undefined;
  export const ANTHROPIC_UPSTREAM: string | undefined;
}
