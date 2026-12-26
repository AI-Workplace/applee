"""Fine-tune a small open model on your Q:/A: data with LoRA on 4-bit weights (QLoRA).

    python llm/data.py
    python llm/train.py
"""
import argparse
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import torch
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
from transformers import PrinterCallback, Trainer, TrainerCallback, TrainingArguments, set_seed

from common import DEFAULT_MODEL, compute_dtype, load_model, load_tokenizer, pick_device, prompt_ids
from data import DEFAULT_OUT, ROOT, read
import tracking

ADAPTER = ROOT / "llm" / "out" / "adapter"
TARGETS = ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]


def encode(tok, row, max_length):
    """Prompt plus answer. Label -100 means "not scored", so only the answer is learnt."""
    prompt = prompt_ids(tok, row["q"])
    answer = tok(row["a"], add_special_tokens=False)["input_ids"] + [tok.eos_token_id]
    if len(prompt) + len(answer) > max_length:
        return None
    return {"input_ids": prompt + answer, "labels": [-100] * len(prompt) + answer}


def collate_with(pad_id):
    def collate(rows):
        width = max(len(r["input_ids"]) for r in rows)

        def pad(key, value):
            return torch.tensor([r[key] + [value] * (width - len(r[key])) for r in rows])

        lengths = torch.tensor([len(r["input_ids"]) for r in rows])
        return {
            "input_ids": pad("input_ids", pad_id),
            "labels": pad("labels", -100),
            "attention_mask": (torch.arange(width)[None, :] < lengths[:, None]).long(),
        }

    return collate


class Losses(TrainerCallback):
    def __init__(self, mlflow=None):
        self.losses, self.mlflow = [], mlflow

    def on_log(self, args, state, control, logs=None, **kwargs):
        if logs and "loss" in logs:
            self.losses.append(round(float(logs["loss"]), 4))
            if self.mlflow:
                self.mlflow.log_metric("loss", float(logs["loss"]), step=state.global_step)
            print(f"step {state.global_step}/{state.max_steps}  loss {logs['loss']:.4f}", flush=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default=DEFAULT_MODEL, help="Hugging Face name or local folder")
    ap.add_argument("--revision", help="commit hash, to pin the exact model")
    ap.add_argument("--data", default=str(DEFAULT_OUT / "train.jsonl"))
    ap.add_argument("--out", default=str(ADAPTER))
    ap.add_argument("--quant", choices=["4bit", "none"], default="4bit")
    ap.add_argument("--device", choices=["auto", "cuda", "cpu", "mps"], default="auto")
    ap.add_argument("--epochs", type=float, default=10)
    ap.add_argument("--max-steps", type=int, default=-1, help="stop early, for a quick trial")
    ap.add_argument("--batch", type=int, default=4)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--rank", type=int, default=8)
    ap.add_argument("--max-length", type=int, default=512)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--no-mlflow", action="store_true", help="do not record this run")
    args = ap.parse_args(argv)

    with tracking.run(not args.no_mlflow, name=f"train {args.model}") as mlflow:
        return fit(args, mlflow)


def fit(args, mlflow):
    set_seed(args.seed)
    device = pick_device(args.device)
    method = "QLoRA" if args.quant == "4bit" else "LoRA (not quantised)"
    print(f"{method} on {device}, base model {args.model}", flush=True)

    tok = load_tokenizer(args.model, args.revision)
    rows = read(args.data)
    encoded = [e for e in (encode(tok, r, args.max_length) for r in rows) if e]
    if not encoded:
        raise SystemExit("Every example is longer than --max-length.")
    if len(encoded) < len(rows):
        print(f"Skipped {len(rows) - len(encoded)} examples longer than {args.max_length} tokens.")

    model = load_model(args.model, args.quant, device, args.revision)
    model.config.use_cache = False
    if args.quant == "4bit":
        model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
    model = get_peft_model(model, LoraConfig(
        r=args.rank, lora_alpha=2 * args.rank, lora_dropout=0.05,
        target_modules=TARGETS, bias="none", task_type="CAUSAL_LM",
    ))
    trainable, total = model.get_nb_trainable_parameters()
    if not trainable:
        raise SystemExit("No layers matched, so nothing would be trained. Is this a supported model?")
    print(f"Training {trainable:,} of {total:,} parameters on {len(encoded)} examples.", flush=True)

    if mlflow:
        settings = {k: v for k, v in vars(args).items() if k not in ("no_mlflow", "out", "data")}
        mlflow.log_params({**settings, "device": device, "method": method, "examples": len(encoded),
                           "trainable_parameters": trainable, "total_parameters": total})
    fp16 = device == "cuda" and compute_dtype(device) == torch.float16
    losses = Losses(mlflow)
    trainer = Trainer(
        model=model,
        args=TrainingArguments(
            output_dir=str(Path(args.out) / "trainer"),
            num_train_epochs=args.epochs,
            max_steps=args.max_steps,
            per_device_train_batch_size=args.batch,
            learning_rate=args.lr,
            logging_steps=1,
            save_strategy="no",
            report_to="none",
            seed=args.seed,
            use_cpu=device == "cpu",
            fp16=fp16,
            bf16=device == "cuda" and not fp16,
            dataloader_pin_memory=device == "cuda",
            remove_unused_columns=False,
            disable_tqdm=True,
        ),
        train_dataset=encoded,
        data_collator=collate_with(tok.pad_token_id),
        callbacks=[losses],
    )
    trainer.remove_callback(PrinterCallback)  # Losses prints one tidy line per step instead
    started = time.time()
    trainer.train()
    seconds = time.time() - started

    out = Path(args.out)
    model.save_pretrained(out)  # only the adapter, not the base model
    info = {
        "base_model": args.model, "revision": args.revision, "method": method, "quant": args.quant,
        "device": device, "examples": len(encoded), "steps": len(losses.losses), "rank": args.rank,
        "seed": args.seed, "first_loss": losses.losses[0], "last_loss": losses.losses[-1],
        "seconds": round(seconds, 1), "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "mlflow_run_id": mlflow.active_run().info.run_id if mlflow else None,
    }
    (out / "applee.json").write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    if mlflow:
        mlflow.log_metric("train_seconds", seconds)
        for file in out.iterdir():
            if file.is_file():
                mlflow.log_artifact(str(file), "adapter")
    print(f"Done in {seconds:.0f} s. Loss {info['first_loss']} -> {info['last_loss']}. Adapter saved to {out}")
    return model, tok, info


if __name__ == "__main__":
    main()
