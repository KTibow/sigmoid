"""End to end: generate real apps through /code with a real model, then use them like a person would
and check that real content shows up (not a blank page, no uncaught errors in the app).

  uv run --with websockets python tests/test_apps_e2e.py BASE [MODEL]
  uv run --with websockets python tests/test_apps_e2e.py BASE --html unblocker=app.html [news=other.html]

The first form spends real generations (one per case) with MODEL, or the picker's default.
The second skips generation and drives app HTML you already have, through the HTML tab: it generates
one throwaway app first, so point it at a dev server running tests/mock_upstream.py.
Generated apps are kept in .scratch/e2e-apps/<case>.html for that.
Screenshots go to screenshots/e2e-<case>-<step>.png. Exits 1 if any check fails."""

import asyncio
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
from cdp import Browser, by_text  # noqa: E402

APP = "document.querySelector('main iframe')?.contentDocument"
IDLE = "document.querySelector('.bottom-bar .send')?.title == 'Send'"

# Text of the app, then of each site it opened with sigmoid.web (those frames are same-origin, under /web/)
TEXTS = f"""(() => {{
  const out = [], walk = d => {{
    if (!d?.body) return;
    out.push(d.body.innerText);
    for (const f of d.querySelectorAll('iframe')) try {{ walk(f.contentDocument) }} catch {{}}
  }};
  walk({APP});
  return out;
}})()"""

# The box you type a URL or query into
INPUT = f"[...{APP}.querySelectorAll('input:not([type]), input[type=text], input[type=url], input[type=search], textarea')].find(e => e.offsetParent)"

# Things in the app (not in a site it opened) that look like a search result you could click; the
# innermost ones, since a click on a list item doesn't reach the button inside it
RESULTS = f"""[...{APP}.querySelectorAll('a[href], button, li, [role=button], [onclick], [data-url]')]
  .filter(e => e.offsetParent && e.innerText.trim().length >= 15 && !e.querySelector('iframe'))
  .filter((e, _, all) => !all.some(o => o != e && e.contains(o)))"""

# What search engines show the tunnel instead of results
BOT_WALL = re.compile(r"bots use|captcha|unusual traffic|are you a robot|not a robot|verify you are human|access denied", re.I)
SAVED = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".scratch", "e2e-apps")

failures = []


def check(ok, what):
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        failures.append(what)


async def texts(p):
    return await p.eval(TEXTS) or [""]


async def web_text(p):
    return "\n".join((await texts(p))[1:])


async def long_web_text(p):
    return len(await web_text(p)) > 300


async def until(p, cond, timeout):
    """Poll cond(p) (async) until it's truthy or the time runs out; returns its last value."""
    for _ in range(timeout * 2):
        v = await cond(p)
        if v:
            return v
        await asyncio.sleep(0.5)
    return await cond(p)


async def enter(p, text):
    await p.eval(f"(e => {{ e.focus(); e.select?.() }})({INPUT})")
    await p.type(text)
    await p.key()


def app_errors(p):
    """Uncaught exceptions, minus the ones thrown by proxied sites and scramjet itself"""
    errs = [c for c in p.console if c.startswith("EXCEPTION")]
    return [e for e in errs if "/web/" not in e and "scramjet" not in e]


async def pick_model(p, model):
    await p.wait("document.querySelector('.picker .chooser span')?.textContent != 'Loading'")
    if await p.eval("document.querySelector('.picker .chooser span').textContent") == model:
        return
    await p.mouse_click("document.querySelector('.picker .chooser')")
    await p.wait("document.querySelector('.popup-models')")
    await asyncio.sleep(0.7)
    row = f"[...document.querySelectorAll('.popup-models .model')].find(r => r.innerText.includes({json.dumps(model)}))"
    for t in ("Show all", "Expensive"):
        if await p.eval(f"!!{row}"):
            break
        await p.click(f"{by_text('.popup-filters label', t)}.querySelector('input')")
        await asyncio.sleep(0.3)
    await p.eval(f"{row}.scrollIntoView({{block: 'center'}})")
    await p.mouse_click(row)
    await asyncio.sleep(0.8)
    got = await p.eval("document.querySelector('.picker .chooser span').textContent")
    if got != model:
        raise RuntimeError(f"couldn't pick {model!r} (got {got!r})")


async def generate(p, prompt, timeout=400):
    await p.goto(p.base + "/code")
    if p.model:
        await pick_model(p, p.model)
    await p.eval("document.querySelector('.bottom-bar textarea').focus()")
    await p.type(prompt)
    await p.key()
    await p.wait("document.querySelector('.progress')", 20)
    await p.wait(f"!document.querySelector('.progress') && {IDLE}", timeout)
    toast = await p.eval("document.querySelector('.toast, [role=alert]')?.innerText")
    if toast:
        print("  note:", toast)
    await p.wait(f"{APP}?.body", 10)


