"""python -m unittest discover -s llm

The data tests need only Python. The training tests are skipped unless the
libraries in requirements.txt are installed.
"""
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import data  # noqa: E402

HAVE_LIBS = all(importlib.util.find_spec(m) for m in ("torch", "transformers", "peft", "bitsandbytes"))


class DataTests(unittest.TestCase):
    def test_uv_and_pip_install_the_same_versions(self):
        folder = Path(__file__).resolve().parent
        pip = [l.strip() for l in (folder / "requirements.txt").read_text().splitlines() if l.strip() and not l.startswith("#")]
        block = (folder / "pyproject.toml").read_text().split("dependencies = [")[1].split("]")[0]
        self.assertEqual(sorted(re.findall(r'"([^"]+)"', block)), sorted(pip))

    def test_parse_follows_the_app_rules(self):
        pairs, plain = data.parse("Q: one?\nq: uno?\nA: First.\nMore.\n\nJust a fact.\n\nQ: again?\nA: First.\nMore.")
        self.assertEqual(pairs, [(["one?", "uno?"], "First.\nMore.")])
        self.assertEqual(plain, 1)

    def test_split_holds_out_one_phrasing_and_never_the_only_one(self):
        train, held = data.split([(["a", "b", "c"], "X"), (["d"], "Y")])
        self.assertEqual(len(held), 1)
        self.assertEqual(len(train), 3)
        self.assertNotIn(held[0]["q"], [r["q"] for r in train])
        self.assertIn({"q": "d", "a": "Y"}, train)

    def test_sealed_test_questions_are_not_in_the_training_data(self):
        pairs, _ = data.load([data.DEFAULT_DATA])
        trained = {q.lower().strip(" ?") for questions, _ in pairs for q in questions}
        for path in (data.ROOT / "server" / "eval_sets").glob("*.test.json"):
            for row in json.loads(path.read_text(encoding="utf-8"))["paraphrases"]:
                self.assertNotIn(row["q"].lower().strip(" ?"), trained)


@unittest.skipUnless(HAVE_LIBS, "LLM libraries are not installed")
class TrainingTests(unittest.TestCase):
    """Real training code on a tiny random model, on the processor."""

    @classmethod
    def setUpClass(cls):
        import tiny_model

        cls.tmp = tempfile.TemporaryDirectory()
        cls.dir = Path(cls.tmp.name)
        tiny_model.build(cls.dir / "base")
        pairs, _ = data.load([data.DEFAULT_DATA])
        train, heldout = data.split(pairs)
        data.write(cls.dir / "train.jsonl", train[:16])
        data.write(cls.dir / "heldout.jsonl", heldout[:4])
        # record runs in a throwaway database, not the real one
        cls.old_uri = os.environ.get("MLFLOW_TRACKING_URI")
        os.environ["MLFLOW_TRACKING_URI"] = f"sqlite:///{(cls.dir / 'mlflow.db').as_posix()}"

    @classmethod
    def tearDownClass(cls):
        os.environ.pop("MLFLOW_TRACKING_URI")
        if cls.old_uri:
            os.environ["MLFLOW_TRACKING_URI"] = cls.old_uri
        cls.tmp.cleanup()

    def run_method(self, quant):
        import torch
        import chat
        import train
        from common import prompt_ids

        out = self.dir / f"adapter-{quant}"
        model, tok, info = train.main([
            "--model", str(self.dir / "base"), "--data", str(self.dir / "train.jsonl"), "--out", str(out),
            "--quant", quant, "--device", "cpu", "--epochs", "30", "--lr", "3e-3", "--rank", "16",
        ])
        self.assertLess(info["last_loss"], info["first_loss"] * 0.8)
        self.assertTrue((out / "adapter_model.safetensors").exists())

        ids = torch.tensor([prompt_ids(tok, "What is the capital of France?")])
        again, _, _ = chat.load(out, "cpu")
        base, _, _ = chat.load(out, "cpu", base_only=True)
        model.eval()
        with torch.no_grad():
            trained = model(input_ids=ids).logits
            reloaded = again(input_ids=ids).logits
            untouched = base(input_ids=ids).logits
        # The saved adapter gives the trained model back, and it differs from the base
        self.assertTrue(torch.allclose(trained.float(), reloaded.float(), atol=1e-4))
        self.assertFalse(torch.allclose(untouched.float(), reloaded.float(), atol=1e-2))
        return again

    def test_qlora_trains_saves_and_reloads(self):
        import bitsandbytes

        model = self.run_method("4bit")
        self.assertTrue(any(isinstance(m, bitsandbytes.nn.Linear4bit) for m in model.modules()))

    @unittest.skipUnless(importlib.util.find_spec("mlflow") and shutil.which("node"), "needs MLflow and Node.js")
    def test_evaluation_is_recorded_beside_its_training_run(self):
        import evaluate
        import mlflow

        out = self.dir / "adapter-tracked"
        import train
        _, _, info = train.main(["--model", str(self.dir / "base"), "--data", str(self.dir / "train.jsonl"),
                                 "--out", str(out), "--device", "cpu", "--max-steps", "3"])
        results = evaluate.main(["--adapter", str(out), "--data", str(self.dir), "--device", "cpu", "--limit", "2",
                                 "--max-new-tokens", "8", "--out", str(self.dir / "results.json")])
        self.assertEqual(set(results["systems"]), {"current system", "base model", "fine-tuned"})
        self.assertEqual(len(results["answers"]), 6)
        mlflow.set_tracking_uri(os.environ["MLFLOW_TRACKING_URI"])
        run = mlflow.get_run(info["mlflow_run_id"])
        self.assertEqual(run.info.status, "FINISHED")
        self.assertEqual(run.data.params["method"], "QLoRA")
        self.assertIn("loss", run.data.metrics)
        self.assertIn("loss.fine-tuned", run.data.metrics)
        files = {a.path for a in mlflow.MlflowClient().list_artifacts(run.info.run_id, "adapter")}
        self.assertIn("adapter/adapter_model.safetensors", files)

    def test_plain_lora_trains_saves_and_reloads(self):
        self.run_method("none")


if __name__ == "__main__":
    unittest.main()
