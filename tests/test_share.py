"""Live sharing between two real chromium instances (signaling over public nostr relays, WebRTC between them).
Usage: uv run --with websockets python tests/test_share.py BASE_URL mockdir"""

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser, by_text  # noqa: E402
from test_code import FRAME, generate, hover_nav  # noqa: E402

BASE = sys.argv[1]


async def main():
    async with Browser(9533, "host") as a, Browser(9534, "guest") as b:
        h = await a.page()
        g = await b.page()

        await h.goto(BASE + "/code")
        await generate(h, "a counter")
        await h.click(by_text(".bottom-bar button", "Share"))
        await h.wait("/^\\d{4}$/.test(document.querySelector('.bottom-bar .live b')?.textContent)", 30)
        code = await h.eval("document.querySelector('.bottom-bar .live b').textContent")
        print("host is live with code", code)

        # The guest loads it through the menu's code box
        await g.goto(BASE + "/")
        await hover_nav(g)
        await g.eval("document.querySelector('#nav-code').focus()")
        await g.type(code)
        assert await g.eval("document.querySelector('.panel .row button').textContent.trim()") == "Load"
        await g.click("document.querySelector('.panel .row button')")
        await asyncio.sleep(0.5)
        await g.wait(f"{FRAME}?.title", 40)
        print("guest sees:", await g.eval(f"{FRAME}.title"), "|", await g.eval("document.querySelector('.bottom-bar .live').textContent.trim()"))
        await h.wait("document.querySelector('.bottom-bar .live')?.textContent.includes('1 watching')", 10)
        print("host shows:", await h.eval("document.querySelector('.bottom-bar .live').textContent.trim()"))
        await h.shot("share-host")
        await g.shot("share-guest")

        # Changes reach the guest live
        await generate(h, "make it v2")
        await g.wait(f"{FRAME}?.title == 'Mock counter v2'", 15)
        print("guest after host's follow-up:", await g.eval(f"{FRAME}.title"))

        # The guest saves a copy: it becomes theirs and they leave the room
        await g.click(by_text(".bottom-bar button", "Save"))
        await asyncio.sleep(0.5)
        print("guest copy:", await g.eval("location.pathname + location.hash"))
        assert await g.eval("location.hash.length > 1")
        await h.wait("document.querySelector('.bottom-bar .live')?.textContent.includes('0 watching')", 20)
        print("host after guest left:", await h.eval("document.querySelector('.bottom-bar .live').textContent.trim()"))
        await hover_nav(g)
        print("guest gallery:", await g.eval("[...document.querySelectorAll('.gallery .title')].map(t => t.textContent)"))

        # Join again, then the host stops sharing
        await g.goto(BASE + f"/code?join={code}")
        await g.wait(f"{FRAME}?.title == 'Mock counter v2'", 40)
        await h.click("document.querySelector('.bottom-bar button[title=\"Stop sharing\"]')")
        await g.wait("document.querySelector('.bottom-bar .live')?.textContent.includes('ended')", 30)
        print("guest after host stopped:", await g.eval("document.querySelector('.bottom-bar .live').textContent.trim()"))

        # A code nobody is using
        await g.goto(BASE + "/code?join=9999")
        await g.wait("document.body.innerText.includes('No room with code')", 40)
        print("bad code:", await g.eval("[...document.querySelectorAll('*')].find(e => e.children.length == 0 && e.textContent.includes('No room with code'))?.textContent"))
        print("console:", [c for c in h.console + g.console if "monoidentity" not in c and "vite" not in c][:6])


asyncio.run(main())
