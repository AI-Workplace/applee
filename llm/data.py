"""Turn Applee's Q:/A: text files into training examples. Standard library only."""
import argparse
import json
import random
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "server" / "data"
DEFAULT_OUT = ROOT / "llm" / "out" / "data"


def parse(text):
    """Same rules as parseData in server/src/core/text.js, for question blocks.

    Returns (pairs, plain): pairs is a list of (questions, answer); plain counts
    paragraphs with no "Q:" line, which have no question to learn from.
    """
    pairs, plain, seen = [], 0, set()
    for block in re.split(r"\n\s*\n", text):
        lines = [line.strip() for line in block.split("\n") if line.strip()]
        questions = [line[2:].strip() for line in lines if line.lower().startswith("q:")]
        questions = [q for q in questions if q]
        if not questions:
            plain += bool(lines)
            continue
        rest = [line for line in lines if not line.lower().startswith("q:")]
        if rest:
            rest[0] = re.sub(r"^a:\s*", "", rest[0], flags=re.IGNORECASE)
        answer = "\n".join(rest).strip()
        if answer and answer not in seen:
            seen.add(answer)
            pairs.append((questions, answer))
    return pairs, plain


def split(pairs, seed=1):
    """Keep one phrasing of each answer out of training, when it has at least two."""
    rng = random.Random(seed)
    train, heldout = [], []
    for questions, answer in pairs:
        held = rng.randrange(len(questions)) if len(questions) > 1 else None
        for i, question in enumerate(questions):
            (heldout if i == held else train).append({"q": question, "a": answer})
    return train, heldout


def load(paths):
    files = []
    for path in map(Path, paths):
        files += sorted(path.glob("*.txt")) if path.is_dir() else [path]
    if not files:
        raise SystemExit("No .txt files found.")
    # One blank line between files, so the last block of one never joins the next
    return parse("\n\n".join(f.read_text(encoding="utf-8-sig") for f in files))


def write(path, rows):
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")


def read(path):
    with open(path, encoding="utf-8") as handle:
        return [json.loads(line) for line in handle if line.strip()]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data", nargs="+", default=[str(DEFAULT_DATA)], help=".txt files or folders")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--seed", type=int, default=1)
    args = ap.parse_args()

    pairs, plain = load(args.data)
    train, heldout = split(pairs, args.seed)
    if not train:
        raise SystemExit("No Q:/A: blocks found, so there is nothing to train on.")
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    write(out / "train.jsonl", train)
    write(out / "heldout.jsonl", heldout)
    print(f"{len(pairs)} answers: {len(train)} training questions, {len(heldout)} held out.")
    if plain:
        print(f"Skipped {plain} paragraphs that have no 'Q:' line.")
    print(f"Written to {out}")


if __name__ == "__main__":
    main()
