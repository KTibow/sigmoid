"""Strict build: GLM-only picker, server-side 403 for other models, about:blank button.
Usage: uv run --with websockets python tests/test_strict.py STRICT_BASE FULL_BASE mockdir"""

import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser, Page  # noqa: E402
from test_chat import ask  # noqa: E402

STRICT, FULL, MOCK = sys.argv[1:4]

PROXY = """(async () => {
  const { default: proxy } = await import('/lib/ai/proxy.remote.ts');
  try {
    const r = await proxy({ url: %s, body: %s });
    await r.text();
    return r.status;
  } catch (e) { return 'error: ' + e.message }
})()"""
HC = "https://ai.hackclub.com/proxy/v1/chat/completions"
AN = "https://api.anthropic.com/v1/messages"


def body(model):
    return json.dumps({"model": model, "messages": [{"role": "user", "content": "x"}], "stream": True, "max_tokens": 5})


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(STRICT + "/")
        await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
        print("default model:", await p.eval("document.querySelector('.picker .chooser span').textContent"))
        await p.click("document.querySelector('.picker .chooser')")
        await p.wait("document.querySelector('.picker .row')")
        await p.eval("document.querySelector('.picker .show-all')?.click()")
        rows = await p.eval("[...document.querySelectorAll('.picker .row')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())")
        print("models:", len(rows), rows[:5])
        assert rows and all("GLM" in r for r in rows)
        assert not await p.eval("!!document.querySelector('.picker .expensive')")
        print("footer:", await p.eval("document.querySelector('.picker .footer').innerText"))
        await p.click("document.querySelector('.picker .info-button')")
        await p.shot("strict-picker")
        await p.click("document.querySelector('.picker .chooser')")

        reply = await ask(p, "hello from strict")
        with open(os.path.join(MOCK, "requests.jsonl")) as f:
            last = json.loads(f.readlines()[-1])
        print("strict chat:", last["path"], last["body"]["model"], "|", reply[:60].replace("\n", " "))
        assert last["body"]["model"].startswith("z-ai/glm-")

        print("strict origin, Claude on Hack Club:", await p.eval(PROXY % (json.dumps(HC), body("anthropic/claude-sonnet-5.5"))))
        print("strict origin, Anthropic:", await p.eval(PROXY % (json.dumps(AN), body("claude-sonnet-5-5"))))
        print("strict origin, GLM:", await p.eval(PROXY % (json.dumps(HC), body("z-ai/glm-5.4"))))
        await p.goto(FULL + "/")
        print("full origin, Claude on Hack Club:", await p.eval(PROXY % (json.dumps(HC), body("anthropic/claude-sonnet-5.5"))))
        assert not await p.eval("!!document.querySelector('.nav button[title*=\"about:blank\"]')")

        # about:blank button
        await p.goto(STRICT + "/")
        await p.wait("document.querySelector('.hint button')")
        await p.shot("strict-home")
        await p.mouse_click("document.querySelector('.hint button')")
        await asyncio.sleep(3)
        pages = [t for t in b.targets() if t["type"] == "page"]
        print("tabs:", [t["url"] for t in pages])
        blank = next(t for t in pages if t["url"] == "about:blank")
        q = Page(blank["webSocketDebuggerUrl"])
        await q.connect()
        src = await q.eval("document.querySelector('iframe')?.src")
        print("about:blank frame:", src)
        assert src.startswith(STRICT)
        await asyncio.sleep(2)
        inner = await q.eval("document.querySelector('iframe').contentDocument.querySelector('.hint')?.innerText")
        print("inside the frame:", inner.replace("\n", " | "), "(no about:blank button: %s)" % ("about:blank" not in inner))
        await q.shot("strict-cloaked")


asyncio.run(main())
