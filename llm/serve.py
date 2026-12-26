"""Run the fine-tuned model as a small local service for the chat screen.

    python llm/serve.py
    LLM_URL=http://127.0.0.1:8765 npm run dev        (in a second terminal)
"""
import argparse
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from data import ROOT

MAX_BODY = 4000
LOCAL_NAMES = {"127.0.0.1", "localhost", "[::1]"}


def make_server(answer, info, host="127.0.0.1", port=8765):
    """answer is a function from a question to text, so tests can pass a simple one."""
    busy = threading.Lock()  # one answer at a time: two would only slow each other down

    class Handler(BaseHTTPRequestHandler):
        def reply(self, status, body):
            data = json.dumps(body).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def refused(self):
            """Only the app's server should call this, never a web page open in your browser."""
            name = self.headers.get("Host", "").rsplit(":", 1)[0]
            if self.headers.get("Origin") or (host in LOCAL_NAMES and name not in LOCAL_NAMES):
                self.reply(403, {"error": "forbidden"})
                return True
            return False

        def do_GET(self):
            if not self.refused():
                self.reply(200, info) if self.path == "/health" else self.reply(404, {"error": "not found"})

        def do_POST(self):
            if self.refused():
                return
            if self.path != "/generate":
                return self.reply(404, {"error": "not found"})
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= MAX_BODY:
                    return self.reply(413, {"error": "too large"})
                question = json.loads(self.rfile.read(size))["message"].strip()
                if not question:
                    raise ValueError
            except (ValueError, KeyError, TypeError, AttributeError):
                return self.reply(400, {"error": "send {\"message\": \"...\"}"})
            if not busy.acquire(blocking=False):
                return self.reply(503, {"error": "busy"})
            try:
                text = answer(question)
            except Exception as exc:  # report it and keep serving
                self.log_error("generation failed: %r", exc)
                return self.reply(500, {"error": "generation failed"})
            finally:
                busy.release()
            self.reply(200, {"text": text})

    return ThreadingHTTPServer((host, port), Handler)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--adapter", default=str(ROOT / "llm" / "out" / "adapter"))
    ap.add_argument("--device", choices=["auto", "cuda", "cpu", "mps"], default="auto")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--host", default="127.0.0.1", help="it has no password, so keep it on this computer")
    ap.add_argument("--max-new-tokens", type=int, default=128)
    args = ap.parse_args()

    import chat
    from common import generate

    model, tok, info = chat.load(args.adapter, args.device)
    server = make_server(lambda q: generate(model, tok, q, args.max_new_tokens), info, args.host, args.port)
    print(f"Fine-tuned model ready on http://{args.host}:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
