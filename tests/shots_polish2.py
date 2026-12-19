"""Screenshots for the polish pass: menu (closed/open), segmented control, bottom bar alignment, picker on the code page.
Usage: uv run --with websockets python tests/shots_polish2.py BASE_URL MOCKDIR"""

import asyncio
import base64
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import SHOTS, Browser  # noqa: E402
from test_code import generate  # noqa: E402

BASE = sys.argv[1]


async def clip(p, name, x, y, w, h, scale=3):
    r = await p.send("Page.captureScreenshot", format="png", clip=dict(x=x, y=y, width=w, height=h, scale=scale))
    with open(os.path.join(SHOTS, name + ".png"), "wb") as f:
        f.write(base64.b64decode(r["data"]))


async def rect(p, sel):
    return await p.eval(f"(() => {{ const r = document.querySelector({sel!r}).getBoundingClientRect(); return [r.x, r.y, r.width, r.height] }})()")


async def hover(p, x, y):
    await p.send("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(BASE + "/code")
        await generate(p, "a counter")
        await p.theme("dark")
        await hover(p, 640, 300)
        await asyncio.sleep(0.6)
        x, y, w, h = await rect(p, ".segments")
        await clip(p, "segments-app", x - 8, y - 8, w + 16, h + 16, 4)
        await p.click("document.querySelector('.segments button[title=\"HTML\"]')")
        await asyncio.sleep(0.4)
        await clip(p, "segments-html", x - 8, y - 8, w + 16, h + 16, 4)
        await p.click("document.querySelector('.segments button[title=\"App\"]')")
        await asyncio.sleep(0.4)
        await p.eval("document.querySelector('.bottom-bar textarea').focus()")
        await asyncio.sleep(0.3)
        await clip(p, "bar-placeholder-zoom", 0, 800 - 72, 640, 72, 2)
        await p.type("Make it blue")
        await asyncio.sleep(0.3)
        await clip(p, "bar-typed-zoom", 0, 800 - 72, 640, 72, 2)
        await p.shot("code-app-dark-after")
        await p.eval("document.querySelector('.bottom-bar textarea').blur()")
        # Menu inline on the code page
        bx, by, bw, bh = await rect(p, ".nav")
        await hover(p, bx + bw / 2, by + bh / 2)
        await asyncio.sleep(0.8)
        await p.shot("menu-code-open-dark")
        await hover(p, 640, 300)
        await asyncio.sleep(0.8)
        # The model picker, opened from the code bar
        await p.mouse_click("document.querySelector('.picker .chooser')")
        await asyncio.sleep(0.8)
        await p.shot("picker-code-dark")
        await p.key("Escape", "Escape", 27)
        await asyncio.sleep(0.8)

        await p.goto(BASE + "/")
        await p.theme("dark")
        await hover(p, 640, 300)
        await asyncio.sleep(0.6)
        await p.shot("menu-closed-dark")
        await clip(p, "menu-closed-zoom", 0, 800 - 80, 200, 80, 3)
        bx, by, bw, bh = await rect(p, ".nav")
        await hover(p, bx + bw - 12, by + bh / 2)
        await asyncio.sleep(0.15)
        await p.shot("menu-opening-dark")
        await asyncio.sleep(0.8)
        await p.shot("menu-open-dark")
        await p.eval("document.querySelector('#nav-code').focus()")
        await p.type("12")
        await asyncio.sleep(0.2)
        print("button with 2 digits:", await p.eval("document.querySelector('.panel .row button').textContent.trim()"),
              await p.eval("document.querySelector('.panel .row button').disabled"))
        await p.type("34")
        await asyncio.sleep(0.2)
        print("button with 4 digits:", await p.eval("document.querySelector('.panel .row button').textContent.trim()"))
        await clip(p, "menu-open-load-zoom", 0, 800 - 90, 420, 90, 2)
        await hover(p, 900, 300)
        await asyncio.sleep(0.8)

        # Home composer
        await p.eval("document.querySelector('textarea').focus()")
        await asyncio.sleep(0.3)
        await clip(p, "home-composer-zoom", 230, 800 - 72, 1050, 72, 2)



asyncio.run(main())
