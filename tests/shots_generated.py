"""One real generation, screenshotted in light and dark, to check the prompt's styling nudge.
Usage: uv run --with websockets python tests/shots_generated.py BASE_URL PREFIX "app description" """

import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser  # noqa: E402
from test_code import generate  # noqa: E402


async def main():
    base, prefix, text = sys.argv[1:4]
    async with Browser() as b:
        p = await b.page()
        await p.goto(base + "/code")
        await p.theme("light")
        await generate(p, text, timeout=300)
        await p.send("Input.dispatchMouseEvent", type="mouseMoved", x=640, y=300)
        await asyncio.sleep(1)
        await p.shot(prefix + "-light")
        await p.theme("dark")
        await asyncio.sleep(1)
        await p.shot(prefix + "-dark")


asyncio.run(main())
