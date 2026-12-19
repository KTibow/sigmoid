# Drives examples/counter.html in two browsers like a person would.
import asyncio, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from run import serve, check, results
from playwright.async_api import async_playwright
async def main():
    srv = serve(); url = f"http://127.0.0.1:{srv.server_address[1]}/examples/counter.html"
    async with async_playwright() as p:
        A = await (await p.chromium.launch(executable_path="/usr/bin/chromium")).new_page()
        B = await (await p.chromium.launch(executable_path="/usr/bin/chromium")).new_page()
        for pg in (A, B): pg.on("pageerror", lambda e: print("  [pageerror]", e)); await pg.goto(url)
        await A.click("#go"); await A.wait_for_function("go.textContent.startsWith('Code: ')", timeout=15000)
        code = (await A.text_content("#go")).split()[-1]
        B.on("dialog", lambda d: asyncio.ensure_future(d.accept("Bea")))
        await B.fill("#code", code); await B.click("#j")
        await B.wait_for_function("!inc.disabled", timeout=20000)
        await A.wait_for_function("who.textContent.includes('Bea')", timeout=10000)
        await B.click("#inc"); await B.click("#inc"); await A.click("#inc")
        await A.wait_for_function("n.textContent == '3'", timeout=10000); await B.wait_for_function("n.textContent == '3'", timeout=10000)
        check("counter example: 3 clicks across 2 browsers -> 3 on both", True, await B.text_content("#who"))
    srv.shutdown()
asyncio.run(main())
