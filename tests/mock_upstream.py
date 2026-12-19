"""Mock Hack Club (chat completions) and Anthropic (messages) upstreams for local tests.

Run: python3 tests/mock_upstream.py 5190 .scratch/mock
Every request is appended to <dir>/requests.jsonl. Create <dir>/fail-hackclub to make the
Hack Club mock answer 500 (to test fallback).
"""

import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(sys.argv[1])
DIR = sys.argv[2]
os.makedirs(DIR, exist_ok=True)

HTML = """```html
<!doctype html><html><head><title>Mock counter</title></head>
<body style="font-family:sans-serif"><h1 id="t">Counter</h1>
<button id="b" onclick="n.textContent=++window.c">Add</button> <span id="n">0</span>
<a href="javascript:gosim('about')">About</a>
<script>window.c=0</script></body></html>
```"""


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def sse(self, events, delay=0.05):
        self.send_response(200)
        self.send_header("content-type", "text/event-stream")
        self.send_header("connection", "close")
        self.end_headers()
        for e in events:
            self.wfile.write(e.encode())
            self.wfile.flush()
            time.sleep(delay)
        self.close_connection = True

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        with open(os.path.join(DIR, "requests.jsonl"), "a") as f:
            f.write(json.dumps({"path": self.path, "headers": dict(self.headers), "body": body}) + "\n")
        text = json.dumps(body.get("messages", [])[-1:])
        wants_html = "OUTPUT RULES" in json.dumps(body)
        html = HTML
        if "Follow up:" in text:
            html = HTML.replace("Mock counter", "Mock counter v2")
        elif "Simulate the page" in text:
            html = HTML.replace("Mock counter", "Mock about page")
        delay = 0.25 if wants_html else 0.05
        if self.path.startswith("/hackclub"):
            if os.path.exists(os.path.join(DIR, "fail-hackclub")):
                self.send_response(500)
                msg = b'{"error":{"message":"mock hack club is down","code":500}}'
                self.send_header("content-length", str(len(msg)))
                self.end_headers()
                self.wfile.write(msg)
                return
            chunks = [html[i : i + 40] for i in range(0, len(html), 40)] if wants_html else [
                "Hello from the **Hack Club** mock. ",
                "You said: ",
                text[:80].replace('"', "'"),
            ]
            events = [f"data: {json.dumps({'choices': [{'delta': {'reasoning': '**Pondering** the question'}}]})}\n\n"]
            events += [f"data: {json.dumps({'choices': [{'delta': {'content': c}}]})}\n\n" for c in chunks]
            events.append("data: [DONE]\n\n")
            self.sse(events, delay)
        else:
            chunks = [html[i : i + 40] for i in range(0, len(html), 40)] if wants_html else [
                "Hello from the **Anthropic** mock.",
            ]
            ev = lambda t, d: f"event: {t}\ndata: {json.dumps({'type': t, **d})}\n\n"
            events = [
                ev("message_start", {"message": {"id": "m", "role": "assistant", "content": []}}),
                ev("content_block_start", {"index": 0, "content_block": {"type": "thinking", "thinking": ""}}),
                ev("content_block_delta", {"index": 0, "delta": {"type": "thinking_delta", "thinking": "**Considering** it"}}),
                ev("content_block_stop", {"index": 0}),
                ev("content_block_start", {"index": 1, "content_block": {"type": "text", "text": ""}}),
            ]
            events += [ev("content_block_delta", {"index": 1, "delta": {"type": "text_delta", "text": c}}) for c in chunks]
            events += [ev("content_block_stop", {"index": 1}), ev("message_delta", {"delta": {"stop_reason": "end_turn"}}), ev("message_stop", {})]
            self.sse(events, delay)


ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
