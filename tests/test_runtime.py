"""The app runtime: sigmoid.fetch, sigmoid.web and sigmoid.room in a generated app, across two browsers.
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

        # Room between two browsers: B gets the same app through live sharing
        await h.click(by_text(".bottom-bar button", "Share live"))
        await h.wait("/^\\d{4}$/.test(document.querySelector('.bottom-bar .live b')?.textContent)", 30)
        share = await h.eval("document.querySelector('.bottom-bar .live b').textContent")
        await g.goto(BASE + f"/code?join={share}")
        await g.wait(f"{FRAME}?.title == 'Runtime test'", 40)
        await g.wait(f"{text('#f')} && !{text('#f')}.includes('waiting')", 40)
        print("guest", await g.eval(text("#f")))

        await h.eval(f"{FRAME}.querySelector('#host').click()")
        await h.wait(f"{text('#room')}?.includes('hosting')", 30)
        code = (await h.eval(text("#room"))).split()[-1]
        print("app room:", code)
        await g.eval(f"(d => {{ d.querySelector('#code').value = '{code}'; d.querySelector('#join').click() }})({FRAME})")
        await g.wait(f"{FRAME}?.querySelectorAll('#log li').length && [...{FRAME}.querySelectorAll('#log li')].some(l => l.textContent.includes('echo'))", 40)
        print("guest room:", await g.eval(text("#room")), await g.eval(f"[...{FRAME}.querySelectorAll('#log li')].map(l => l.textContent)"))
        print("host log:", await h.eval(f"[...{FRAME}.querySelectorAll('#log li')].map(l => l.textContent)"))
        await g.shot("runtime-guest")

        # Re-rendering the app (any edit) closes its rooms: the guest's room should close
        await h.click("document.querySelector('.bottom-bar [title=\"HTML\"]')")
        await h.eval("(t => { t.value = t.value.replace('Runtime test', 'Runtime test 2'); t.dispatchEvent(new Event('input', {bubbles: true})) })(document.querySelector('textarea.html'))")
        await asyncio.sleep(3)
        print("console:", [c for c in h.console + g.console if "vite" not in c][:10])


asyncio.run(main())
