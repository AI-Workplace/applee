# Architecture

Applee has two programs that run separately, plus a command-line toolkit for training and measuring models.

```mermaid
flowchart LR
  subgraph Browser
    UI[Chat screen<br/>client/app.js]
  end
  subgraph Server["Server (Node, no dependencies)"]
    HTTP[http/ routes, validation,<br/>errors, CORS, SSE]
    ML[ml/ reply and engine<br/>three retrievers + fusion]
    CORE[core/ text, network, BM25,<br/>fusion, metrics]
    INFRA[infra/ model store, feedback,<br/>rate limit, logs, metrics]
  end
  subgraph Disk
    DATA[(data/*.txt)]
    WEIGHTS[(weights/*.json<br/>with model card)]
    FB[(data/feedback/*.jsonl)]
  end
  UI -- "/v1/chat (SSE), /v1/feedback" --> HTTP
  HTTP --> ML --> CORE
  HTTP --> INFRA
  INFRA --> WEIGHTS
  INFRA --> FB
  DATA -- "npm run train" --> WEIGHTS
  FB -- "train --feedback" --> WEIGHTS
```

## Layers and the rule between them

Dependencies point inwards. Nothing in an inner layer knows about an outer one, which is what makes each layer testable on its own.

| Layer | Folder | Contains | May import |
|-------|--------|----------|------------|
| Core | `server/src/core` | Text cleaning, the neural network, autograd and its gradient check, subword tokenizer and encoder (experimental), BM25, rank fusion, metrics. Pure functions, no files, no network | nothing |
| ML | `server/src/ml` | Training, the three retrievers, thresholds, building a reply, held-out splits, feedback | core |
| Infrastructure | `server/src/infra` | Reading weights from disk, feedback files, rate limiter, logger, metrics registry | core, ml |
| HTTP | `server/src/http` | Routes, request checks, error format, streaming, CORS | core, ml, infra |
| Composition | `server/src/bootstrap.js` | Creates every part once and connects them | everything |

`server/server.js` is only the entry point: it builds the app, starts listening and shuts down cleanly on SIGINT and SIGTERM.

## A question's journey

```mermaid
sequenceDiagram
  participant B as Browser
  participant H as HTTP layer
  participant S as Model store
  participant E as Engine
  B->>H: POST /v1/chat {message, model}
  H->>H: rate limit, validate, request id
  H->>S: get(model) (cached, reloaded if the file changed)
  S-->>H: prepared model
  H->>E: reply(model, message)
  E->>E: clean words, fix typos
  E->>E: coverage + BM25 + network scores
  E->>E: fuse (RRF), apply thresholds
  E-->>H: steps, text, confidence
  H-->>B: event: step (repeated)
  H-->>B: event: token (repeated)
  H-->>B: event: done
```

## The model's life cycle

1. **Data.** You write facts or `Q:`/`A:` pairs in `server/data/<name>.txt`.
2. **Training.** `npm run train` parses the file into items, trains the network, and writes `server/weights/<name>.json`. The file contains the weights, the vocabulary and a **model card**: data hash, hyperparameters, best epoch and self-check score.
3. **Serving.** The store loads the file the first time it is needed and again whenever it changes on disk, so retraining needs no restart.
4. **Feedback.** A thumbs up or down in the chat is saved to `server/data/feedback/<name>.jsonl`. `npm run train -- --feedback` adds each thumbs-up question as another way to reach that answer, and the model card records how many were applied.
5. **Evaluation.** `npm run eval` trains in memory with one phrasing held out per answer and scores every retriever. A test turns the result into a quality gate.

## Training from the browser

```mermaid
flowchart LR
  Page[train.html] -- upload, train, cancel --> HTTP[http/platform.js]
  HTTP --> DS[(datasets, versioned)]
  HTTP --> Q[infra/jobQueue.js] -- spawns --> W[worker.js]
  W -- progress and output files --> Q
  Q -- registers a version --> M[(each user&#39;s model registry)]
  Q -- server-sent events --> Page
```

Finished models are numbered per user (`infra/modelRegistry.js`), and `http/auth.js` decides whose folders a request may use (`infra/accounts.js`). See ADR 0006 for the failure rules and ADR 0007 for access.

## Cross-cutting concerns

- **Configuration:** one module reads and validates environment variables at start-up, and the result is frozen. A bad value stops the server with a clear message.
- **Logging:** one JSON object per line, with a request id that is also returned in the `X-Request-Id` header.
- **Metrics:** `GET /metrics` in the Prometheus text format: requests by route and status, questions by model and outcome, answer-time histogram, rate-limit hits, feedback, model loads.
- **Health:** `/health` says the process is alive, and `/ready` says at least one model can be served.
- **Errors:** every failure is `{"error":{"code","message"}}` with the right status code. Unexpected errors are logged with a stack trace but never shown to the caller.
- **Security:** inputs are length-checked, bodies are limited to 10 KB, model names are matched against a strict pattern before touching the disk, a sliding-window limit applies per address, and CORS can be limited to a list. The client is served with a strict Content Security Policy, and user text is only ever inserted as text, never as HTML.

## Testing

| Kind | Where | What it protects |
|------|-------|------------------|
| Unit | `test/core.test.js` | Text, BM25, fusion, metrics, rate limiter, logger, config |
| Behaviour | `test/engine.test.js` | Answers, typo fixing, refusals, model card, repeatable training |
| Quality gate | `test/quality.test.js` | Held-out accuracy cannot silently get worse |
| Integration | `test/api.test.js` | Every route, error shape, streaming, CORS, rate limit, metrics, feedback |
| Contract | `test/docs.test.js` | Every route in `docs/openapi.yaml` really exists |

## Extending it

- **A new retriever:** return one score per item from `scores()` in `ml/engine.js`, add a case in `fuse()` and a name in `constants.js`. `npm run eval` will include it in the comparison automatically.
- **A different network:** replace `core/nn.js` and keep the `forward` and `learn` signatures.
- **A different place for weights:** the HTTP layer only uses `store.get`, `store.list` and `store.names`, so a database or object store can replace `ModelStore`.

## Known limitations

- It matches words, not meaning. "Fruit" will not find "apple" unless some training question links them.
- A question that shares most of its words with a real one can get that answer even when it should not (for example "tallest mountain on Mars"). See ADR 0005.
- Chat history lives in the browser, and the rate limiter and model cache live in one process's memory, so running several server copies needs a shared store.
