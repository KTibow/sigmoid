"""Paste-a-link ingest against the real web. Usage: uv run --with websockets python tests/test_ingest.py BASE_URL"""

import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser  # noqa: E402

BASE = sys.argv[1]

PASTE = """(() => {
  const dt = new DataTransfer();
  dt.setData('text/plain', %s);
  document.activeElement?.blur?.();
  window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
})()"""


async def paste(p, url):
    await p.eval(PASTE % json.dumps(url))
    await asyncio.sleep(0.5)
    await p.wait("!document.body.innerText.includes('[loading]') && !document.querySelector('.attachment .loading')", 60)
    await asyncio.sleep(0.5)
    snack = await p.eval("document.querySelector('.m3-container.snackbar, [class*=snackbar]')?.innerText || ''")
    cards = await p.eval("[...document.querySelectorAll('.attachment')].map(a => a.innerText.replace(/\\s+/g, ' ').slice(0, 120))")
    return snack, cards


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(BASE + "/")
        for url in [
            "https://example.com/",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://www.reddit.com/r/sveltejs/",
        ]:
            snack, cards = await paste(p, url)
            print(url, "->", cards[-1:] if cards else None, "| snackbar:", snack[:160])
        await p.shot("home-ingest")
        print("console:", [c for c in p.console if "Couldn't" not in c][:5])


asyncio.run(main())
