"""The app runtime: sigmoid.fetch, sigmoid.web and sigmoid.room in a generated app, across two browsers
(the app's room is the page's share room, so one code opens both).
Usage: uv run --with websockets python tests/test_runtime.py BASE_URL mockdir"""

import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser, by_text  # noqa: E402
from test_code import FRAME, generate  # noqa: E402

BASE = sys.argv[1]
APP = open(os.path.join(os.path.dirname(__file__), "runtime-app.html")).read()
FLAGS = ["--allow-loopback-in-peer-connection"]


def text(sel):
    return f"{FRAME}?.querySelector({json.dumps(sel)})?.textContent"


async def main():
    async with Browser(9533, "rt-a", FLAGS) as a, Browser(9534, "rt-b", FLAGS) as b:
        h = await a.page()
        g = await b.page()

        await h.goto(BASE + "/code")
        await generate(h, "a counter")
        # Replace the app with the runtime test app through the HTML editor
        await h.click("document.querySelector('.bottom-bar [title=\"HTML\"]')")
        await h.eval(f"(t => {{ t.value = {json.dumps(APP)}; t.dispatchEvent(new Event('input', {{bubbles: true}})) }})(document.querySelector('textarea.html'))")
        await h.click("document.querySelector('.bottom-bar [title=\"App\"]')")
        await h.wait(f"{FRAME}?.title == 'Runtime test'", 10)

        await h.wait(f"{text('#f')} && !{text('#f')}.includes('waiting')", 40)
        print(await h.eval(text("#f")))
        await h.wait(f"{FRAME}.querySelector('#web iframe')?.contentDocument?.title == 'Example Domain'", 60)
        print("web frame title:", await h.eval(f"{FRAME}.querySelector('#web iframe')?.contentDocument?.title"),
              "| src:", await h.eval(f"{FRAME}.querySelector('#web iframe')?.src"))
        print("log:", await h.eval(f"[...{FRAME}.querySelectorAll('#log li')].map(l => l.textContent)"))
        await h.shot("runtime-app")

        # One code for both: the app asking for its room starts the page's share
        await h.eval(f"{FRAME}.querySelector('#room-btn').click()")
        await h.wait(f"{text('#room')}?.includes('as host')", 30)
        code = (await h.eval(text("#room"))).split()[1]
        bar = await h.eval("document.querySelector('.bottom-bar .live b')?.textContent")
        print("app room:", await h.eval(text("#room")), "| share code:", bar)
        assert bar == code

        # The guest joins with that one code, gets the app and is already in its room
        await g.goto(BASE + f"/code?join={code}")
        await g.wait(f"{FRAME}?.title == 'Runtime test'", 40)
        await g.wait(f"{text('#f')} && !{text('#f')}.includes('waiting')", 40)
        print("guest", await g.eval(text("#f")))
        await g.eval(f"{FRAME}.querySelector('#room-btn').click()")
        log = lambda: f"[...{FRAME}.querySelectorAll('#log li')].map(l => l.textContent)"
        await g.wait(f"{log()}.includes('got echo hello from host') && {log()}.includes('track: video')", 40)
        guest_log = await g.eval(log())
        host_log = await h.eval(log())
        print("guest room:", await g.eval(text("#room")), guest_log)
        print("host log:", host_log)
        # 'welcome' was sent before the guest's app asked for the room; it was kept for it
        assert "got welcome from host" in guest_log
        assert any(l.startswith("got hello from ") for l in host_log)
        assert await g.eval(text("#room")) == f"room: {code} as " + host_log[0].split()[-1]
        await g.shot("runtime-guest")

        # Re-rendering the app (any edit) keeps the room: it belongs to the page
        await h.click("document.querySelector('.bottom-bar [title=\"HTML\"]')")
        await h.eval("(t => { t.value = t.value.replace('Runtime test', 'Runtime test 2'); t.dispatchEvent(new Event('input', {bubbles: true})) })(document.querySelector('textarea.html'))")
        await h.click("document.querySelector('.bottom-bar [title=\"App\"]')")
        await g.wait(f"{FRAME}?.title == 'Runtime test 2'", 20)
        print("guest got the edit; host still live:", await h.eval("document.querySelector('.bottom-bar .live')?.textContent.trim()"))
        await h.eval(f"{FRAME}.querySelector('#room-btn').click()")
        await h.wait(f"{text('#room')}?.includes('as host')", 10)
        await g.eval(f"{FRAME}.querySelector('#room-btn').click()")
        await g.wait(f"{log()}.includes('got echo hello from host')", 20)
        print("after edit, same code:", await h.eval(text("#room")), "| guest:", await g.eval(log()))
        assert code in await h.eval(text("#room"))

        # Stopping the share closes the app's room for both
        await h.click("document.querySelector('.bottom-bar button[title=\"Stop sharing\"]')")
        await g.wait(f"{log()}.some(l => l.startsWith('closed'))", 30)
        print("guest after stop:", await g.eval(log()), "|", await g.eval("document.querySelector('.bottom-bar .live')?.textContent.trim()"))
        print("console:", [c for c in h.console + g.console if "vite" not in c][:10])


asyncio.run(main())
