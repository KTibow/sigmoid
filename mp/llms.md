# sigmoid-mp: multiplayer for browser apps (4-digit room codes, WebRTC)

```js
import { host, join } from "https://cdn.jsdelivr.net/gh/KTibow/sigmoid@main/mp/dist/sigmoid.js";
```
Use inside `<script type="module">`. No server or API key is needed.

## API
- `const room = await host({ app: "my-app", name })`: creates a room in about 2 s. Show `room.code` (4 digits, e.g. "0427") to the user.
- `const room = await join(code, { app: "my-app", name })`: connects in about 1 s. It throws if the room is not found, so catch the error and show it.
- `app` must be the same unique string in `host` and `join`.
- `room.id` is my id. The host's id is always `"host"`. Also `room.isHost`, `room.name`, `room.code`.
- `room.peers` is everyone except me, as `[{ id, name }]`. `room.peer(id)` returns `{ id, name }`.
- `room.send(data)` sends to everyone else. `room.send(data, id)` sends to one peer. Guests reach the host with `room.send(data, "host")`.
- `data` is any JSON value. It may contain `Uint8Array` or `ArrayBuffer`, which arrive as `Uint8Array`. Large messages (MBs) are fine.
- `room.send(data, { lossy: true })` is for small, frequent updates such as positions. Delivery is not guaranteed.
- `room.on("message", (data, from) => {})`, where `from` is the sender's id.
- `room.on("join", peer => {})` and `room.on("leave", peer => {})`.
- `room.on("close", reason => {})` fires when the host left or you closed.
- `room.close()` leaves. The host closing ends the room for everyone.
- Host only: `room.kick(id)`, and `room.locked = true` to stop new joins.
- Media: `room.connection(id).addTrack(track, stream)`. Receivers handle `room.on("track", (e, from) => video.srcObject = e.streams[0])`. Add tracks for late joiners in `"join"`.

## Rules
- A sender never receives its own message, so apply your own changes locally as well.
- The host is the source of truth. In the host's `"join"` handler, send the current state to the new peer: `room.send(state, peer.id)`.
- Register handlers right after `await host()` or `await join()`. Messages that arrive earlier are queued.
- Put a `type` field on messages to tell kinds apart.

## Example: shared tally (anyone can add; the host owns the total)
```js
let room, total = 0;
const render = () => (out.textContent = total);
async function start(r) {
  room = r;
  room.on("message", (m) => {
    if (m.type === "add" && room.isHost) { total += m.n; room.send({ type: "total", total }); }
    if (m.type === "total") total = m.total;
    render();
  });
  room.on("join", (p) => room.isHost && room.send({ type: "total", total }, p.id));
}
hostBtn.onclick = async () => { await start(await host({ app: "tally-x1" })); codeEl.textContent = room.code; };
joinBtn.onclick = () => join(codeInput.value, { app: "tally-x1" }).then(start, (e) => alert(e.message));
addBtn.onclick = () => {
  if (room.isHost) { total++; room.send({ type: "total", total }); render(); }
  else room.send({ type: "add", n: 1 }, "host");
};
```

## Example: host-run quiz (guests answer privately to the host)
```js
// Host
const room = await host({ app: "quiz-x1", name: "Quizmaster" });
const scores = {};
let q = { text: "2+2?", choices: ["3", "4"], answer: 1 };
room.on("join", (p) => { scores[p.id] = 0; room.send({ type: "question", text: q.text, choices: q.choices }, p.id); });
room.on("message", (m, from) => {
  if (m.type === "answer" && m.choice === q.answer) scores[from]++;
  room.send({ type: "scores", scores: room.peers.map((p) => [p.name, scores[p.id] || 0]) });
});
function ask(next) { q = next; room.send({ type: "question", text: q.text, choices: q.choices }); }

// Guest
const room = await join(code, { app: "quiz-x1", name });
room.on("message", (m) => {
  if (m.type === "question") showQuestion(m, (i) => room.send({ type: "answer", choice: i }, "host"));
  if (m.type === "scores") showScores(m.scores);
});
room.on("close", () => alert("The host left"));
```
