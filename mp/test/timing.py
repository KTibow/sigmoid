# Time-to-connect: one host, a guest joins and leaves N times (fresh page each time, so relay sockets are cold).
import asyncio, os, sys, time, statistics
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from run import serve
from playwright.async_api import async_playwright
N = int(os.environ.get("N", "6"))
RELAYS = os.environ.get("RELAYS", "")
OPT = "app: 'timing'" + (", relays: " + repr(RELAYS.split(",")) if RELAYS else "")
async def main():
    srv = serve(); url = f"http://127.0.0.1:{srv.server_address[1]}/test/index.html"
    async with async_playwright() as p:
        ba = await p.chromium.launch(executable_path="/usr/bin/chromium"); A = await ba.new_page()
        await A.goto(url); await A.wait_for_function("window.ready")
        t0 = time.time(); a = await A.evaluate(f"sg.host({{{OPT}}}).then(watch)"); th = time.time() - t0
        bb = await p.chromium.launch(executable_path="/usr/bin/chromium")
        times = []
        for i in range(N):
            B = await bb.new_page(); await B.goto(url); await B.wait_for_function("window.ready")
            dt = await B.evaluate(f"(async () => {{ const t = performance.now(); await sg.join('{a['code']}', {{{OPT}}}).then(watch); const d = performance.now() - t; room.close(); return d }})()")
            times.append(dt / 1000); print(f"join {i+1}: {dt/1000:.2f}s", flush=True)
            await B.close(); await asyncio.sleep(0.5)
        print(f"host(): {th:.2f}s; join: median {statistics.median(times):.2f}s, min {min(times):.2f}s, max {max(times):.2f}s (n={N})")
        await ba.close(); await bb.close()
    srv.shutdown()
asyncio.run(main())
