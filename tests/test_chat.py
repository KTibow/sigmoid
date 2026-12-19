"""Home chat end to end. Usage: uv run --with websockets python tests/test_chat.py BASE_URL [mockdir]"""

import asyncio
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser, by_text  # noqa: E402

BASE = sys.argv[1]
MOCK = sys.argv[2] if len(sys.argv) > 2 and __name__ == "__main__" else None


def requests():
    with open(os.path.join(MOCK, "requests.jsonl")) as f:
        return [json.loads(line) for line in f]


async def ask(p, text):
    n = await p.eval("document.querySelectorAll('.assistant-container').length")
    await p.eval("document.querySelector('textarea').focus()")
    await p.type(text)
    await p.key()
    await p.wait(f"document.querySelectorAll('.assistant-container').length > {n}")
    try:
        await p.wait(f"(() => {{ const a = [...document.querySelectorAll('.assistant-container')].at(-1); return !!a && !!(a.querySelector('.copy-button') || a.querySelector('.error')) }})()", 120)
    except TimeoutError:
        print("TIMEOUT; chat:", await p.eval("document.querySelector('.chat')?.innerText"), p.console[-5:])
        await p.shot("timeout")
        raise
    return await p.eval("[...document.querySelectorAll('.assistant-container')].at(-1).innerText")


async def main():
    async with Browser() as b:
        p = await b.page()
        await p.goto(BASE + "/")
        await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
        print("model:", await p.eval("document.querySelector('.picker .chooser span').textContent"))
        print("hint:", await p.eval("document.querySelector('.hint')?.textContent"))
        await p.shot("home-empty-light")
        await p.theme("dark")
        await p.shot("home-empty-dark")
        await p.theme("light")

        reply = await ask(p, "Say hi in five words.")
        print("reply 1:", reply[:300].replace("\n", " | "))
        await p.shot("home-chat-light")
        await p.theme("dark")
        await p.shot("home-chat-dark")
        await p.theme("light")

        if MOCK:
            r = requests()[-1]
            assert r["path"].startswith("/hackclub"), r["path"]
            body = r["body"]
            print("hackclub body keys:", sorted(body), "provider:", body.get("provider"), "effort:", body.get("reasoning_effort"), "max_tokens:", body.get("max_tokens"))
            assert body["max_tokens"] and body["stream"]
            # Endpoints fastest first and the effort, as cosine sends them
            assert body["provider"]["order"] and body["provider"]["allow_fallbacks"] is False
            assert body["reasoning_effort"] == "medium"
            # Fallback: Hack Club fails, Claude goes to Anthropic
            open(os.path.join(MOCK, "fail-hackclub"), "w").close()
            await p.click(by_text("button", "Search"))
            reply = await ask(p, "Second question")
            os.remove(os.path.join(MOCK, "fail-hackclub"))
            print("reply 2 (fallback):", reply[:200].replace("\n", " | "))
            r = requests()[-1]
            assert r["path"].startswith("/anthropic"), r["path"]
            body = r["body"]
            print("anthropic headers:", {k: v for k, v in r["headers"].items() if k.lower().startswith(("anthropic", "x-api"))})
            print("anthropic body:", json.dumps({k: v for k, v in body.items() if k != "messages"}))
            print("anthropic messages:", json.dumps(body["messages"])[:400])
            assert body["thinking"]["type"] == "adaptive" and body["output_config"]["effort"] == "medium"
            assert body["tools"][0]["name"] == "web_search"
            assert "Anthropic" in reply

        # History: reload and reopen
        await p.goto(BASE + "/")
        await p.eval("document.querySelector('.chats').dispatchEvent(new MouseEvent('mouseover'))")
        titles = await p.eval("[...document.querySelectorAll('.chats .menu button')].map(b => b.textContent.trim())")
        print("history:", titles)
        await p.click("[...document.querySelectorAll('.chats .menu button')][1]")
        await p.wait("document.querySelectorAll('.assistant-container').length >= 1")
        print("reopened messages:", await p.eval("document.querySelectorAll('.chat > *').length"))
        print("console:", [c for c in p.console if "EXCEPTION" in c or "rror" in c][:5])


if __name__ == "__main__":
    asyncio.run(main())
