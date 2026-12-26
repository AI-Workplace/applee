"""Ask the fine-tuned model a question. Its answers are generated and can be wrong.

    python llm/chat.py "What is the capital of France?"
    python llm/chat.py --base "What is the capital of France?"
"""
import argparse
import json
from pathlib import Path

from peft import PeftModel

from common import generate, load_model, load_tokenizer, pick_device
from data import ROOT


def load(adapter, device="auto", base_only=False):
    """Returns (model, tokenizer, info) for a folder written by train.py."""
    path = Path(adapter)
    if not (path / "applee.json").exists():
        raise SystemExit(f"No adapter in {path}. Run llm/train.py first.")
    info = json.loads((path / "applee.json").read_text(encoding="utf-8"))
    device = pick_device(device)
    tok = load_tokenizer(info["base_model"], info["revision"])
    model = load_model(info["base_model"], info["quant"], device, info["revision"])
    if not base_only:
        model = PeftModel.from_pretrained(model, str(path))
    return model.eval(), tok, info


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("question")
    ap.add_argument("--adapter", default=str(ROOT / "llm" / "out" / "adapter"))
    ap.add_argument("--base", action="store_true", help="answer without the adapter, to compare")
    ap.add_argument("--device", choices=["auto", "cuda", "cpu", "mps"], default="auto")
    args = ap.parse_args()
    model, tok, _ = load(args.adapter, args.device, args.base)
    print(generate(model, tok, args.question))


if __name__ == "__main__":
    main()
