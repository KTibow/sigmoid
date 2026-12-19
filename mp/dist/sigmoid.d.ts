import { DEFAULT_RELAYS } from "./nostr";
export { DEFAULT_RELAYS };
export interface Peer {
    id: string;
    name: string;
}
export interface Options {
    /** Your display name, shown to others in `room.peers`. */
    name?: string;
    /** Namespace for codes, so different apps never meet. Host and joiners must use the same value. */
    app?: string;
    /** Host only: ask for a specific 4-digit code. Rejects if it is taken. */
    code?: string;
    /** Override the nostr relays used for signaling. */
    relays?: string[];
    /** Override STUN (and add TURN) servers. */
    iceServers?: RTCIceServer[];
    /** Join only: give up after this many ms (default 20000). */
    timeout?: number;
}
export type SendTarget = string | {
    to?: string;
    lossy?: boolean;
};
type Events = {
    message: (data: any, from: string) => void;
    join: (peer: Peer) => void;
    leave: (peer: Peer) => void;
    track: (event: RTCTrackEvent, from: string) => void;
    close: (reason: string) => void;
};
export declare const HOST = "host";
export declare class Room {
    /** Your peer id. The host's id is always "host". */
    id: string;
    /** The 4-digit room code. */
    code: string;
    isHost: boolean;
    name: string;
    /** Host only: set true to turn away new joiners. */
    locked: boolean;
    closed: boolean;
    private others;
    private links;
    private handlers;
    private backlog;
    private onUnload;
    /** Everyone in the room except you. */
    get peers(): Peer[];
    peer(id: string): Peer | undefined;
    on<K extends keyof Events>(event: K, fn: Events[K]): () => void;
    off<K extends keyof Events>(event: K, fn: Events[K]): void;
    /**
     * Send to everyone (default), or to one peer: `send(data, peerId)`.
     * `send(data, { to, lossy: true })` uses an unordered, no-retransmit channel (for small, frequent updates).
     */
    send(data: unknown, target?: SendTarget): void;
    /**
     * The RTCPeerConnection to a peer, for media: `room.connection(id).addTrack(track, stream)`.
     * Renegotiation is automatic. Guests get a direct connection to other guests on demand
     * (signaled through the host); data messages always go through the host.
     */
    connection(peerId: string): RTCPeerConnection | undefined;
    private direct;
    private onFrame;
    private drop;
    /** Host only: disconnect a guest. */
    kick(peerId: string): void;
    /** Leave the room. If the host closes, the room ends for everyone. */
    close(reason?: string): void;
}
/** Create a room. Resolves once a free 4-digit code is reserved (about 2 s). */
export declare function host(opts?: Options): Promise<Room>;
/** Join a room by its 4-digit code. Resolves once connected to the host. */
export declare function join(code: string, opts?: Options): Promise<Room>;
