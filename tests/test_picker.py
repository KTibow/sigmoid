"""Model picker: short list, show all, expensive toggle, (i), persistence, and a chat on the chosen model.
Usage: uv run --with websockets python tests/test_picker.py BASE_URL [model-name-substring]"""

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser, by_text  # noqa: E402
from test_chat import ask  # noqa: E402

BASE = sys.argv[1]
PICK = sys.argv[2] if len(sys.argv) > 2 else "GLM"

ROWS = "[...document.querySelectorAll('.picker .row')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())"


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(BASE + "/")
        await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
        await p.click("document.querySelector('.picker .chooser')")
        await p.wait("document.querySelector('.picker .row')")
        short = await p.eval(ROWS)
        print("short list:", len(short), short[:4])
        await p.shot("picker-light")
        await p.theme("dark")
        await p.shot("picker-dark")
        await p.theme("light")

        await p.click("document.querySelector('.picker .show-all')")
        all_cheap = await p.eval(ROWS)
        print("show all:", len(all_cheap))
        assert len(all_cheap) > len(short)

        await p.click("document.querySelector('.picker .expensive input')")
        await asyncio.sleep(0.2)
        all_exp = await p.eval(ROWS)
        extra = sorted(set(all_exp) - set(all_cheap))
        print("expensive on:", len(all_exp), "added e.g.", extra[:3])
        assert len(all_exp) > len(all_cheap) and all("$$$$" in r for r in extra)
        await p.click("document.querySelector('.picker .info-button')")
        info = await p.eval("document.querySelector('.picker .info').innerText")
        print("info:", info.replace("\n", " | "))
        assert "Hack Club" in info and "Discord" in info
        await p.shot("picker-all-expensive-info")

        # Pick a model and check it persists
        name = await p.eval(f"[...document.querySelectorAll('.picker .row')].find(r => r.innerText.includes({PICK!r}))?.querySelector('.name').childNodes[0].textContent.trim()")
        print("picking:", name)
        await p.click(f"[...document.querySelectorAll('.picker .row')].find(r => r.innerText.includes({PICK!r}))")
        await p.goto(BASE + "/")
        await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
        chosen = await p.eval("document.querySelector('.picker .chooser span').textContent")
        print("after reload:", chosen)
        assert chosen == name
        await p.click("document.querySelector('.picker .chooser')")
        print("expensive persisted:", await p.eval("document.querySelector('.picker .expensive input').checked"))
        await p.eval("document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}))")
        await asyncio.sleep(0.2)
        assert not await p.eval("!!document.querySelector('.picker .panel')"), "panel should close on outside click"

        reply = await ask(p, "What is 17 * 23? Answer briefly.")
        print("reply:", reply[:300].replace("\n", " | "))
        await p.shot("chat-picked-model")
        print("console:", [c for c in p.console if "monoidentity" not in c and "vite" not in c][:5])


asyncio.run(main())
