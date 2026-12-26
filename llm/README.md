# The LLM track (optional)

Fine-tunes a small open model on your own Q:/A: files with **QLoRA**: the model's
weights are stored in 4 bits, stay frozen, and only a small add-on (the LoRA
adapter) is trained. The core app does not need anything in this folder.
[ADR 0008](../docs/adr/0008-optional-llm-track.md) explains why it is separate.

## What has and has not been run

| | Status on 2026-12-26 |
|---|---|
| Data preparation | run |
| Tests with `uv run`, `uv pip` and `pip`, each in a fresh environment | run, on Linux |
| QLoRA and plain LoRA training, saving, reloading, answering, on a tiny random model | run, on a processor |
| MLflow tracking, the comparison, and answering in the chat screen, with a tiny model | run, on a processor |
| Step time and memory at the size of Qwen3-0.6B, with random weights | measured, on a processor |
| **Training the real Qwen3-0.6B** | **not run** (no access to Hugging Face) |
| **Anything on an NVIDIA GPU, Windows, macOS or Colab** | **not run** |

So nothing here says how good the fine-tuned model is. After training the real one,
`python llm/evaluate.py` measures it.

## Run it

Python 3.11 or newer, from the project folder. The first training run downloads
the base model (more than 1 GB) from Hugging Face.

**Linux, or Windows with WSL**

    python3 -m venv .venv-llm
    . .venv-llm/bin/activate
    pip install -r llm/requirements.txt
    python llm/data.py
    python llm/train.py
    python llm/chat.py "What is the capital of France?"

On Linux, `pip` installs a GPU build of PyTorch, which also works without a GPU.

**Windows (PowerShell).** Plain `pip` installs a processor-only PyTorch on Windows.
With an NVIDIA card, install the GPU build first:

    py -m venv .venv-llm
    .venv-llm\Scripts\Activate.ps1
    pip install torch==2.16.0 --index-url https://download.pytorch.org/whl/cu132
    pip install -r llm/requirements.txt
    python llm/data.py
    python llm/train.py

If your driver is too old for that build, pick another at
<https://pytorch.org/get-started/locally/>. Without an NVIDIA card, skip the
`--index-url` line.

**With uv** instead of pip (Linux, macOS, or Windows without an NVIDIA card). `uv`
reads `llm/pyproject.toml`, installs the versions locked in `llm/uv.lock` and needs no
activation:

    uv run --project llm python llm/data.py
    uv run --project llm python llm/train.py
    uv run --project llm python llm/evaluate.py
    uv run --project llm python llm/serve.py

**With uv on Windows with an NVIDIA card**, let uv pick the GPU build of PyTorch
(not tried here):

    uv venv .venv-llm
    .venv-llm\Scripts\Activate.ps1
    uv pip install --torch-backend=auto -r llm/requirements.txt
    python llm/data.py
    python llm/train.py

**Free cloud notebook.** Open `llm/colab.ipynb` in Google Colab, choose a T4 GPU
and run the cells.

**Mac.** 4-bit on the processor or Apple GPU is untested here. Try
`python llm/train.py`; if it fails, use `--quant none --device cpu`, which is
plain LoRA rather than QLoRA.

**Quick trial first:** `python llm/train.py --max-steps 3 --out llm/out/trial`

## Track, compare, chat

All three follow training, in the same environment.

**Runs (MLflow).** Every training run records its settings, loss at each step and the
adapter in `llm/out/mlflow.db`. To look at them:

    mlflow ui --backend-store-uri sqlite:///llm/out/mlflow.db

Then open <http://127.0.0.1:5000>. MLflow's usage reporting is switched off when the
scripts run; for the `mlflow ui` command set `MLFLOW_DISABLE_TELEMETRY=true`. Use
`MLFLOW_TRACKING_URI` to record somewhere else, or `--no-mlflow` to record nothing.

**Compare** (needs Node.js too):

    python llm/evaluate.py

It asks the current system, the base model and the fine-tuned model the same
questions, none of which any of them was trained on: the held-out phrasings, the
sealed paraphrases whose answers are in the training data, and the off-topic set.
The current system is retrained on the same training questions, so the comparison
is like for like. "Exact" means your answer word for word; "key words" means the
answer part (such as "Paris") appears. Both are rough, so read
`llm/out/eval/results.json` too. `--limit 5` gives a quick trial. The full run asks each of the two language models
129 questions. On a processor at the speed measured below, that is up to about
20 minutes per model if every answer runs to the 64-token limit.

**Chat.** Start the model, then the app with its address, in two terminals:

    python llm/serve.py
    LLM_URL=http://127.0.0.1:8765 npm run dev

(PowerShell: `$env:LLM_URL="http://127.0.0.1:8765"; npm run dev`.) Pick
`llm-finetuned` in the model menu. Your other models stay the default, and if the
service is not running the entry is simply not shown.

`serve.py` has no password and listens only on your computer. The app's server is
what people talk to, so its keys and rate limit apply. It answers one question at
a time, shows the answer only when it is complete, and takes no thumbs up or down.

## In containers (not run)

With an NVIDIA GPU and the
[NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html),
from the project folder:

    docker compose --profile train run --rm llm-train
    LLM_URL=http://llm:8765 docker compose --profile llm up --build

The second command serves the model on the processor, as the `llm` service is
written without a GPU. For Kubernetes see
[../k8s/README.md](../k8s/README.md).

## Cost on a processor

Measured on 2 processor cores, batch of 4 with 48 tokens each, using random
weights in the shape of Qwen3-0.6B (596 million parameters):

| | Seconds per training step | Peak memory | Tokens generated per second |
|---|---|---|---|
| 4-bit (QLoRA) | 2.7 | 2.9 GB | 6.2 |
| not quantised (LoRA) | 3.2 | 4.3 GB | 7.5 |

The default run on the built-in data is 130 steps, so expect several minutes of
training on a similar machine. A GPU should be much faster; that is not measured.

On some processors bitsandbytes tries to fetch an optional compiled speed-up from
Hugging Face. It could not here, printed a warning starting
`Failed to load CPU gemm_4bit_forward`, and used its built-in code. The warning is
harmless, and the timings above are without the speed-up.

## Tests

    python -m unittest discover -s llm

The data tests need only Python. The training tests are skipped unless the
libraries are installed. They build a tiny model locally and download nothing.

## Limits

- The built-in data is very small (28 answers, 52 training questions). Expect the
  model to memorise it, not to learn anything general.
- A language model writes new text, so it can state wrong things with confidence,
  and it will answer off-topic questions instead of saying it has not learned them.
- One phrasing per answer is kept out of training in `llm/out/data/heldout.jsonl`.
  The sealed questions in `server/eval_sets` are never trained on.
- The base model has its own licence; Qwen3-0.6B is published under Apache 2.0.
  Use `--revision <commit>` to pin the exact version you trained on.
