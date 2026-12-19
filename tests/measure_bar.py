"""Measure vertical alignment of the code page bottom bar and the home composer.
Usage: uv run --with websockets python tests/measure_bar.py BASE_URL"""

import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser  # noqa: E402

BASE = sys.argv[1]
M = """(() => {
  const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), Math.round((b.top + b.bottom) / 2)]; };
  const t = document.querySelector(SEL);
  const cs = getComputedStyle(t);
  const out = {textarea: r(t), pad: [cs.paddingTop, cs.paddingBottom], lh: cs.lineHeight, box: cs.boxSizing,
    textCenter: Math.round(t.getBoundingClientRect().top + parseFloat(cs.paddingTop) + parseFloat(cs.lineHeight) / 2)};
  for (const b of document.querySelectorAll(OTHERS)) out[b.className.split(' ')[0] || b.tagName] = r(b);
  return JSON.stringify(out);
})()"""


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(BASE + "/code")
        await p.wait("document.querySelector('.bottom-bar textarea')")
        await asyncio.sleep(1)
        print("code:", await p.eval(M.replace("SEL", "'.bottom-bar textarea'").replace("OTHERS", "'.bottom-bar > button, .bottom-bar .chooser, .bottom-bar .segments'")))
        await p.goto(BASE + "/")
        await p.wait("document.querySelector('textarea')")
        await asyncio.sleep(1)
        print("home:", await p.eval(M.replace("SEL", "'textarea'").replace("OTHERS", "'.picker .chooser'")))


asyncio.run(main())
