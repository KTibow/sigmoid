"""Code page: generate + progress, follow-up, gosim link, HTML edit, save, reopen, stop, and the
start screen (saved apps with delete/undo, code box), plus the Home/Code toggle.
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


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(BASE + "/code")
        await p.wait("document.querySelector('.start')")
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

            # gosim link in the app
            await p.eval(f"{FRAME}.querySelector('a[href^=\"javascript:gosim\"]').click()")
            await p.wait("document.querySelector('.progress')", 10)
            await p.wait(IDLE, 60)
            await asyncio.sleep(0.5)
            print("after gosim link:", last_request()["body"]["messages"][-1]["content"], "->", await p.eval(f"{FRAME}.title"))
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

        # A fresh /code lists saved apps and focuses the code box
        await p.goto(BASE + "/")
        await p.click("document.querySelector('nav a[title=Code]')")
        await p.wait("document.querySelector('.start .gallery .tile')", 10)
        assert await p.eval("location.pathname + location.hash") == "/code"
        assert await p.eval("document.activeElement.classList.contains('code')")
        tiles = await p.eval("[...document.querySelectorAll('.gallery .tile .title')].map(t => t.textContent)")
        print("gallery:", tiles)
        assert tiles
        await p.shot("code-start-light")
        await p.theme("dark")
        await p.shot("code-start-dark")
        await p.theme("light")

        # Letters typed in the code box go to the prompt instead
        await p.key("3", "Digit3", 51)
        await p.send("Input.dispatchKeyEvent", type="char", text="3")
        await p.key("d", "KeyD", 68)
        await p.send("Input.dispatchKeyEvent", type="char", text="d")
        await asyncio.sleep(0.2)
        print("code box / prompt after typing '3d':", await p.eval("document.querySelector('.code').value"), "/", await p.eval("document.querySelector('.bottom-bar textarea').value"))
        assert await p.eval("document.activeElement == document.querySelector('.bottom-bar textarea')")
        assert await p.eval("document.querySelector('.bottom-bar textarea').value") == "3d"
        assert await p.eval("document.querySelector('.code').value") == ""

        # Delete + undo
        n = await p.eval("document.querySelectorAll('.gallery .tile').length")
        await p.eval("document.querySelector('.gallery .tile .delete').click()")
        await asyncio.sleep(0.3)
        n2 = await p.eval("document.querySelectorAll('.gallery .tile').length")
        await p.click(by_text("button", "Undo"))
        await asyncio.sleep(0.3)
        n3 = await p.eval("document.querySelectorAll('.gallery .tile').length")
        print("delete/undo tiles:", n, n2, n3)
        assert n2 == n - 1 and n3 == n

        # Open one
        await p.click("document.querySelector('.gallery .tile a')")
        await p.wait(f"{FRAME}?.body", 10)
        print("opened from gallery:", await p.eval("location.pathname + location.hash"), await p.eval(f"{FRAME}.title"))
        assert await p.eval("location.hash.length > 1")

        # Back goes to the start screen, forward reopens the app
        await p.eval("history.back()")
        await p.wait("document.querySelector('.start') && location.hash == ''", 10)
        await p.eval("history.forward()")
        await p.wait(f"{FRAME}?.title && location.hash.length > 1", 10)
        print("back/forward: start screen, then", await p.eval(f"{FRAME}.title"))

        # The App button never drops an open app for the start screen, even with its HTML cleared
        await p.click("document.querySelector('.bottom-bar [title=\"HTML\"]')")
        await p.eval("(t => { t.value = ''; t.dispatchEvent(new Event('input', {bubbles: true})) })(document.querySelector('textarea.html'))")
        await p.click("document.querySelector('.bottom-bar [title=\"App\"]')")
        await asyncio.sleep(0.3)
        assert not await p.eval("document.querySelector('.start')")

        # The Code toggle starts a new app
        await p.click("document.querySelector('nav a[title=Code]')")
        await asyncio.sleep(0.5)
        await p.wait("document.querySelector('.start')")
        print("new app:", await p.eval("location.pathname + location.hash"))
        assert await p.eval("location.hash") == ""
        print("console:", [c for c in p.console if "monoidentity" not in c and "vite" not in c][:5])


if __name__ == "__main__":
    asyncio.run(main())
