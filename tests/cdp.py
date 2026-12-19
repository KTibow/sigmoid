"""Tiny headless-chromium driver over CDP. Use with: uv run --with websockets python tests/x.py"""

import asyncio
import base64
import itertools
import json
import os
import shutil
import subprocess
import tempfile
import urllib.request

import websockets

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "screenshots")


class Browser:
    def __init__(self, port=9533, name="a", flags=()):
        # CDP_PORT_OFFSET lets two test runs share a machine
        self.port = port + int(os.environ.get("CDP_PORT_OFFSET", 0))
        self.flags = list(flags)
        self.profile = os.path.join(ROOT, ".scratch", f"profile-{name}")

    async def __aenter__(self):
        shutil.rmtree(self.profile, ignore_errors=True)
        self.proc = subprocess.Popen(
            [
                "/usr/bin/chromium",
                "--headless=new",
                f"--remote-debugging-port={self.port}",
                f"--user-data-dir={self.profile}",
                "--no-first-run",
                "--disable-gpu",
                "--window-size=1280,800",
                *self.flags,
                "about:blank",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        for _ in range(50):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json/version")
                break
            except Exception:
                await asyncio.sleep(0.2)
        return self

    async def __aexit__(self, *a):
        self.proc.terminate()
        self.proc.wait()

    def targets(self):
        return json.load(urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json"))

    async def page(self, index=0):
        pages = [t for t in self.targets() if t["type"] == "page"]
        p = Page(pages[index]["webSocketDebuggerUrl"])
        await p.connect()
        return p


class Page:
    def __init__(self, ws_url):
        self.ws_url = ws_url
        self.ids = itertools.count(1)
        self.pending = {}
        self.console = []
        self.dialogs = []
        self.contexts = []
        self.context = None  # evaluate in this execution context (a frame) instead of the top page

    async def connect(self):
        self.ws = await websockets.connect(self.ws_url, max_size=50_000_000)
        self.reader = asyncio.create_task(self._read())
        await self.send("Runtime.enable")
        await self.send("Page.enable")
        self.top_frame = (await self.send("Page.getFrameTree"))["frameTree"]["frame"]["id"]
        await self.send("Emulation.setDeviceMetricsOverride", width=1280, height=800, deviceScaleFactor=1, mobile=False)

    async def _read(self):
        async for raw in self.ws:
            msg = json.loads(raw)
            if "id" in msg and msg["id"] in self.pending:
                self.pending.pop(msg["id"]).set_result(msg)
            elif msg.get("method") == "Runtime.consoleAPICalled":
                args = msg["params"]["args"]
                self.console.append(" ".join(str(a.get("value", a.get("description", ""))) for a in args))
            elif msg.get("method") == "Runtime.executionContextCreated":
                self.contexts.append(msg["params"]["context"])
            elif msg.get("method") == "Runtime.exceptionThrown":
                self.console.append("EXCEPTION " + json.dumps(msg["params"]["exceptionDetails"])[:500])

    async def send(self, method, **params):
        i = next(self.ids)
        fut = asyncio.get_running_loop().create_future()
        self.pending[i] = fut
        await self.ws.send(json.dumps({"id": i, "method": method, "params": params}))
        msg = await asyncio.wait_for(fut, 60)
        if "error" in msg:
            raise RuntimeError(f"{method}: {msg['error']}")
        return msg["result"]

    async def eval(self, expr):
        ctx = {"contextId": self.context} if self.context else {}
        r = await self.send("Runtime.evaluate", expression=expr, awaitPromise=True, returnByValue=True, **ctx)
        if "exceptionDetails" in r:
            raise RuntimeError(f"eval {expr[:80]}: {r['exceptionDetails'].get('exception', {}).get('description')}")
        return r["result"].get("value")

    async def enter_frame(self, origin, timeout=30):
        """Evaluate from now on inside the newest frame from origin (its main world)"""
        for _ in range(int(timeout * 10)):
            ctx = [c for c in self.contexts if c["origin"] == origin and c.get("auxData", {}).get("isDefault") and c.get("auxData", {}).get("frameId") != self.top_frame]
            if ctx:
                # the frame's first context may be its initial about:blank, so wait for the real page
                self.context = ctx[-1]["id"]
                try:
                    if await self.eval(f"location.href.startsWith({json.dumps(origin)}) && document.readyState == 'complete'"):
                        return
                except RuntimeError:
                    pass
            await asyncio.sleep(0.1)
        raise TimeoutError(f"no frame from {origin}")

    async def goto(self, url):
        await self.send("Page.navigate", url=url)
        await asyncio.sleep(0.3)
        await self.wait("document.readyState == 'complete'")
        await asyncio.sleep(0.5)

    async def wait(self, expr, timeout=30):
        for _ in range(int(timeout * 10)):
            try:
                if await self.eval(f"!!({expr})"):
                    return
            except RuntimeError:
                pass
            await asyncio.sleep(0.1)
        raise TimeoutError(f"waiting for: {expr}")

    async def theme(self, scheme):
        await self.send("Emulation.setEmulatedMedia", features=[{"name": "prefers-color-scheme", "value": scheme}])

    async def type(self, text):
        await self.send("Input.insertText", text=text)

    async def key(self, key="Enter", code="Enter", keycode=13):
        for t in ("keyDown", "keyUp"):
            extra = {"text": "\r"} if t == "keyDown" and key == "Enter" else {}
            await self.send("Input.dispatchKeyEvent", type=t, key=key, code=code, windowsVirtualKeyCode=keycode, **extra)

    async def click(self, selector_js):
        """selector_js: JS expression yielding an element"""
        await self.eval(f"({selector_js}).click()")

    async def mouse_click(self, selector_js):
        """A real (trusted) click in the middle of the element"""
        x, y = await self.eval(f"(() => {{ const r = ({selector_js}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }})()")
        for t in ("mousePressed", "mouseReleased"):
            await self.send("Input.dispatchMouseEvent", type=t, x=x, y=y, button="left", clickCount=1)

    async def shot(self, name):
        os.makedirs(SHOTS, exist_ok=True)
        r = await self.send("Page.captureScreenshot", format="png")
        path = os.path.join(SHOTS, name + ".png")
        with open(path, "wb") as f:
            f.write(base64.b64decode(r["data"]))
        return path


def by_text(tag, text):
    return f"[...document.querySelectorAll({json.dumps(tag)})].find(e => e.textContent.trim().includes({json.dumps(text)}))"
