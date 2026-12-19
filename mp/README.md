# sigmoid-mp

Small browser multiplayer library. A host makes a room and gets a **4-digit code**. Others type the code
and join. Then everyone talks over WebRTC, with JSON or binary messages and optional media tracks.
Signaling runs over public nostr relays, so you don't need a server.

It has nothing to do with the rest of sigmoid: it's a standalone library that lives in sigmoid's `mp/` folder,
and sigmoid's Code page is just one user of it. `dist/` is committed, so the URL below always serves `main`.

- One ES module, about 21.9 KB minified (8.9 KB gzipped). Its only dependency, `@noble/secp256k1`, is bundled.
- Star topology: the host is the hub. `room.send(x)` from anyone reaches everyone.
- Messages can be JSON, binary, or JSON with binary inside, of any size (they are chunked).
  There is an optional lossy channel for fast game state.
- You get the raw `RTCPeerConnection` for media. Renegotiation is automatic.

```js
import { host, join } from "https://cdn.jsdelivr.net/gh/KTibow/sigmoid@main/mp/dist/sigmoid.js";
```

## API

```ts
host(opts?): Promise<Room>          // resolves in ~2 s with room.code, e.g. "0427"
join(code, opts?): Promise<Room>    // resolves when connected (~1 s); rejects if no such room
// opts: { name?, app?, code? (host only), relays?, iceServers?, timeout? (join, ms, default 20000) }

room.code      // "0427"
room.id        // your peer id; the host's id is always "host"
room.isHost
room.name
room.peers     // everyone except you: [{ id, name }]
room.peer(id)  // { id, name } or undefined

room.send(data)                          // to everyone else (not echoed back to you)
room.send(data, peerId)                  // to one peer ("host" works from guests)
room.send(data, { to?, lossy: true })    // unordered, no retransmits; small (<16 KB) messages only
room.on("message", (data, from) => {})   // from = sender's peer id
room.on("join",  peer => {})             // someone arrived (guests hear about later arrivals too)
room.on("leave", peer => {})
room.on("track", (event, from) => {})    // RTCTrackEvent from a peer's connection
room.on("close", reason => {})           // you left, or the host left ("host left")
room.on(...) returns an unsubscribe function; room.off(event, fn) works too.

room.connection(peerId)  // RTCPeerConnection to that peer (for media), see below
room.kick(peerId)        // host only
room.locked = true       // host only: turn away new joiners
room.close()             // leave; if the host closes, the room ends
```

- `data` can be anything JSON can hold. `ArrayBuffer` and typed arrays can sit at the top level or
  nested inside objects and arrays. They come out as `Uint8Array`.
- If a message arrives before any `"message"` listener exists, it is queued and handed to the first
  listener. So `const room = await join(code); room.on("message", …)` never misses the host's welcome state.
- `app` is a namespace: a host and its joiners must pass the same value. Set it to something unique
  per app so two apps never share a code.
- `code` (host only) asks for a specific code. `host()` rejects if that code is already live.
- The room closes itself on `pagehide`. A peer whose connection drops is reported as `leave` after a
  few seconds. A crashed tab takes about 11 s to detect.

### Media

`room.connection(peerId)` returns the `RTCPeerConnection` to that peer. Add or remove tracks on it, and
the library renegotiates over the data channel using perfect negotiation. The other side gets a
`"track"` event.

- Host ↔ guest uses the connection that already exists.
- Guest ↔ guest: the first call creates a direct connection on demand. It is signaled through the host
  and carries media only.
- Late joiners need tracks added in your `"join"` handler.

```js
const s = await navigator.mediaDevices.getDisplayMedia();
for (const p of room.peers) for (const t of s.getTracks()) room.connection(p.id).addTrack(t, s);
room.on("track", (e, from) => { video.srcObject = e.streams[0]; });
```

## Example (shared counter + who's here)

