"""m3-layer: hover tint (::after opacity) and click ripple on chips, menu items, picker rows and bottom-bar buttons.
Usage: uv run --with websockets python tests/check_layers.py BASE_URL"""

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser  # noqa: E402
from test_code import generate  # noqa: E402

BASE = sys.argv[1]
results = []


async def center(p, sel):
    return await p.eval(f"(() => {{ const r = ({sel}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }})()")


async def check(p, name, sel, shot=None):
    x, y = await center(p, sel)
    await p.send("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)
    await asyncio.sleep(0.3)
    tint = await p.eval(f"getComputedStyle({sel}, '::after').opacity")
    await p.send("Input.dispatchMouseEvent", type="mousePressed", x=x, y=y, button="left", clickCount=1)
    await asyncio.sleep(0.12)
    ripple = await p.eval(f"!!({sel})?.querySelector('svg.active-ripple')")
    if shot:
        await p.shot(shot)
    await p.send("Input.dispatchMouseEvent", type="mouseReleased", x=x, y=y, button="left", clickCount=1)
    results.append((name, tint, ripple))
    print(f"{name}: hover tint {tint}, ripple {ripple}")
    await asyncio.sleep(0.5)


def q(s):
    return f"document.querySelector({s!r})"


async def main():
    # Headless chromium reports (hover: none); pretend to have a mouse so the hover tint applies
    async with Browser(flags=["--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4"]) as b:
        p = await b.page()
        await p.goto(BASE + "/")
        await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
        print("html.js:", await p.eval("document.documentElement.classList.contains('js')"))
        await check(p, "Prompt chip", q(".top-right-controls .chooser"), "layer-ripple-chip")
        await p.key("Escape", "Escape", 27)
        await check(p, "Search chip", "[...document.querySelectorAll('.top-right-controls .chooser')].at(-1)")
        await check(p, "Search chip (off)", "[...document.querySelectorAll('.top-right-controls .chooser')].at(-1)")
        # Chats menu opens on hover
        x, y = await center(p, q(".chats > span"))
        await p.send("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)
        await asyncio.sleep(0.6)
        await check(p, "Chats: New chat", q(".chats .menu button"))
        await p.send("Input.dispatchMouseEvent", type="mouseMoved", x=640, y=400)
        await asyncio.sleep(0.6)
        # Picker rows: the press opens the menu, so check the row tint and ripple without releasing on it
        await p.mouse_click(q(".picker .chooser"))
        await asyncio.sleep(0.8)
        x, y = await center(p, q(".popup-models .model"))
        await p.send("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)
        await asyncio.sleep(0.3)
        tint = await p.eval("getComputedStyle(document.querySelector('.popup-models .model'), '::after').opacity")
        await p.send("Input.dispatchMouseEvent", type="mousePressed", x=x, y=y, button="left", clickCount=1)
        await asyncio.sleep(0.12)
        ripple = await p.eval("!!document.querySelector('.popup-models .model svg.active-ripple')")
        await p.shot("layer-ripple-picker")
        print(f"Picker row: hover tint {tint}, ripple {ripple}")
        results.append(("Picker row", tint, ripple))
        await p.key("Escape", "Escape", 27)
        await p.send("Input.dispatchMouseEvent", type="mouseReleased", x=x, y=y, button="left", clickCount=1)
        await asyncio.sleep(0.8)

        await p.goto(BASE + "/code")
        await generate(p, "a counter")
        await check(p, "Segment (HTML)", q('.segments button[title="HTML"]'))
        await check(p, "Segment (App)", q('.segments button[title="App"]'))
        await check(p, "Share pill", q(".bottom-bar .pill"), "layer-ripple-share")
        await p.eval("document.querySelector('.bottom-bar textarea').focus()")
        await p.type("x")
        await check(p, "Send", q('.send[title="Send"]'))

    bad = [r for r in results if r[1] in ("0", None) or not r[2]]
    print("FAIL" if bad else "PASS", bad)


asyncio.run(main())
