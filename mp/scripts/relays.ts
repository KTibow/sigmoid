// Checks each relay forwards our ephemeral kind: subscribe by tag, publish, time the echo.
import { Keys, Pool, DEFAULT_RELAYS } from "../src/nostr";
const urls = process.argv.length > 2 ? process.argv.slice(2) : DEFAULT_RELAYS;
const k = new Keys();
await Promise.all(urls.map(async (url) => {
  const t0 = Date.now();
  const pool = new Pool([url], false);
  try { await Promise.race([pool.ready, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), 8000))]); }
  catch (e) { console.log(url, "connect failed", String(e)); pool.close(); return; }
  const open = Date.now() - t0;
  const tag = "sigmoid-test:" + Math.random().toString(36).slice(2);
  const got = new Promise<number>((res) => { pool.sub([{ kinds: [25817], "#x": [tag] }], () => res(Date.now() - t0)); setTimeout(() => res(-1), 8000); });
  const e = await k.event([["x", tag]], "test");
  // pool.pub marks it seen; re-send raw so the echo is not de-duplicated.
  setTimeout(() => (pool as any).each(["EVENT", e]), 300);
  console.log(url, "open", open, "ms; echo", await got, "ms");
  pool.close();
}));
