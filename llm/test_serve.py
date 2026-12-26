"""The local model service, with a stand-in answer function. Needs only Python."""
import json
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evaluate  # noqa: E402
import serve  # noqa: E402


class ServeTests(unittest.TestCase):
    def setUp(self):
        self.server = serve.make_server(lambda q: q.upper(), {"base_model": "x"}, port=0)
        self.server.RequestHandlerClass.log_message = lambda *a: None
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def call(self, path, body=None, headers=None):
        request = urllib.request.Request(self.url + path, data=body, headers=headers or {})
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.load(error)

    def test_health_and_generate(self):
        self.assertEqual(self.call("/health"), (200, {"base_model": "x"}))
        self.assertEqual(self.call("/generate", b'{"message": "hi"}'), (200, {"text": "HI"}))

    def test_bad_requests_and_web_pages_are_refused(self):
        self.assertEqual(self.call("/generate", b"nonsense")[0], 400)
        self.assertEqual(self.call("/generate", b'{"message": "' + b"a" * 5000 + b'"}')[0], 413)
        self.assertEqual(self.call("/generate", b'{"message": "hi"}', {"Origin": "http://evil.example"})[0], 403)
        self.assertEqual(self.call("/health", headers={"Host": "evil.example"})[0], 403)


class ScoringTests(unittest.TestCase):
    def test_rules(self):
        q, a = "What is the capital of France?", "Paris is the capital of France."
        self.assertTrue(evaluate.judge(q, a, "paris is the capital of france")["exact"])
        other = evaluate.judge(q, a, "It is Paris.")
        self.assertEqual((other["exact"], other["key_words"]), (False, True))
        self.assertFalse(evaluate.judge(q, a, "It is Lyon.")["key_words"])
        self.assertTrue(evaluate.judge("who won?", None, "I don't know.")["refused"])
        self.assertFalse(evaluate.judge("who won?", None, "Brazil.")["refused"])

    def test_paraphrases_with_untrained_answers_are_left_out(self):
        cases, skipped = evaluate.questions([{"q": "x", "a": "Paris is the capital of France."}], [],
                                            evaluate.ROOT / "server" / "eval_sets")
        self.assertGreater(skipped, 0)
        self.assertEqual({c[2] for c in cases if c[0] == evaluate.GROUPS[1]}, {"Paris is the capital of France."})


if __name__ == "__main__":
    unittest.main()
