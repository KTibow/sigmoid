"""Screenshots for visual polish: top controls and chats menu (both themes), picker short list.
Usage: uv run --with websockets python tests/shots_polish.py BASE_URL PREFIX"""

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser  # noqa: E402
from test_chat import ask  # noqa: E402

BASE, PREFIX = sys.argv[1], sys.argv[2]
ROWS = "[...document.querySelectorAll('.picker .row')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())"


async def hover(p, x, y):
    await p.send("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(BASE + "/")
        await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
        await p.click("document.querySelector('.picker .chooser')")
        await p.wait("document.querySelector('.picker .row')")
        print("short list:", await p.eval(ROWS))
        await p.shot(f"{PREFIX}-picker")
        await p.eval("document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}))")
        await ask(p, "Say hi in three words.")
        await p.click("[...document.querySelectorAll('.chooser')].find(e => e.textContent.includes('Search'))")
        for theme in ("light", "dark"):
            await p.theme(theme)
            await hover(p, 640, 400)
            await asyncio.sleep(0.4)
            await p.shot(f"{PREFIX}-top-{theme}")
            await hover(p, 40, 30)
            await asyncio.sleep(0.4)
            await p.shot(f"{PREFIX}-chats-{theme}")


asyncio.run(main())
