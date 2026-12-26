"""Compare the current system, the base model and the fine-tuned model on questions none were trained on.

    python llm/evaluate.py
"""
import argparse
import json
import re
import subprocess
from pathlib import Path

import tracking
from data import DEFAULT_OUT, ROOT, read

GROUPS = ["held-out phrasings", "sealed paraphrases", "off-topic"]
STOP = set("a an and are be by can do for from how i in is it its my of on or that the their there to what "
           "when where which who why with you your".split())
REFUSALS = ["haven't learned", "have not learned", "don't know", "do not know", "not sure", "cannot answer", "can't answer"]


def words(text):
    return re.findall(r"\w+", text.lower())


def judge(question, expected, output):
    """One answer, judged by simple rules. They are rough: read results.json before trusting them."""
    refused = output is None or any(phrase in output.lower() for phrase in REFUSALS)
    if expected is None:
        return {"refused": refused}
    content = [w for w in words(expected) if w not in STOP]
    key = [w for w in content if w not in words(question)] or content  # the part that is the actual answer
    said = set(words(output or ""))
    return {
        "exact": not refused and words(output) == words(expected),
        "key_words": not refused and all(w in said for w in key),
        "refused": refused,
    }


def questions(train, heldout, sets_dir):
    """(group, question, expected answer or None). A paraphrase counts only if its answer was trained."""
    known = {row["a"] for row in train}
    out = [(GROUPS[0], row["q"], row["a"]) for row in heldout]
    skipped = 0
    for path in sorted(Path(sets_dir).glob("*.test.json")):
        sealed = json.loads(path.read_text(encoding="utf-8"))
        for row in sealed["paraphrases"]:
            if row["answer"] in known:
                out.append((GROUPS[1], row["q"], row["answer"]))
            else:
                skipped += 1
        out += [(GROUPS[2], q, None) for q in sealed["offTopic"]]
    return out, skipped


def retrieval_answers(train, asked):
    result = subprocess.run(["node", str(ROOT / "llm" / "retrieval.js")], capture_output=True, encoding="utf-8",
                            input=json.dumps({"train": train, "questions": asked}))
    if result.returncode:
        raise SystemExit(f"The current system could not be run:\n{result.stderr}")
    return json.loads(result.stdout)["answers"]


def summary(cases, answers):
    table = {}
    for (group, question, expected), output in zip(cases, answers):
        row = table.setdefault(group, {"n": 0})
        row["n"] += 1
        for name, value in judge(question, expected, output).items():
            row[name] = row.get(name, 0) + bool(value)
    return table


def mean_loss(model, tok, rows):
    """Average loss on the answer tokens only. Lower means the right answer is more expected."""
    import torch
    from train import collate_with, encode

    total, count = 0.0, 0
    device = next(model.parameters()).device
    for row in rows:
        item = encode(tok, row, 2048)
        if item:
            batch = {k: v.to(device) for k, v in collate_with(tok.pad_token_id)([item]).items()}
            with torch.no_grad():
                loss = model(**batch).loss.item()
            tokens = sum(label != -100 for label in item["labels"])
            total, count = total + loss * tokens, count + tokens
    return total / count


def show(results):
    names = list(results["systems"])
    for group in GROUPS:
        if group not in results["systems"][names[0]]:
            continue
        n = results["systems"][names[0]][group]["n"]
        print(f"\n{group} ({n} questions)")
        for name in names:
            row = results["systems"][name][group]
            if group == "off-topic":
                print(f"  {name:<15} answered by mistake {n - row['refused']}/{n}")
            else:
                print(f"  {name:<15} exact {row['exact']}/{n}   key words {row['key_words']}/{n}   refused {row['refused']}/{n}")
    print("\nLoss on held-out phrasings:  " + "   ".join(f"{k} {v:.3f}" for k, v in results["loss"].items()))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--adapter", default=str(ROOT / "llm" / "out" / "adapter"))
    ap.add_argument("--data", default=str(DEFAULT_OUT), help="folder with train.jsonl and heldout.jsonl")
    ap.add_argument("--out", default=str(ROOT / "llm" / "out" / "eval" / "results.json"))
    ap.add_argument("--device", choices=["auto", "cuda", "cpu", "mps"], default="auto")
    ap.add_argument("--limit", type=int, help="only this many questions per group, for a quick trial")
    ap.add_argument("--max-new-tokens", type=int, default=64)
    ap.add_argument("--no-mlflow", action="store_true")
    args = ap.parse_args(argv)

    from peft import PeftModel
    import chat
    from common import generate

    train, heldout = read(Path(args.data) / "train.jsonl"), read(Path(args.data) / "heldout.jsonl")
    cases, skipped = questions(train, heldout, ROOT / "server" / "eval_sets")
    if args.limit:
        cases = [c for group in GROUPS for c in [x for x in cases if x[0] == group][:args.limit]]
    asked = [question for _, question, _ in cases]
    print(f"{len(asked)} questions. {skipped} sealed paraphrases left out: their answers are not in the training data.")

    answers = {"current system": retrieval_answers(train, asked)}
    model, tok, info = chat.load(args.adapter, args.device, base_only=True)
    loss = {}
    for name in ("base model", "fine-tuned"):
        if name == "fine-tuned":
            model = PeftModel.from_pretrained(model, args.adapter).eval()
        print(f"Asking the {name}...", flush=True)
        loss[name] = mean_loss(model, tok, heldout)
        answers[name] = [generate(model, tok, q, args.max_new_tokens) for q in asked]

    results = {
        "adapter": info, "questions": len(asked), "skipped_paraphrases": skipped, "limit": args.limit, "loss": loss,
        "systems": {name: summary(cases, got) for name, got in answers.items()},
        "answers": [{"group": g, "q": q, "expected": e, **{n: a[i] for n, a in answers.items()}}
                    for i, (g, q, e) in enumerate(cases)],
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(results, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    show(results)
    print(f"Every answer is in {out}. The app's default is unchanged.")

    with tracking.run(not args.no_mlflow, run_id=info.get("mlflow_run_id"), name="evaluate") as mlflow:
        if mlflow:
            metrics = {f"loss.{name}": value for name, value in loss.items()}
            for name, table in results["systems"].items():
                for group, row in table.items():
                    metrics.update({f"{name}.{group}.{k}": v for k, v in row.items()})
            mlflow.log_metrics(metrics)
            mlflow.log_artifact(str(out), "evaluation")
    return results


if __name__ == "__main__":
    main()