```html
<button id="go">Host</button> <input id="code" placeholder="code"> <button id="j">Join</button>
<h1 id="n">0</h1> <button id="inc" disabled>+1</button> <p id="who"></p>
<script type="module">
  import { host, join } from "https://cdn.jsdelivr.net/gh/KTibow/sigmoid@main/mp/dist/sigmoid.js";
  let room, count = 0;
  const show = () => { n.textContent = count; who.textContent = "Here: " + [room.name, ...room.peers.map(p => p.name)].join(", "); };
  function start(r) {
    room = r; inc.disabled = false; show();
    room.on("message", (m) => { if (m.count != null) { count = m.count; show(); } if (m.inc && room.isHost) bump(); });
    room.on("join", (p) => { show(); if (room.isHost) room.send({ count }, p.id); });
    room.on("leave", show);
    room.on("close", (why) => (who.textContent = "Room closed: " + why));
  }
  function bump() { count++; room.send({ count }); show(); }  // host owns the count
  go.onclick = async () => { start(await host({ app: "counter-demo", name: "Host" })); go.textContent = "Code: " + room.code; };
  j.onclick = async () => start(await join(code.value, { app: "counter-demo", name: prompt("Name?") || "Guest" }));
  inc.onclick = () => (room.isHost ? bump() : room.send({ inc: 1 }, "host"));
</script>
```

## How signaling works

Every nostr event uses one **ephemeral** kind, `25817`. Relays forward these events live and never store
them. Pulsar uses kinds 24393 and 34393, so the two never collide. Each side generates a throwaway
secp256k1 key for each session and signs its events with it (BIP-340 Schnorr). By default the library
connects to six relays at once and publishes to all of them. The first answer wins.

1. **Reserve a code (host).** The host picks a random code from `0000` to `9999`. It publishes a
   `probe` tagged `["x", "sigmoid1:<app>:<code>"]` and listens for 1.5 s. Any live host on that tag
   replies `taken`. A rival host probing the same code at the same time is also seen, and both back
   off. On a collision the host picks another code. If the code was requested with `opts.code`,
   `host()` rejects instead.
2. **Hello (joiner).** The joiner subscribes to events `p`-tagged with its own key. It publishes
   `hello` on the room's tag and repeats it every 2.5 s, because relays don't store ephemeral events.
3. **Offer (host).** The host creates an `RTCPeerConnection` and waits for ICE gathering. It then sends
   the SDP offer to the joiner (`p` tag), sealed with AES-256-GCM. The key comes from ECDH between the
   two keys, run through HKDF-SHA256 with info `sigmoid-signal-v1`. This is pulsar's construction.
4. **Answer (joiner).** The joiner decrypts the offer, and the sender's key becomes the host key. It
   sends back a sealed answer with its display name. The data channel opens. The host assigns a peer
   id, sends `welcome` with the peer list, and tells the others `join`.

After that, signaling (renegotiation, ICE candidates, guest↔guest media) goes over the data channels.
The library stops using the relays, except that the host keeps listening for new joiners.

**Security model.** A 4-digit code is not a secret.
- **Who can join:** anyone who has or guesses the code. Use `room.kick` and `room.locked` if you need
  control.
- **What encryption protects:** relays and passive observers learn only that someone is hosting or
  joining code X of app Y. The SDP (IP addresses, ICE credentials, DTLS fingerprints) is encrypted
  to the two endpoints.
- **The joiner trusts whichever host answers first.** A host is only as authentic as its signed reply
  to the hello. An active attacker who answers a hello before the real host can pose as the host.
- **What DTLS protects:** once connected, the WebRTC transport protects data from everyone except the
  peer you are connected to. The host sees every message, because it relays them.

## Limitations

- **No TURN.** The library uses STUN only: Google and Cloudflare. Peers behind symmetric NAT or
  strict firewalls can't connect, which includes some mobile carriers and corporate networks. `join`
  then rejects with "found the room but could not connect". You can pass your own TURN through
  `iceServers`.
- **Public relays.** Signaling depends on public relays being up and reachable, and some networks
  block many of them. You can override the list with `relays`.
- **The host is the hub.** All data goes through the host's uplink, and the room ends when the host
  leaves. There is no host migration. This suits rooms of up to about 20 peers.
- **Guest ↔ guest media** connections are direct and signaled via the host. They need their own NAT
  traversal, which can fail even when host connections work.
- **Messages are not echoed to the sender.** Apply your own changes locally.
- **Lossy messages** over 16 KB are sent reliably instead.
- **Codes are not secret.** See the security model above.

## Development

```sh
npm install
npm run build     # dist/sigmoid.js (+ .d.ts), prints size; commit dist/ with the change
npm test          # 3 headless Chromium instances over the live relays (needs /usr/bin/chromium, uv)
npm run timing    # time-to-connect
node build/relays.mjs  # after: npx esbuild scripts/relays.ts --bundle --platform=node --format=esm --outfile=build/relays.mjs
```
