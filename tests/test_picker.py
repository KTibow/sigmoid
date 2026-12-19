"""Model picker (cosine's, ported): the Pareto list, show all, Thinking/Direct, expensive toggle, (i), persistence, and a chat on the chosen model.
Usage: uv run --with websockets python tests/test_picker.py BASE_URL [model-name-substring]"""

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser, by_text  # noqa: E402
from test_chat import ask  # noqa: E402

BASE = sys.argv[1]
PICK = sys.argv[2] if len(sys.argv) > 2 else "GLM"

ROWS = "[...document.querySelectorAll('.popup-models .model')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())"
CHOOSER = "document.querySelector('.picker .chooser')"


def toggle(text):
    return f"{by_text('.popup-filters label', text)}.querySelector('input')"


INFO = "document.querySelector('.popup-filters label[title=\"About these models\"] input')"


async def open_menu(p):
    await p.mouse_click(CHOOSER)
    await p.wait("document.querySelector('.popup-models .model')")
    await asyncio.sleep(0.7)  # the slide


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(BASE + "/")
        await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
        print("default:", await p.eval("document.querySelector('.picker .chooser span').textContent"))
        # Mid-slide, to show the animation exists
        await p.mouse_click(CHOOSER)
        await asyncio.sleep(0.15)
        await p.shot("picker-opening")
        await asyncio.sleep(0.7)
        short = await p.eval(ROWS)
        print("frontier:", len(short), short)
        await p.shot("picker-light")
        await p.theme("dark")
        await asyncio.sleep(0.5)
        await p.shot("picker-dark")
        await p.theme("light")

        await p.click(toggle("Show all"))
        await asyncio.sleep(0.2)
        all_cheap = await p.eval(ROWS)
        dims = await p.eval("document.querySelectorAll('.popup-models .model.non-pareto').length")
        print("show all:", len(all_cheap), "dimmed:", dims, all_cheap[:12])
        assert len(all_cheap) > len(short) and dims == len(all_cheap) - len(short)
        await p.shot("picker-show-all-light")
        await p.theme("dark")
        await asyncio.sleep(0.5)
        await p.shot("picker-show-all-dark")
        await p.theme("light")

        # Thinking and Direct, as in cosine
        await p.click(toggle("Thinking"))
        await asyncio.sleep(0.2)
        only = await p.eval(ROWS)
        await p.click(toggle("Direct"))
        await asyncio.sleep(0.2)
        direct = await p.eval(ROWS)
        print("thinking:", len(only), "direct:", len(direct))
        assert only and direct and len(only) + len(direct) == len(all_cheap)
        assert all(r.endswith(" Thinking") for r in only) and not any(r.endswith(" Thinking") for r in direct)
        await p.goto(BASE + "/")
        await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
        await open_menu(p)
        await p.click(toggle("Show all"))
        await asyncio.sleep(0.2)

        await p.click(toggle("Expensive"))
        await asyncio.sleep(0.2)
        all_exp = await p.eval(ROWS)
        extra = sorted(set(all_exp) - set(all_cheap))
        print("expensive on:", len(all_exp), "added e.g.", extra[:3])
        assert len(all_exp) > len(all_cheap) and not any("$" in r for r in all_exp)
        await p.click(INFO)
        await asyncio.sleep(0.2)
        info = await p.eval("document.querySelector('.popup-filters .info').innerText")
        print("info:", info.replace("\n", " | "))
        assert "Hack Club" in info and len(info) < 100
        await p.theme("dark")
        await asyncio.sleep(0.5)
        await p.shot("picker-info-dark")
        await p.theme("light")

        # Pick a model (a real click, after the 333 ms guard) and check it persists
        row = f"[...document.querySelectorAll('.popup-models .model')].find(r => r.innerText.includes({PICK!r}))"
        await p.eval(f"{row}.scrollIntoView({{block: 'center'}})")
        name = await p.eval(f"{row}.innerText.replace(/\\s+/g, ' ').trim()")
        print("picking:", name)
        await p.mouse_click(row)
        await asyncio.sleep(0.8)
        assert not await p.eval("!!document.querySelector('.popup-models')"), "menu should close after picking"
        await p.goto(BASE + "/")
        await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
        chosen = await p.eval("document.querySelector('.picker .chooser span').textContent")
        print("after reload:", chosen)
        assert chosen == name
        await open_menu(p)
        print("expensive persisted:", await p.eval(toggle("Expensive") + ".checked"))
        await p.send("Input.dispatchMouseEvent", type="mousePressed", x=300, y=300, button="left", clickCount=1)
        await p.send("Input.dispatchMouseEvent", type="mouseReleased", x=300, y=300, button="left", clickCount=1)
        await asyncio.sleep(0.8)
        assert not await p.eval("!!document.querySelector('.popup-models')"), "menu should close on outside click"

        reply = await ask(p, "What is 17 * 23? Answer briefly.")
        print("reply:", reply[:300].replace("\n", " | "))
        await p.shot("chat-picked-model")
        print("console:", [c for c in p.console if "monoidentity" not in c and "vite" not in c][:5])


asyncio.run(main())
