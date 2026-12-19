"""Screenshots for the Home/Code toggle and the code page's start (saved apps + code box), dark.
Usage: uv run --with websockets python tests/shots_rooms.py BASE_URL"""

import asyncio
import base64
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import SHOTS, Browser  # noqa: E402

BASE = sys.argv[1]

APPS = [
    ("Pomodoro", "#1f2937", "#f97316", "25:00"),
    ("Habit grid", "#0f172a", "#22c55e", "▦▦▦▦"),
    ("Pixel paint", "#fdf4ff", "#a21caf", "🎨"),
    ("Weather", "#e0f2fe", "#0369a1", "18°"),
    ("Snake", "#052e16", "#4ade80", "■■■■■"),
]


def app_html(title, bg, fg, big):
    return f"""<!doctype html><html><head><title>{title}</title></head>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:{bg};color:{fg};font:700 160px system-ui">
<div>{big}<div style="font-size:48px;text-align:center">{title}</div></div></body></html>"""


async def clip(p, name, x, y, w, h, scale=2):
    r = await p.send("Page.captureScreenshot", format="png", clip=dict(x=x, y=y, width=w, height=h, scale=scale))
    with open(os.path.join(SHOTS, name + ".png"), "wb") as f:
        f.write(base64.b64decode(r["data"]))


async def main():
    async with Browser(name="shots-rooms") as b:
        p = await b.page()
        await p.theme("dark")
        await p.send("Emulation.setFocusEmulationEnabled", enabled=True)
        # Save a few apps through the HTML editor
        for app in APPS:
            await p.goto(BASE + "/code")
            await p.wait("document.querySelector('.segments button[title=HTML]')")
            await p.click("document.querySelector('.segments button[title=HTML]')")
            await p.wait("document.querySelector('textarea.html')")
            await p.eval(f"(t => {{ t.value = {json.dumps(app_html(*app))}; t.dispatchEvent(new Event('input', {{bubbles: true}})) }})(document.querySelector('textarea.html'))")
            await p.wait("location.hash.length > 1", 5)

        await p.goto(BASE + "/code")
        await p.wait("document.querySelectorAll('.gallery .tile').length == 5")
        await asyncio.sleep(1.5)
        print("focused:", await p.eval("document.activeElement.className"))
        await p.shot("rooms-code-start-dark")
        await clip(p, "rooms-nav-code-dark", 0, 800 - 72, 400, 72, 3)
        await p.send("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
        await asyncio.sleep(0.8)
        await p.shot("rooms-code-start-mobile-dark")
        # An open app, then sharing it: the controls wrap below the prompt
        await p.click("document.querySelector('.gallery .tile a')")
        await p.wait("!document.querySelector('.gallery')")
        await asyncio.sleep(1)
        await p.shot("rooms-app-mobile-dark")
        await p.click("[...document.querySelectorAll('.bottom-bar button')].find(b => b.textContent.includes('Share'))")
        await p.wait("document.querySelector('.bottom-bar .live')", 30)
        await asyncio.sleep(0.5)
        await p.shot("rooms-sharing-mobile-dark")
        await p.send("Emulation.setDeviceMetricsOverride", width=1280, height=800, deviceScaleFactor=1, mobile=False)

        await p.goto(BASE + "/")
        await asyncio.sleep(1)
        await p.shot("rooms-home-dark")
        await clip(p, "rooms-nav-home-dark", 0, 800 - 72, 200, 72, 3)


asyncio.run(main())
