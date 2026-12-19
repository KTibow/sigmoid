"""Code page: generate + progress, follow-up, sim:// link, HTML edit, save, gallery, reopen, delete, stop.
Usage: uv run --with websockets python tests/test_code.py BASE_URL [mockdir]"""

import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser, by_text  # noqa: E402

BASE = sys.argv[1]
MOCK = sys.argv[2] if len(sys.argv) > 2 and __name__ == "__main__" else None
PROMPT = sys.argv[3] if len(sys.argv) > 3 and __name__ == "__main__" else "a counter"

FRAME = "document.querySelector('main iframe')?.contentDocument"
IDLE = "document.querySelector('.bottom-bar .send')?.title == 'Send'"


def last_request():
    with open(os.path.join(MOCK, "requests.jsonl")) as f:
        return json.loads(f.readlines()[-1])


async def generate(p, text, timeout=240, shot=None):
    await p.eval("document.querySelector('.bottom-bar textarea').focus()")
    await p.type(text)
    await p.key()
    await p.wait("document.querySelector('.progress')", 10)
    seen = set()
    shot_taken = False
    for _ in range(timeout * 4):
        t = await p.eval("document.querySelector('.progress')?.innerText")
        if t is None and await p.eval(IDLE):
            break
        if t:
            seen.add(t.split("·")[0].strip())
        if shot and not shot_taken and t and "Writing" in t and await p.eval(f"!!{FRAME}?.body?.innerHTML"):
            await p.shot(shot)
            shot_taken = True
        await asyncio.sleep(0.25)
    else:
        raise TimeoutError("generation didn't finish")
    await asyncio.sleep(0.5)
    return seen


async def hover_nav(p):
    box = await p.eval("(() => { const r = document.querySelector('.nav button[title=\"Apps\"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()")
    await p.send("Input.dispatchMouseEvent", type="mouseMoved", x=box[0], y=box[1])
    await p.wait("document.querySelector('.nav-root .panel .row')", 5)
    await asyncio.sleep(0.8)


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(BASE + "/code")
        await p.wait("document.querySelector('.placeholder')")
        await p.shot("code-empty-light")

        stages = await generate(p, PROMPT, shot="code-progress")
        print("progress stages seen:", stages)
        title = await p.eval(f"{FRAME}.title")
        app_id = await p.eval("location.hash.slice(1)")
        print("generated:", title, "| id:", app_id)
        assert app_id
        await p.shot("code-app-light")
        await p.theme("dark")
        await p.shot("code-app-dark")
        await p.theme("light")

        if MOCK:
            body = last_request()["body"]
            print("max_tokens:", body.get("max_tokens"), "| last message:", body["messages"][-1])
            assert body["max_tokens"] == 32000 and "OUTPUT RULES" in body["messages"][0]["content"]
            # The app's own script runs
            await p.eval(f"{FRAME}.getElementById('b').click()")
            assert await p.eval(f"{FRAME}.getElementById('n').textContent") == "1"

            await generate(p, "make it v2")
            msgs = last_request()["body"]["messages"]
            print("follow-up turns:", [(m["role"], str(m["content"])[:40]) for m in msgs[1:]])
            assert msgs[1]["content"] == "[Prompt omitted]" and msgs[-1]["content"] == "Follow up: make it v2"
            assert await p.eval(f"{FRAME}.title") == "Mock counter v2"

            # sim:// link in the app
            await p.eval(f"{FRAME}.querySelector('a[href^=\"sim:\"]').click()")
            await p.wait("document.querySelector('.progress')", 10)
            await p.wait(IDLE, 60)
            await asyncio.sleep(0.5)
            print("after sim link:", last_request()["body"]["messages"][-1]["content"], "->", await p.eval(f"{FRAME}.title"))
            assert await p.eval(f"{FRAME}.title") == "Mock about page"

            # Stop halfway: the last good version comes back
            await p.eval("document.querySelector('.bottom-bar textarea').focus()")
            await p.type("break it")
            await p.key()
            await p.wait("document.querySelector('.progress')?.innerText.includes('Writing')", 20)
            await p.click("document.querySelector('.bottom-bar .send')")
            await p.wait(IDLE, 10)
            await asyncio.sleep(1.2)
            print("after stop:", await p.eval(f"{FRAME}.title"))
            assert await p.eval(f"{FRAME}.title") == "Mock about page"

            # Edit the HTML by hand
            await p.click("document.querySelector('.segments button[title=HTML]')")
            await p.wait("document.querySelector('textarea.html')")
            await p.eval("""(() => { const t = document.querySelector('textarea.html');
              t.value = t.value.replace('>Counter</h1>', '>Edited by hand</h1>');
              t.dispatchEvent(new Event('input', { bubbles: true })) })()""")
            await p.shot("code-html-light")
            await asyncio.sleep(0.8)
            await p.click("document.querySelector('.segments button[title=App]')")
            await p.wait(f"{FRAME}?.getElementById('t')")
            print("after edit:", await p.eval(f"{FRAME}.getElementById('t').textContent"))

            # Reopen from storage
            await p.goto(BASE + "/code#" + app_id)
            await p.wait(f"{FRAME}?.getElementById('t')")
            reopened = await p.eval(f"{FRAME}.getElementById('t').textContent")
            print("reopened:", reopened)
            assert reopened == "Edited by hand"

        # Gallery from the home page
        await p.goto(BASE + "/")
        await hover_nav(p)
        tiles = await p.eval("[...document.querySelectorAll('.gallery .tile .title')].map(t => t.textContent)")
        print("gallery:", tiles)
        assert tiles
        await p.shot("menu-gallery-light")
        await p.theme("dark")
        await p.shot("menu-gallery-dark")
        await p.theme("light")
        await p.click("document.querySelector('.gallery .tile a')")
        await asyncio.sleep(0.5)
        await p.wait(f"{FRAME}?.body")
        print("opened from gallery:", await p.eval("location.pathname + location.hash"), await p.eval(f"{FRAME}.title"))

        # Gallery on the code page, delete + undo
        await hover_nav(p)
        n = await p.eval("document.querySelectorAll('.gallery .tile').length")
        await p.eval("document.querySelector('.gallery .tile .delete').click()")
        await asyncio.sleep(0.3)
        n2 = await p.eval("document.querySelectorAll('.gallery .tile').length")
        await p.click(by_text("button", "Undo"))
        await asyncio.sleep(0.3)
        n3 = await p.eval("document.querySelectorAll('.gallery .tile').length")
        print("delete/undo tiles:", n, n2, n3)
        assert n2 == n - 1 and n3 == n

        # New app
        await p.click(by_text(".panel .row button", "New"))
        await asyncio.sleep(0.5)
        await p.wait("document.querySelector('.placeholder')")
        print("new app:", await p.eval("location.pathname + location.hash"))
        print("console:", [c for c in p.console if "monoidentity" not in c and "vite" not in c][:5])


if __name__ == "__main__":
    asyncio.run(main())
