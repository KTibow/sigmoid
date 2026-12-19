# End-to-end test: 3 headless Chromium instances, live nostr relays, real WebRTC.
import asyncio, http.server, json, os, sys, threading, time, functools
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
results = []

def check(name, ok, info=""):
    results.append((name, bool(ok), info))
    print(("PASS" if ok else "FAIL"), name, info, flush=True)

def serve():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    h.log_message = lambda *a: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

async def until(page, js, timeout=20):
    t0 = time.time()
    while time.time() - t0 < timeout:
        v = await page.evaluate(js)
        if v: return v
        await asyncio.sleep(0.1)
    return None

async def main():
    srv = serve()
    url = f"http://127.0.0.1:{srv.server_address[1]}/test/index.html"
    extra = sys.argv[1:]
    async with async_playwright() as p:
        async def browser():
            b = await p.chromium.launch(executable_path="/usr/bin/chromium", args=extra)
            pg = await b.new_page()
            pg.on("console", lambda m: m.type in ("error", "warning") and print("  [console]", m.text, flush=True))
            pg.on("pageerror", lambda e: print("  [pageerror]", e, flush=True))
            await pg.goto(url)
            await pg.wait_for_function("window.ready")
            return b, pg
        (ba, A), (bb, B), (bc, C) = [await browser() for _ in range(3)]
        ev = lambda pg, js: pg.evaluate(f"ev.filter(x => {js})")

        t0 = time.time()
        a = await A.evaluate("sg.host({name: 'Alice', app: 'test'}).then(watch)")
        check("host() reserves a code", len(a["code"]) == 4, f"code={a['code']} in {time.time()-t0:.2f}s")
        code = a["code"]

        t0 = time.time()
        b = await B.evaluate(f"sg.join('{code}', {{name: 'Bob', app: 'test'}}).then(watch)")
        check("B join()", b["id"], f"id={b['id']} in {time.time()-t0:.2f}s peers={b['peers']}")
        check("A sees B join", await until(A, f"ev.some(x => x.e=='join' && x.peer.id=='{b['id']}' && x.peer.name=='Bob')"))
        check("B sees host in peers", any(x["id"] == "host" and x["name"] == "Alice" for x in b["peers"]))

        await B.evaluate("room.send({hello: 'from B'})")
        m = await until(A, "ev.find(x => x.e=='message' && x.data.hello=='from B')")
        check("guest -> host message", m and m["from"] == b["id"], str(m and m["from"]))
        await A.evaluate("room.send({hello: 'from A'})")
        m = await until(B, "ev.find(x => x.e=='message' && x.data.hello=='from A')")
        check("host -> guest broadcast", m and m["from"] == "host")

        t0 = time.time()
        c = await C.evaluate(f"sg.join('{code}', {{name: 'Carol', app: 'test'}}).then(watch)")
        check("late join C", c["id"], f"id={c['id']} in {time.time()-t0:.2f}s peers={[x['name'] for x in c['peers']]}")
        check("C sees host and B in peers", {x["id"] for x in c["peers"]} == {"host", b["id"]})
        check("B gets join event for C", await until(B, f"ev.some(x => x.e=='join' && x.peer.id=='{c['id']}')"))

        await C.evaluate("room.send({n: 42})")
        ma = await until(A, "ev.find(x => x.e=='message' && x.data.n==42)")
        mb = await until(B, "ev.find(x => x.e=='message' && x.data.n==42)")
        check("guest broadcast reaches host and other guest", ma and mb and ma["from"] == c["id"] == mb["from"])
        check("no echo to sender", not await ev(C, "x.e=='message' && x.data.n==42"))

        await B.evaluate(f"room.send({{secret: 1}}, '{c['id']}')")
        mc = await until(C, "ev.find(x => x.e=='message' && x.data.secret==1)")
        await asyncio.sleep(1)
        check("guest -> guest DM", mc and mc["from"] == b["id"] and not await ev(A, "x.e=='message' && x.data.secret==1"))
        await A.evaluate(f"room.send('only C', '{c['id']}')")
        mc = await until(C, "ev.find(x => x.e=='message' && x.data=='only C')")
        await asyncio.sleep(1)
        check("host -> guest DM", mc and not await ev(B, "x.e=='message' && x.data=='only C'"))
        await C.evaluate("room.send('to host', 'host')")
        ma = await until(A, "ev.find(x => x.e=='message' && x.data=='to host')")
        await asyncio.sleep(1)
        check("guest -> host-only DM", ma and not await ev(B, "x.e=='message' && x.data=='to host'"))

        # binary, top-level and nested
        await B.evaluate("room.send(new Uint8Array([1,2,3,250]))")
        got = await until(C, "(() => { const m = ev.find(x => x.e=='message' && x.data instanceof Uint8Array); return m && Array.from(m.data) })()")
        check("binary Uint8Array relayed", got == [1, 2, 3, 250], str(got))
        await A.evaluate("room.send({kind: 'img', bytes: new Uint8Array([9,8,7]).buffer, list: [new Uint8Array([5])]})")
        got = await until(B, "(() => { const m = ev.find(x => x.e=='message' && x.data.kind=='img'); return m && [Array.from(m.data.bytes), Array.from(m.data.list[0])] })()")
        check("nested binary in JSON", got == [[9, 8, 7], [5]], str(got))

        # large messages: 300 KB string from host, 1 MB binary from a guest relayed via host
        t0 = time.time()
        await A.evaluate("room.send({html: '<p>' + 'x'.repeat(300000) + '</p>'})")
        got = await until(C, "(() => { const m = ev.find(x => x.e=='message' && x.data.html); return m && m.data.html.length })()")
        check("300 KB message host -> guest", got == 300007, f"{got} chars in {time.time()-t0:.2f}s")
        t0 = time.time()
        await B.evaluate("{ const b = new Uint8Array(1 << 20); for (let i = 0; i < b.length; i++) b[i] = i * 7 & 255; room.send({bulk: b}) }")
        got = await until(C, "(() => { const m = ev.find(x => x.e=='message' && x.data.bulk); if (!m) return; const b = m.data.bulk; for (let i = 0; i < b.length; i++) if (b[i] != (i * 7 & 255)) return 'corrupt'; return b.length })()", 30)
        check("1 MB binary guest -> host -> guest", got == 1 << 20, f"{got} in {time.time()-t0:.2f}s")
        if got != 1 << 20:
            print("  A has it:", await A.evaluate("ev.filter(x => x.e=='message' && x.data && x.data.bulk).map(x => x.data.bulk.length)"))
            print("  C msgs:", await C.evaluate("ev.filter(x => x.e=='message').map(x => typeof x.data == 'object' ? Object.keys(x.data).join() : String(x.data).slice(0, 20))"))

        # lossy channel
        await B.evaluate("for (let i = 0; i < 20; i++) room.send({pos: i}, {lossy: true})")
        got = await until(A, "ev.filter(x => x.e=='message' && x.data.pos != null).length >= 15")
        n = await A.evaluate("ev.filter(x => x.e=='message' && x.data.pos != null).length")
        check("lossy messages", got, f"{n}/20 arrived")

        # media: host -> guest track (renegotiation over the data channel)
        js_track = "(() => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64; const g = cv.getContext('2d'); setInterval(() => { g.fillStyle = '#' + Math.floor(Math.random()*4095).toString(16); g.fillRect(0,0,64,64) }, 50); const s = cv.captureStream(10); return s })()"
        t0 = time.time()
        await A.evaluate(f"{{ const s = {js_track}; room.connection('{b['id']}').addTrack(s.getVideoTracks()[0], s) }}")
        got = await until(B, "ev.find(x => x.e=='track' && x.from=='host')")
        check("host -> guest video track", got, f"in {time.time()-t0:.2f}s")
        # guest -> guest direct track (signaled via host)
        t0 = time.time()
        await B.evaluate(f"{{ const s = {js_track}; room.connection('{c['id']}').addTrack(s.getVideoTracks()[0], s) }}")
        got = await until(C, f"ev.find(x => x.e=='track' && x.from=='{b['id']}')", 25)
        check("guest -> guest direct video track", got, f"in {time.time()-t0:.2f}s")
        await A.evaluate("room.send('still ok')")
        check("data still flows after renegotiation", await until(B, "ev.some(x => x.e=='message' && x.data=='still ok')"))

        # code collision: a second host asking for the same code must be refused
        bd = await p.chromium.launch(executable_path="/usr/bin/chromium", args=extra)
        D = await bd.new_page(); await D.goto(url); await D.wait_for_function("window.ready")
        err = await D.evaluate(f"sg.host({{app: 'test', code: '{code}'}}).then(() => 'no error', e => e.message)")
        check("taken code is refused", "in use" in err, err)
        t0 = time.time()
        err = await D.evaluate("sg.join('0000', {app: 'nonexistent-app', timeout: 6000}).then(() => 'joined?', e => e.message)")
        check("join to missing room fails cleanly", "no room" in err, f"{err} ({time.time()-t0:.1f}s)")
        await bd.close()

        # leave: B closes politely
        t0 = time.time()
        await B.evaluate("room.close()")
        la = await until(A, f"ev.find(x => x.e=='leave' && x.peer.id=='{b['id']}')")
        check("host sees polite leave", la, f"{time.time()-t0:.2f}s")
        lc = await until(C, f"ev.find(x => x.e=='leave' && x.peer.id=='{b['id']}')")
        check("other guest sees leave", lc and {x["id"] for x in await C.evaluate("room.peers")} == {"host"})

        # late join after a leave, then abrupt crash of C
        t0 = time.time()
        b2 = await B.evaluate(f"ev.length = 0, sg.join('{code}', {{name: 'Bob2', app: 'test'}}).then(watch)")
        check("rejoin after leave", b2["id"], f"in {time.time()-t0:.2f}s")
        t0 = time.time()
        await bc.close()
        la = await until(A, f"ev.find(x => x.e=='leave' && x.peer.id=='{c['id']}')", 40)
        check("host detects crashed guest (browser killed)", la, f"{time.time()-t0:.2f}s")
        check("guest notified of crashed guest", await until(B, f"ev.some(x => x.e=='leave' && x.peer.id=='{c['id']}')"))

        # host leaves: guest gets close
        t0 = time.time()
        await A.evaluate("room.close()")
        cl = await until(B, "ev.find(x => x.e=='close')")
        check("guest gets close when host leaves", cl, f"{cl and cl['reason']} {time.time()-t0:.2f}s")
        await ba.close(); await bb.close()
    srv.shutdown()
    fails = [r for r in results if not r[1]]
    print(f"\n{len(results)-len(fails)}/{len(results)} passed")
    sys.exit(1 if fails else 0)

if __name__ == "__main__": asyncio.run(main())
