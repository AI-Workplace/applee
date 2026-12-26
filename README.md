<p align="center">
  <img alt="Applee logo" src="assets/applee.png" width="150">
</p>

<p align="center">
  <b>Applee</b> train a small neural network on your own text and chat with it
</p>

<p align="center">
  hybrid search, held-out evaluation, model cards, a feedback loop, and a production-style API, with no runtime dependencies
</p>


> **New to neural networks?** Start with [How It Works](#how-it-works). It goes step by step and skips nothing.


## Table of Contents

1. [What is Applee?](#what-is-applee)
2. [Quick Start](#quick-start)
3. [Commands](#commands)
4. [Writing Training Data](#writing-training-data)
5. [Training Options](#training-options)
6. [How It Works](#how-it-works)
7. [Measuring Quality](#measuring-quality)
8. [Learning From Feedback](#learning-from-feedback)
9. [The API](#the-api)
10. [The Chat Screen](#the-chat-screen)
11. [Architecture](#architecture)
12. [Engineering Quality](#engineering-quality)
13. [Running It For Real](#running-it-for-real)
14. [Optional: Fine-Tune a Language Model](#optional-fine-tune-a-language-model)
15. [Results](#results)
16. [Limits](#limits)
17. [Project Layout](#project-layout)
18. [Environment Variables](#environment-variables)
19. [Troubleshooting](#troubleshooting)

<br/>

## What is Applee?

**Applee** is a question-answering system you teach with a text file. You write facts or question and answer pairs, train a small neural network, and chat with it. It does **not** write new sentences: it finds which of your answers fits the question, or says it hasn't learned that.

**Machine learning**
- A neural network written from scratch (backpropagation, softmax, weight decay), trained in seconds
- **Hybrid search:** three retrievers (keyword coverage, BM25, the network) combined with reciprocal rank fusion
- **Held-out evaluation** with Recall@1, Recall@3 and MRR, so changes are measured instead of guessed ([decision record](docs/adr/0004-hybrid-ranking-chosen-by-evaluation.md))
- **Model cards:** every weights file records its data hash, settings and scores
- **Feedback loop:** thumbs up in the chat become new training questions
- Typo fixing, and refusing questions it was never taught

**Engineering**
- Layered architecture with a composition root, validated configuration and one-way dependencies
- Versioned API (`/v1`), a consistent error format, request ids, rate limiting, health and readiness checks
- Structured JSON logs and Prometheus metrics at `/metrics`
- 72 automatic tests including a quality gate, ESLint, TypeScript checking, CI, Docker, an OpenAPI file and architecture decision records
- Streaming answers, strict Content Security Policy for the client, works offline

<br/>

## Quick Start

You need **Node.js 18 or newer** and a browser. There is no install step.

```bash
npm run train      # train a model from each file in server/data/
npm run dev        # start the server and the chat screen together
```

Open **http://localhost:5173**, pick a model from the menu in the message box, and try a suggested question. You can also use it from the terminal:

```bash
npm run ask -- "capitl of japn" --model geography
```

It was built and tested on Linux with Node 22. It uses nothing specific to Linux, but Windows, macOS, Docker and the GitHub Actions workflow have **not** been tried.

<p align="center">
  <img alt="Applee start screen with suggested questions" src="assets/screenshots/home.png" width="820">
</p>
  
<p align="center">
  <img alt="A chat where Applee fixes two typos and answers with the thought steps open" src="assets/screenshots/chat.png" width="820">
</p>

<br/>

## Commands

Run these from the project folder.

| Command | What it does |
|---------|--------------|
| `npm run dev` | Start the server (port 3000) and the chat screen (port 5173) |
| `npm run server` / `npm run client` | Start only one of them |
| `npm run train` | Train every file in `server/data/` (`-- <name>` for one) |
| `npm run train -- --feedback` | Also learn from thumbs up saved by the chat |
| `npm run eval` | Measure every retriever on held-out phrasings |
| `npm run testset` | Score unseen paraphrases and off-topic questions (`--split dev\|test`, `--seeds`, `--failures`) |
| `npm run user -- add <name>` | Create a user and print their API key (also `key`, `list`, `revoke`) |
| `npm run ask -- "question"` | Ask from the terminal (`--model`, `--method`) |
| `npm run compare` | Compare the current system, BM25, the network and a tiny transformer (a few minutes) |
| `npm run gradcheck` | Check every autograd operation against numerical gradients |
| `npm run bench` | How fast answers are produced |
| `npm test` | The automatic tests (no install needed) |
| `npm run check` | Lint, type check and tests (needs `npm install` once for the dev tools) |
| `npm run css` | Rebuild the pre-built stylesheet, only if you change the client's CSS classes |

<br/>

## Writing Training Data

Each `.txt` file in `server/data/` becomes one model, and the file name is the model name. A file is made of blocks separated by **blank lines**.

**Plain facts.** Every sentence becomes an answer that matches itself:

```
An apple is sweet. A lemon is sour.
Paris is the capital of France. Tokyo is the capital of Japan.
```

**Question and answer pairs.** One or more `Q:` lines, then the answer. The answer can span lines and use `**bold**`, `` `code` `` and `- ` lists:

```
Q: What is the capital of France?
Q: Which city is the capital of France?
Q: France capital city
A: Paris is the capital of France.
```

Tips:
- **List several ways to ask.** Each `Q:` line is another route to the same answer, and it is the best fix for a refused question.
- **Use the words people will ask with.** It matches words, not meaning.
- **Keep topics in separate files.** Small models are faster and give fewer wrong answers.
- The sample files are `facts` (sentences), `food` (Q&A with formatting) and `geography` (24 answers with three phrasings each, used by the evaluation).

<br/>

## Training From the Browser

Run `npm run dev`, open the chat and choose **Train a model**. Upload a text file in the format above, press **Train**, and watch the loss fall. The finished model appears in the chat's model menu.

- Uploading changed text under the same name makes a new version.
- One job runs at a time. You can cancel it, or retry a failed or cancelled one.
- A training process that dies is retried up to three times. Jobs interrupted by a server crash start again from the beginning.
- Uploads are limited to 200,000 bytes and stored under `server/data/platform/`, which git ignores.

`npm run dev` switches this on. `npm run server` leaves it off unless you set `PLATFORM=1`. Not yet supported: deleting datasets, jobs or users, and `--feedback` for uploaded data.

### Versions and deployment

Every training run keeps a new version. The first goes live by itself; later ones wait until you press **Deploy**. **Roll back** returns to the previous one, and **Compare** asks two versions the same questions (your own `Q:`/`A:` blocks, or the training questions).

### API keys and users

On your own computer no key is needed. To share the server, create users:

```bash
npm run user -- add ann        # prints ann's key once
curl "http://localhost:3000/v1/chat?stream=0" -H "Authorization: Bearer <key>" -d '{"model":"my-notes","message":"..."}'
```

Each user's datasets, models and feedback are separate. **Deploy** or **New key** also gives a key that can only chat with that one model, for use from another program. Creating the first user ends key-free access to uploaded models; `npm run user -- key local` prints a key for data made before that. Built-in models stay public. Put HTTPS in front of a shared server, and set `AUTH=required` behind a reverse proxy.

## Training Options

```bash
npm run train -- geography --epochs 200 --hidden 64 --lr 0.05 --seed 7
```

| Option | Default | Description |
|--------|---------|-------------|
| `<name>` | all files | Train only `server/data/<name>.txt` |
| `--epochs N` | `150` | How many times it studies every question |
| `--hidden N` | `32` | Neurons in the hidden layer |
| `--lr X` | `0.1` | Learning rate: the size of each correction |
| `--decay X` | `0.0001` | Weight decay: a small pull that keeps weights from growing |
| `--seed N` | `1` | The same seed gives the same weights |
| `--feedback` | off | Add questions from saved thumbs up |

Training also writes a **model card** into the weights file: the data hash, settings, best epoch and self-check score. `GET /v1/models/<name>` returns it.

<br/>

## How It Works

**Training.** Text is cleaned (lowercase, filler words and plural `s` removed) and every distinct word gets a number. A question becomes a vector with a 1 for each word it contains. The network is `words → tanh hidden layer → one softmax score per answer`. For each question it guesses, measures its error with cross-entropy, passes the blame backwards (backpropagation) and nudges the weights. It practises on random 60% pieces of each question so it can recognise an answer from part of a question, and it keeps the weights from its best round.

**Answering.** A question goes through four stages:

1. **Clean and fix typos.** An unknown word is replaced by the closest known word if it is one or two letters away (`japn` becomes `japan`). A guard stops real words being "corrected" into a prefix of themselves, so `seat` stays `seat` and is not turned into `sea`.
2. **Score every answer three ways.**
   - *Coverage:* the share of the question's rare-word weight that the answer contains
   - *BM25:* the standard search-engine keyword ranking
   - *Dense:* the probability from the trained network
3. **Fuse.** The three rankings are combined with reciprocal rank fusion, which uses only each answer's position in each list, so no score needs scaling.
4. **Decide.** An answer must cover at least 50% of the question, and words the model has never seen count against it. If nothing qualifies, Applee says so.

Every formula (forward pass, backpropagation, idf, BM25, fusion, edit distance, evaluation metrics) is written out in [docs/MATHS.md](docs/MATHS.md), next to the file that implements it.

<br/>

## Measuring Quality

`npm run eval` trains each model in memory with the **last phrasing of every answer held out**, then ranks those unseen phrasings and 240 messy versions of the training questions with every method. Nothing is saved.

```
geography: 24 answers, 24 held-out phrasings, 240 messy questions
  (* = used by the server)   R@1 = right answer first, R@3 = in the top three, MRR = mean reciprocal rank
  held-out phrasings   R@1  R@3  MRR
  coverage   1.00 1.00 1.00
  bm25       1.00 1.00 1.00
  dense      0.96 1.00 0.98
  weighted   0.96 1.00 0.98
  rrf        0.96 1.00 0.98
  rrf3 *     1.00 1.00 1.00
  messy questions      R@1  R@3  MRR
  coverage   0.75 0.87 0.82
  bm25       0.77 0.87 0.83
  dense      0.77 0.89 0.83
  weighted   0.77 0.89 0.83
  rrf        0.78 0.87 0.83
  rrf3 *     0.76 0.89 0.83
  server on held-out questions: 83% right, 0% wrong, 17% refused; off-topic answered by mistake: 1 of 7
```

How to read it honestly:
- The test set is small. One question is worth about 0.04, so the table shows that the chosen method is **no worse** than the others, not that it is clearly better.
- The network alone does about as well as the keyword scorers on this data. Its place here is to be a real, trainable component, and the evaluation will show if it starts to matter on larger data.
- The server never answered wrongly on held-out questions. It refused 17% because they used words absent from the training text, which is the trade-off explained in [ADR 0005](docs/adr/0005-unknown-words-count-against-a-match.md). One off-topic question still gets an answer ("tallest mountain on Mars" gets the Everest sentence), because word matching cannot tell the difference.
- A test (`server/test/quality.test.js`) fails if held-out MRR falls below 0.95, so a change cannot quietly make the model worse.

Speed (`npm run bench`, in-process, 24 answers, on my test machine): about 0.03 ms per question and 16,000 questions per second.

### Harder questions

The held-out phrasings above share most of their words with the training questions. `npm run testset` asks reworded and off-topic questions from `server/eval_sets/`, and Applee does much worse: on the sealed split it answers **17%** of paraphrases right (81% refused, 1 wrong of 70) and answers **9 of 40** off-topic questions it should refuse. The questions were written by one author and are deliberately hard. Full numbers and limits: [docs/results/01-baseline.md](docs/results/01-baseline.md).

### A tiny transformer

A subword tokenizer and transformer encoder, written from scratch, were compared with the current methods. The transformer ranked unseen wording worse (test R@1 0.46 against 0.84), so **the server does not use it** and the default is unchanged. The same comparison showed that answering by the existing network's probability would answer far more paraphrases, but also more off-topic questions. Details: [docs/results/02-encoder.md](docs/results/02-encoder.md).

<br/>

## Learning From Feedback

```mermaid
flowchart LR
  A[Thumbs up in the chat] --> B[POST /v1/feedback]
  B --> C[(data/feedback/model.jsonl)]
  C --> D["npm run train -- --feedback"]
  D --> E[New question added to that answer]
  E --> F[Model card records how many]
```

A thumbs-up saves the question and the answer it was given. `npm run train -- --feedback` adds each new question as another way to reach that answer, and ignores duplicates and answers that no longer exist. A thumbs-down is recorded (and counted in `/metrics`) but not used for training yet. Feedback files are git-ignored because they contain what people asked.

<br/>

## The API

Full description in [docs/openapi.yaml](docs/openapi.yaml). A test checks that every route in that file really exists.

| Request | Description |
|---------|-------------|
| `GET /health` | Is the process alive |
| `GET /ready` | `200` when at least one model can be served, otherwise `503` |
| `GET /metrics` | Prometheus metrics |
| `GET /v1/models` | List of models: `name`, `items`, `words`, `recall`, `trainedAt`, `examples` |
| `GET /v1/models/:name` | The model card |
| `POST /v1/chat` | Ask a question. Streams events |
| `POST /v1/chat?stream=0` | The same as one JSON object |
| `POST /v1/feedback` | Rate an answer: `{model, question, answer, rating: "up" \| "down"}` |

```bash
curl -X POST 'http://localhost:3000/v1/chat?stream=0' -d '{"message":"capitl of japn","model":"geography"}'
```
```json
{
  "model": "geography",
  "steps": ["Read your question: “capitl of japn”", "Corrected “capitl” to “capital”", "Corrected “japn” to “japan”", "…"],
  "text": "Tokyo is the capital of Japan.",
  "confidence": 100,
  "answered": true,
  "alternatives": [{ "answer": "Paris is the capital of France.", "coverage": 38 }]
}
```

Streaming sends `step`, `token` and `done` events as they happen, and closing the connection stops the work.

**Errors** always look like `{"error":{"code":"...","message":"..."}}`: `400` invalid or empty message (over 500 characters), `404` unknown model, `413` body over 10 KB, `429` too many requests (with a `Retry-After` header, default 60 questions a minute per address).

Every response has an `X-Request-Id` header, and the same id is in the logs. Send your own `X-Request-Id` to follow a request through.

<br/>

## The Chat Screen

The client is plain HTML, CSS and JavaScript, with its styling pre-built, so it works offline.

<p align="center">
  <img alt="The model menu with the geography, food and facts models" src="assets/screenshots/models.png" width="520">
  <img alt="The sidebar with chat search" src="assets/screenshots/sidebar.png" width="520">
</p>

<p align="center">
  <img alt="Applee on a phone" src="assets/screenshots/mobile.png" width="240">
</p>

- A status light shows whether the server is online and how many models it has
- A model menu with each model's size, self-check score and age, and suggested questions from the chosen model's own data
- A **Stop** button, a **Thought for Ns** section listing the steps, and a button to jump to the latest message
- Thumbs up and down that are sent to the server, copy and retry under each answer
- A history sidebar with search and rename (double-click), and shortcuts: `Ctrl/⌘ K` new chat, `/` focus the input, `Esc` stop
- Only the message being written is redrawn, so the page never flashes while it thinks
- Light and dark appearance that follow your system, thin scrollbars, and a layout for phones

Fonts: Claude's own fonts can't be included, so Applee ships two free look-alikes, Inter and Source Serif 4 (SIL Open Font License, in `client/fonts/`). Chats are saved in your browser only. Point the client at another server with `API_URL=https://... npm run client`, or by editing `client/config.js`.

<br/>

## Architecture

```mermaid
flowchart LR
  UI[Chat screen] -- "/v1/chat (SSE)" --> HTTP[http]
  HTTP --> ML[ml] --> CORE[core]
  HTTP --> INFRA[infra]
  INFRA --> W[(weights + model card)]
```

Dependencies point inwards: `core` (pure functions) imports nothing, `ml` imports `core`, `infra` and `http` import both, and `bootstrap.js` is the one place that connects everything. The full picture, the request journey and the model life cycle are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and these design decisions are recorded in [docs/adr](docs/adr):

1. [Retrieve answers instead of generating them](docs/adr/0001-retrieval-not-generation.md)
2. [No runtime dependencies](docs/adr/0002-zero-runtime-dependencies.md)
3. [Stream answers with server-sent events](docs/adr/0003-server-sent-events.md)
4. [Rank with three retrievers, chosen by measurement](docs/adr/0004-hybrid-ranking-chosen-by-evaluation.md)
5. [Unknown words count against a match](docs/adr/0005-unknown-words-count-against-a-match.md)
6. [Train in separate processes, with a queue kept in files](docs/adr/0006-file-based-training-queue.md)
7. [API keys and one folder per user](docs/adr/0007-api-keys-and-per-user-folders.md)

<br/>

## Engineering Quality

| Check | Command | What it covers |
|-------|---------|----------------|
| Tests | `npm test` | 76 tests: the optional language model's connection, model versions, API keys and user isolation, uploading, the training queue and crash recovery, the tokenizer and encoder, autograd gradients, the question sets and their scorer, text and typo fixing, BM25, fusion, metrics, rate limiter, config, answers and refusals, repeatable training, the held-out quality gate, every API route, error shape, streaming, CORS, rate limit, metrics, feedback, and OpenAPI against the real routes |
| Lint | `npm run lint` | ESLint recommended rules plus `eqeqeq`, `prefer-const`, `no-var` |
| Types | `npm run typecheck` | TypeScript checks the JavaScript through JSDoc (`checkJs`), with no build step |
| CI | `.github/workflows/ci.yml` | Tests on Node 18, 20 and 22; lint, types, training and evaluation; the LLM tests with uv and pip; Docker Compose and a `kind` cluster |

`npm test` needs no install. Lint and type checking need `npm install` once, which adds only development tools. On 2026-12-26 the tests passed on Node 18.20.8, 20.20.2 and 22.24.0, and lint and the type check passed. The workflow itself has not run on GitHub yet.

<br/>

## Running It For Real

For a public chat-only demo see [docs/DEPLOY.md](docs/DEPLOY.md). Nothing is deployed yet.

**With Docker Compose:**

```bash
docker compose up --build        # chat screen at http://localhost:5173
```

Both containers have health checks and CPU and memory limits, and the chat screen
starts once the server is healthy. On Linux the server runs as user 1000, so
`server/data` must be writable by that user for feedback to be saved.

**On Kubernetes:** see [k8s/README.md](k8s/README.md), which also says what has not
been run.

**Without Docker:** run `node server/server.js` with `HOST=0.0.0.0` on a Node host, and serve the `client` folder as static files (or run `client/serve.js` with `API_URL` set). Set `CORS_ORIGIN` to the client's address to limit who may call the API.

**Operating it:**
- Logs are JSON lines on standard output, with a request id on every line. Set `LOG_LEVEL` to `debug`, `info`, `warn`, `error` or `silent`.
- Scrape `/metrics` for requests by route and status, questions answered or refused per model, answer time, rate-limit hits and feedback counts. Use `/health` and `/ready` for probes.
- The server shuts down cleanly on SIGINT and SIGTERM.
- Retrain while it runs: the server notices the new weights file and loads it.

**Before you share a link:**
- Built-in models are public: anyone with the link can chat with them, so don't build them from private text. Uploaded models need their owner's key on a shared server. The rate limit only slows people down, and behind a proxy every visitor may look like one address. Leave `PLATFORM` off on a public demo.
- Weights, feedback and the rate limiter live in one process's memory or disk. Several server copies would need shared storage.

<br/>

## Optional: Fine-Tune a Language Model

`llm/` holds a second, separate track: QLoRA fine-tuning of a small open model on the
same Q:/A: files. It needs Python and several gigabytes of libraries, and the app above
runs without it. Runs are recorded in MLflow, `llm/evaluate.py` compares it with the
current system, and with `LLM_URL` set it appears in the chat screen as `llm-finetuned`.
The real model has not been trained or measured yet, so nothing is claimed about its
quality. See [llm/README.md](llm/README.md).

## Results

Measured on 2026-12-25 and 26, on one machine without a GPU. The question sets were
written by one person and are small, so treat differences of a few questions as noise.

**The model in use**, on the sealed questions it was never trained on:

| | Result |
|---|---|
| Reworded questions answered right | 12 of 70 (17%) |
| Reworded questions answered wrong | 1 of 70 |
| Off-topic questions answered by mistake | 9 of 40 |

**What was tried against it.** None of these became the default.

| Alternative | Result |
|---|---|
| Transformer written from scratch ([details](docs/results/02-encoder.md)) | ranked the right answer first less often: 46% against 84% |
| Answer by the network's probability ([details](docs/results/02-encoder.md)) | many more right answers, but also more wrong or off-topic ones |
| Fine-tuned language model ([llm/](llm/README.md)) | **not measured**: the real model has not been trained |

**Not run yet:** training the real language model, anything on a GPU, the Kubernetes
files on a cluster, the CI workflow on GitHub, and the public demo.

<br/>

## Limits

Beyond the differences from a large model shown below:

- Most reworded questions are refused, because matching needs the words you trained on.
- It is built for one server: keys, feedback, jobs and the rate limit are kept on its disk or in its memory.
- API keys do not expire, users cannot be deleted, and there has been no independent security review.
- Use HTTPS in front of it before sending a key over a network.

| A real model (like Claude) | Applee |
|----------------------------|--------|
| Billions of weights, trained on huge amounts of text | A few thousand weights, trained on your text in seconds |
| Writes new sentences | Returns answers from your training text |
| Understands related words and meaning | Matches the words you used, and fixes small typos (`fruit` will not find `apple`) |
| Can answer almost anything | Answers only what it was trained on, and says so otherwise |

Applee is for **learning how this works** and for showing an end-to-end machine learning project: data, training, evaluation, serving, monitoring and feedback.

<br/>

## Project Layout

```
package.json                 every command above
docs/                        ARCHITECTURE.md, openapi.yaml, adr/ (decision records)
server/
  server.js                  entry point (start, shut down cleanly)
  train.js  eval.js  ask.js  bench.js
  src/core/                  text, nn, bm25, fusion, metrics (pure, no I/O)
  src/ml/                    trainer, engine, reply, split, feedback, constants
  src/infra/                 model store, feedback store, rate limiter, logger, metrics
  src/http/                  app (routes), errors, sse
  src/config.js  bootstrap.js
  test/                      the automatic tests
  data/<name>.txt            your training text
  weights/<name>.json        trained models, each with a model card
client/                      index.html  app.js  style.css  tailwind.css  serve.js  fonts/
scripts/dev.js               runs server and client together
Dockerfile  Dockerfile.client  docker-compose.yml  render.yaml  .github/workflows/ci.yml
k8s/                         Kubernetes files
llm/                         optional: fine-tune a language model (Python)
```

<br/>

## Environment Variables

| Variable | Used by | Description |
|----------|---------|-------------|
| `PORT` | server, client | Port to listen on (server `3000`, client `5173`) |
| `HOST` | server, client | Address to listen on (default `127.0.0.1`, use `0.0.0.0` on a host) |
| `PACE_MS` | server | Pause between steps in milliseconds (default `300`, `0` for none) |
| `RATE_LIMIT` | server | Questions per minute for each address (default `60`) |
| `CORS_ORIGIN` | server | Allowed websites, comma separated (default `*`, any) |
| `LOG_LEVEL` | server | `debug`, `info` (default), `warn`, `error` or `silent` |
| `QUIET` | server | Same as `LOG_LEVEL=silent` |
| `PLATFORM` | server | `1` allows uploading and training from the browser (default off) |
| `PLATFORM_ORIGINS` | server | Web pages allowed to do that (default `CORS_ORIGIN`, or the local chat screen) |
| `AUTH` | server | `required` asks for a key even on your own computer |
| `LLM_URL` | server | Address of `llm/serve.py`, to offer the fine-tuned language model in the chat (default off) |
| `LLM_TIMEOUT_MS` | server | How long to wait for its answer (default `120000`) |
| `API_URL` | client | Address of the server (default `http://localhost:3000`) |

A bad value (for example `PORT=abc`) stops the server at start-up with a message that names the variable.

<br/>

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `Cannot reach the server` in the chat | Start it with `npm run server`. The status light at the top shows if it is reachable |
| The model menu says `No trained model` | Run `npm run train`. The chat notices within ten seconds |
| `These weights are from an older version` | Weights from an earlier Applee. Run `npm run train` |
| `I haven't learned that` | Add an item or a `Q:` line that uses the same words, then retrain |
| It answers when it should not | Hard cases exist ([ADR 0005](docs/adr/0005-unknown-words-count-against-a-match.md)). Raise `MIN_MATCH` in `server/src/ml/constants.js` |
| `Too many questions` | You passed `RATE_LIMIT` for the minute. Wait, or raise it |
| `EADDRINUSE` | Something else uses the port. Set `PORT=3001` (and `API_URL` for the client) |
| `npm run lint` or `typecheck` fails with "not found" | Run `npm install` once to get the dev tools |
| Works on your machine but not from another device | Set `HOST=0.0.0.0` on the server and use the computer's address in `API_URL` |
