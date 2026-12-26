# Changelog

## Unreleased

- The LLM track also runs with uv (`llm/pyproject.toml`, `llm/uv.lock`) and needs Python 3.11 or newer.
- CI covers the LLM tests, Docker Compose and a `kind` cluster; `scripts/smoke.sh`; `render.yaml` and `docs/DEPLOY.md` for a chat-only demo.
- Docker Compose health checks and resource limits, Kubernetes manifests (`k8s/`) with a GPU training Job, and an image for the LLM track.
- Optional `llm/` track: QLoRA fine-tuning of a small open model (ADR 0008). Tested on a tiny local model only; the core does not use or need it.
- The LLM track records runs in MLflow, compares base, fine-tuned and current system, and can answer in the chat screen (`LLM_URL`), labelled as generated text.
- Model versions with deploy, rollback and comparison; users, API keys and separate data per user. Retraining no longer replaces the live model until you deploy the new version.
- Training from the browser (`PLATFORM=1`): versioned uploads, a job queue with cancel, retry and crash recovery, and a live loss curve.
- Fixed: a non-English character split across two network chunks could arrive damaged.
- A small automatic differentiation engine (`core/autograd.js`) with `npm run gradcheck`. Nothing that answers questions uses it yet.
- A subword tokenizer, a tiny transformer encoder and `npm run compare`. The transformer scored worse than the current methods, so the server does not use it.
- `npm run testset`: unseen paraphrases and off-topic questions, split into a tuning set and a sealed test set, with the baseline recorded in `docs/results/`. Answering behaviour is unchanged.

## 3.0.0

**Machine learning**
- Three retrievers (coverage, BM25, the trained network) combined with reciprocal rank fusion. The default was chosen with `npm run eval` (ADR 0004).
- Held-out evaluation with Recall@1, Recall@3 and MRR for every method, and an off-topic check.
- Model cards: each weights file records the data hash, hyperparameters, best epoch and self-check score. `GET /v1/models/:name` returns it.
- Feedback loop: thumbs up and down are saved, and `npm run train -- --feedback` learns from the thumbs up.
- Fixed a bug where the typo fixer turned the real word "seat" into "sea".

**Engineering**
- Layered architecture (core, ml, infra, http) with a composition root and frozen, validated configuration.
- Versioned API (`/v1`), a consistent error format, request ids, rate limit headers, `/ready` and `/metrics`.
- Structured JSON logs, graceful shutdown, a request body limit and a strict Content Security Policy for the client.
- 35 automatic tests including a held-out quality gate and a test that checks the OpenAPI file against the real routes.
- ESLint, TypeScript checking (`checkJs`) and a GitHub Actions workflow.
- Dockerfiles and a compose file. Architecture overview and five decision records in `docs/`.

**Breaking changes.** Weights files from earlier versions must be retrained. API paths moved to `/v1/...` and errors are now `{"error":{"code","message"}}`.

## 2.0.0
Typo fixing, question and answer data, streaming API, tests, separate server and client.

## 1.0.0
First version.
