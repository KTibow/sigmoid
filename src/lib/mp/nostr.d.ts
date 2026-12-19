/** Ephemeral (20000-29999) so relays forward but never store. Not used by pulsar (24393/34393). */
export declare const KIND = 25817;
export declare const DEFAULT_RELAYS: string[];
export interface NEvent {
    id: string;
    pubkey: string;
    created_at: number;
    kind: number;
    tags: string[][];
    content: string;
    sig: string;
}
export type Filter = Record<string, unknown>;
export declare const utf8: (s: string) => Uint8Array<ArrayBuffer>;
export declare const unutf8: (b: Uint8Array) => string;
/** A throwaway keypair: signs events and derives per-peer AES-GCM keys (ECDH -> HKDF). */
export declare class Keys {
    sk: Uint8Array<ArrayBuffer>;
    pk: string;
    private aes;
    event(tags: string[][], content: string): Promise<NEvent>;
    private key;
    seal(peer: string, obj: unknown): Promise<string>;
    /** Throws if the content wasn't sealed for us by `peer`. */
    open(peer: string, content: string): Promise<any>;
}
/** Connects to every relay at once; publishes to all, merges and de-duplicates what they send back. */
export declare class Pool {
    private urls;
    private persistent;
    private sockets;
    private subs;
    private seen;
    private closed;
    private n;
    /** Recently published events, replayed to relays that connect late. */
    private recent;
    /** Resolves once any relay is open; rejects if every relay fails. */
    ready: Promise<void>;
    private resolveReady;
    constructor(urls: string[], persistent: boolean);
    private open;
    sub(filters: Filter[], cb: (e: NEvent) => void): () => void;
    pub(e: NEvent): void;
    private each;
    close(): void;
}
