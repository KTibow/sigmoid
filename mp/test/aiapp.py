# Drives build/ai-buzzer-local.html (written by a small model from llms.md only): host + 2 players.
import asyncio, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from run import serve, check
from playwright.async_api import async_playwright
async def main():
    srv = serve(); url = f"http://127.0.0.1:{srv.server_address[1]}/build/ai-buzzer-local.html"
    async with async_playwright() as p:
        pages = []
        for _ in range(3):
            pg = await (await p.chromium.launch(executable_path="/usr/bin/chromium")).new_page()
            pg.on("pageerror", lambda e: print("  [pageerror]", e)); await pg.goto(url); pages.append(pg)
        H, P1, P2 = pages
        await H.fill("#nameInput", "Hosty"); await H.click("#hostBtn")
        await H.wait_for_function("/^\\d{4}$/.test(document.querySelector('#roomCode').textContent)", timeout=15000)
        code = await H.text_content("#roomCode")
        for pg, name in ((P1, "Ann"), (P2, "Ben")):
            await pg.fill("#codeInput", code); await pg.fill("#nameInput", name); await pg.click("#joinBtn")
            await pg.wait_for_function("document.querySelector('#roomCode').textContent.length == 4", timeout=20000)
        await H.wait_for_function("['Ann','Ben'].every(n => document.querySelector('#players').textContent.includes(n))", timeout=10000)
        await P1.wait_for_function("document.querySelector('#players').textContent.includes('Ben')", timeout=10000)
        check("AI app: all players listed everywhere", True)
        await asyncio.gather(P2.evaluate("document.querySelector('#buzzBtn').click()"), P1.evaluate("new Promise(r => setTimeout(r, 30)).then(() => document.querySelector('#buzzBtn').click())"))
        for pg in pages: await pg.wait_for_function("document.querySelector('#winner').textContent == 'Ben'", timeout=10000)
        check("AI app: first buzz wins on all screens", True)
        await H.click("#resetBtn")
        await P1.wait_for_function("document.querySelector('#winner').textContent == ''", timeout=10000)
        await P1.click("#buzzBtn")
        for pg in pages: await pg.wait_for_function("document.querySelector('#winner').textContent == 'Ann'", timeout=10000)
        check("AI app: reset + new round", True)
        await P2.context.browser.close()
        await P1.wait_for_function("!document.querySelector('#players').textContent.includes('Ben')", timeout=30000)
        check("AI app: leave updates list", True)
    srv.shutdown()
asyncio.run(main())