async def save_html(p, name):
    """Keep the generated app, to drive it again later with --html"""
    await p.click("document.querySelector('.bottom-bar [title=\"HTML\"]')")
    html = await p.eval("document.querySelector('textarea.html').value")
    await p.click("document.querySelector('.bottom-bar [title=\"App\"]')")
    os.makedirs(SAVED, exist_ok=True)
    path = os.path.join(SAVED, name + ".html")
    with open(path, "w") as f:
        f.write(html)
    print("  saved", os.path.relpath(path), "| app", await p.eval("location.hash"))


async def load_html(p, html):
    await p.click("document.querySelector('.bottom-bar [title=\"HTML\"]')")
    await p.eval(f"(t => {{ t.value = {json.dumps(html)}; t.dispatchEvent(new Event('input', {{bubbles: true}})) }})(document.querySelector('textarea.html'))")
    await p.click("document.querySelector('.bottom-bar [title=\"App\"]')")
    await asyncio.sleep(2)


async def unblocker(p):
    """Search for something, open a result, then open a URL directly."""
    has_input = await until(p, lambda p: p.eval(f"!!{INPUT}"), 10)
    check(has_input, "there's a box to type into")
    if not has_input:
        return
    await p.eval(f"{RESULTS}.forEach(e => e.dataset.e2eOld = 1)")

    await enter(p, "wikipedia cat")
    fresh = f"{RESULTS}.filter(e => !e.dataset.e2eOld)"

    async def searched(p):
        return await long_web_text(p) or await p.eval(f"{fresh}.length >= 3")

    await until(p, searched, 30)
    await p.shot("e2e-unblocker-search")
    if not await long_web_text(p) and await p.eval(f"{fresh}.length >= 1"):
        # The app listed results itself: open the first one (a link to a site if there is one)
        label = await p.eval(f"(r => (r.find(e => /^https?:/.test(e.getAttribute('href') || '')) || r[0]).innerText.trim())({fresh})")
        print("  clicking result:", label[:80].replace("\n", " "))
        await p.eval(f"(r => (r.find(e => /^https?:/.test(e.getAttribute('href') || '')) || r[0]).click())({fresh})")
    await until(p, long_web_text, 40)
    await p.shot("e2e-unblocker-result")
    text = await web_text(p)
    check(len(text) > 300, f"a search gets to a real page ({len(text)} chars of site text)")
    wall = BOT_WALL.search(text)
    check(not wall, "and not a bot check" + (f" ({wall.group(0)!r})" if wall else ""))

    await enter(p, "en.wikipedia.org/wiki/Cat")

    async def cat_page(p):
        return "Felis catus" in await web_text(p)

    ok = await until(p, cat_page, 40)
    await p.shot("e2e-unblocker-url")
    check(bool(ok), "typing a URL opens that site (Wikipedia's Cat article)")


async def news(p):
    """The app pulls live stories with sigmoid.fetch on its own."""

    async def stories(p):
        lines = [l for l in (await texts(p))[0].split("\n") if len(l.strip()) > 25]
        return len(lines) >= 10 and lines

    lines = await until(p, stories, 40)
    await p.shot("e2e-news")
    check(bool(lines), f"it lists live stories ({len(lines or [])} lines of text)")
    if lines:
        print("  e.g.", lines[0][:80])


CASES = {
    "unblocker": ("make unblocker make no mistakes", unblocker),
    "news": ("a reader for today's top Hacker News stories", news),
}


async def run_case(p, name, html=None):
    prompt, drive = CASES[name]
    print(f"{name}: {'(given HTML)' if html else repr(prompt)}")
    p.console.clear()
    if html is None:
        await generate(p, prompt)
        await save_html(p, name)
    else:
        await load_html(p, html)
    await asyncio.sleep(2)
    await p.shot(f"e2e-{name}-start")
    check(len((await texts(p))[0].strip()) > 0, "the app isn't blank")
    await drive(p)
    errs = app_errors(p)
    check(not errs, "no uncaught errors in the app" + "".join("\n         " + e[:300] for e in errs))


async def main(argv):
    base, *rest = argv
    model = None if not rest or rest[0] == "--html" else rest[0]
    given = dict(a.split("=", 1) for a in rest[rest.index("--html") + 1 :]) if "--html" in rest else {}
    async with Browser(9611, "e2e-apps") as b:
        p = await b.page()
        p.base, p.model = base, model
        if given:
            await generate(p, "a counter")  # just to get an app open with its HTML tab
            for name, path in given.items():
                with open(path) as f:
                    await run_case(p, name, f.read())
        else:
            for name in CASES:
                await run_case(p, name)
    print("FAILED:\n- " + "\n- ".join(failures) if failures else "all passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1:])))
