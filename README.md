<p align="center">
  <img alt="Applee logo" src="assets/applee.png" width="150">
</p>

<p align="center">
  <b>Applee</b> a tiny neural network you train on your own text, with a chat screen on top
</p>

<p align="center">
  train in the terminal, ask in the browser, no packages to install, works offline
</p>


<p align="center">
  <img alt="Applee start screen: a greeting, the message box and suggested questions" src="assets/screenshots/home.png" width="820">
</p>

> **New to neural networks?** Don't worry, this guide goes step by step and skips nothing.


## Table of Contents

1. [What is Applee?](#what-is-applee)
2. [Before You Start](#before-you-start)
3. [Installation](#installation)
4. [Your First Chat](#your-first-chat)
5. [Commands](#commands)
6. [Writing Training Data](#writing-training-data)
7. [Training Options](#training-options)
8. [How Training Works](#how-training-works)
9. [How Answering Works](#how-answering-works)
10. [Checking Quality](#checking-quality)
11. [The API](#the-api)
12. [The Client](#the-client)
13. [Deploying](#deploying)
14. [Compared With a Real AI Model](#compared-with-a-real-ai-model)
16. [Environment Variables](#environment-variables)
17. [Troubleshooting](#troubleshooting)

<br/>

## What is Applee?

**Applee** has two parts that run separately:

- **The server** reads text files, trains a small neural network on them, saves the result as **weights**, and answers questions from those weights.
- **The client** is a chat screen that runs in your browser and talks to the server.

You teach it by writing facts or question and answer pairs in a `.txt` file and running one command. It answers by finding the trained answer that best fits your question. It does **not** write new sentences, and it only knows what you gave it.

**Applee can:**
- Train one model per text file, and switch between your models from the chat screen
- Learn from plain sentences or from `Q:` and `A:` pairs, including several ways of asking the same thing
- Fix typos in a question ("capitl of japn") and say what it corrected
- Refuse questions it was never taught, instead of guessing
- Stream its steps and answer live, and stop an answer part way
- Report how it reached an answer, including the other answers it considered
- Check itself after training, and measure itself on messy questions with `npm run eval`
- Run with **no dependencies**, only Node.js, and with no internet needed after you have the files

<br/>

## Before You Start

You need **Node.js 18** or newer ([nodejs.org](https://nodejs.org)). Check with `node -v`, and a browser. That is all. There is no `npm install` step.

<br/>

## Installation

Unzip or clone the project, then open a terminal in the `applee` folder.

```bash
node -v        # should print v18 or higher
npm run train  # trains a model from each file in server/data/
npm test       # optional: runs the 14 automatic tests
```

It was built and tested on Linux with Node 22. It uses nothing specific to Linux, but it has not been tried on Windows or macOS.

<br/>

## Your First Chat

```bash
npm run dev
```

This starts the server and the client together. Open **http://localhost:5173**, pick a model from the menu at the bottom of the input box (or tap one of the suggested questions), and ask:

```
what is sweet?
capitl of japn
how do I make tea?      (choose the food model)
```

Here is what a question with typos looks like. Open **Thought for 1s** to see every step, including the corrections and the other answers it considered:

<p align="center">
  <img alt="A chat where Applee fixes two typos and answers Tokyo is the capital of Japan, with the thought steps open" src="assets/screenshots/chat.png" width="820">
</p>

To run the two parts in separate terminals instead:

```bash
npm run server     # terminal 1: http://localhost:3000
npm run client     # terminal 2: http://localhost:5173
```

You can also use the server without the client:

```bash
curl http://localhost:3000/models
curl -X POST 'http://localhost:3000/chat?stream=0' -d '{"message":"capital of Japan","model":"facts"}'
```

<br/>

## Commands

Run these from the project folder.

| Command | What it does |
|---------|--------------|
| `npm run dev` | Start the server and the client together |
| `npm run server` | Start only the server (port 3000) |
| `npm run client` | Start only the client (port 5173) |
| `npm run train` | Train every file in `server/data/` |
| `npm run train -- food` | Train only `server/data/food.txt` |
| `npm run eval` | Test every model on messy questions (see [Checking Quality](#checking-quality)) |
| `npm test` | Run the automatic tests |
| `npm run css` | Rebuild `client/tailwind.css`, only needed if you change the client's classes (needs internet) |

<br/>

## Writing Training Data

Each `.txt` file in `server/data/` becomes one model, and the file name is the model name. A file is made of blocks separated by **blank lines**.

**Plain facts.** Every sentence becomes an answer that matches itself:

```
An apple is sweet. A lemon is sour.
Paris is the capital of France. Tokyo is the capital of Japan.
```

**Question and answer pairs.** Use one or more `Q:` lines, then the answer. The answer can run over several lines, and can use `**bold**`, `` `code` `` and `- ` lists:

```
Q: How do I cook rice?
Q: How is rice cooked?
A: Boil it in water for about 15 minutes, until the grains are soft.

Q: What makes food spicy?
A: **Chilli** makes food spicy. Common kinds:
- green chilli
- red chilli
```

Tips:
- **List several ways to ask.** Every `Q:` line teaches the model another way to reach the same answer.
- **Use the words people will ask with.** It matches words, not meaning. If people ask about a "fruit", the text needs the word "fruit".
- **Put different topics in different files.** Small models are faster and give fewer wrong answers.
- **At least two items** per file. A few hundred works well. Beyond that, training slows down.
- After changing a file, run `npm run train -- <name>`. The chat picks up new weights by itself.

<br/>

## Training Options

Put options after `--` so npm passes them on:

```bash
npm run train -- food --epochs 200 --hidden 64 --lr 0.05 --seed 7
```

| Option | Default | Description |
|--------|---------|-------------|
| `<name>` | all files | Train only `server/data/<name>.txt` |
| `--epochs N` | `150` | How many times it studies every question |
| `--hidden N` | `32` | Neurons in the hidden layer. More can learn more, and is slower |
| `--lr X` | `0.1` | Learning rate: how big each correction is |
| `--decay X` | `0.0001` | Weight decay: a small pull that keeps weights from growing too large |
| `--seed N` | `1` | Starting point for the random numbers. The same seed gives the same weights |

<br/>

## How Training Works

1. **Read the file.** Split it into items: a `Q:`/`A:` block is one item with several questions, and each plain sentence is an item that answers itself.
2. **Clean the text.** Lowercase everything, drop filler words (`the`, `is`, `how`...), and trim a plural `s`. Every distinct word goes into the **vocabulary**, and Applee counts how many items use each word, so that rare words can count for more later.
3. **Build the network.** Words go in. A hidden layer of `tanh` neurons sits in the middle. The output has one score for each item, turned into probabilities with softmax. The weights start as small random numbers.
4. **Make practice questions.** Every question is practised many times, each time with a random 60% of its words, so the network learns to recognise an answer from part of a question.
5. **Learn.** The network guesses, and the guess is compared with the right item. The error is passed backwards (backpropagation) and each weight that was used moves a little to reduce it, with a small pull towards zero (weight decay). Steps get smaller near the end.
6. **Keep the best.** Every few epochs it tests itself, and it keeps the weights from the best round rather than the last one.
7. **Save.** It writes `server/weights/<name>.json`, holding the weights, vocabulary, items, word counts, suggested questions and the self-check score.

<br/>

## How Answering Works

1. The question gets the same cleaning as the training text.
2. **Typo fixing.** A word the model has never seen is replaced by the closest known word if it is one or two letters away (`japn` becomes `japan`). Words with no close match are ignored, but they count against the match.
3. **Overlap score.** Each word has a weight, and rare words count more. An item's overlap is the share of the question's total weight that it contains.
4. **Network score.** The network gives every item a probability.
5. **Final score** = overlap + 0.5 × network probability.
6. Items with at least **50% overlap** and a score close to the best one are kept, up to two.
7. If none qualify, it says it hasn't learned that. The 50% cutoff is `MIN_MATCH` in `server/src/engine.js`.

For example, `capital of Japan` has two words. "Tokyo is the capital of Japan" contains both, so it overlaps 100%. "Paris is the capital of France" contains only `capital`, a common word, so it scores about 38% and is dropped. The steps shown in the chat list every correction and the other items it considered.

<br/>

## Checking Quality

**Self-check** (printed by `npm run train`): how often the network picks the right item when it sees only part of a question. This uses the training questions, so it shows the network learned the text.

**Evaluation** (`npm run eval`): asks each model messy versions of its own questions (about 30% of the words dropped, sometimes one typo), and scores the overlap part, the network part and the two together. It also asks five off-topic questions and counts how many it wrongly answered.

```
facts: 10 items, 50 messy questions
  overlap only   98.0%
  network only   98.0%
  both (server)  98.0%
  off-topic questions answered by mistake: 0 of 5
```

Both measures use questions made from the training text, so they show how robust the model is, not whether it knows facts you never gave it. On the small sample files the three scores come out close. Run it on your own larger data to see where each part helps.

**Tests** (`npm test`): 14 automatic tests cover the text parsing, typo fixing, answers and refusals, and the API (errors, streaming, rate limiting).

<br/>

## The API

| Request | Description |
|---------|-------------|
| `GET /health` | `{"ok":true,"models":2}` |
| `GET /models` | List of models: `name`, `items`, `words`, `recall`, `trainedAt`, `examples` |
| `POST /chat` | Body `{"message":"...","model":"facts"}`. Streams server-sent events |
| `POST /chat?stream=0` | The same, but returns one JSON object: `{steps, text, confidence}` |

`/chat` sends these events as they happen:

```
event: step     data: "Corrected “japn” to “japan”"
event: token    data: "Tokyo "
event: done     data: {"confidence":100}
```

`step` events describe what the server did, `token` events are the answer word by word, and `done` carries the match percentage. Closing the connection stops the answer.

Errors come back as `{"error":"..."}`: `400` for an empty, over-long (500 characters) or malformed question, `404` for an unknown model, `413` for a body over 10 KB, and `429` when one address asks more than `RATE_LIMIT` times a minute (default 60). Requests are logged one per line.

<br/>

## The Client

The client is a single page that you can serve from anywhere. Its styling is already built into `tailwind.css`, so it **needs no internet**. It finds the server through `client/config.js`:

```js
window.APPLEE_API = 'http://localhost:3000';
```

`npm run client` builds that file from the `API_URL` environment variable, so you can point it elsewhere without editing:

```bash
API_URL=https://my-server.example.com npm run client
```

If you host the client as plain files, edit `config.js` instead.

What the screen offers:
- A status light that shows whether the server is online and how many models it has
- A model menu with each model's size, self-check score and training age, plus suggested questions for the chosen model
- A **Stop** button while it answers, and a **Thought for Ns** section listing the steps
- A history sidebar with search. Double-click a chat to rename it
- Copy and retry under each answer, and a button to jump back to the latest message
- Shortcuts: `Ctrl/⌘ K` new chat, `/` focus the input, `Esc` stop or close a menu
- A header with the chat title and a `···` menu to rename or delete it, and a slim one-line message box inside a chat
- Thin scrollbars, light and dark appearance that follow your system, and a layout that works on a phone
- Only the message being written is redrawn, so the page never flashes or jumps while it thinks

**Fonts.** Claude uses its own custom fonts, which can't be included here. Applee ships two free look-alikes, Inter for the interface and Source Serif 4 for answers (both under the SIL Open Font License, in `client/fonts/`). To use other fonts, change the two `@font-face` rules at the top of `client/style.css`.

The model menu lists each model with its size, self-check score and when it was trained. The sidebar keeps your chats and has search. On a phone the same page fits a narrow screen.

<p align="center">
  <img alt="The model menu listing the facts and food models" src="assets/screenshots/models.png" width="520">
  <img alt="The sidebar with chat search" src="assets/screenshots/sidebar.png" width="520">
</p>

<p align="center">
  <img alt="Applee on a phone" src="assets/screenshots/mobile.png" width="240">
</p>

Chats are saved in your browser's local storage. They stay on that device and don't go to the server.

<br/>

## Deploying

The server needs Node.js and nothing else. The client is static files plus the small `serve.js`.

**Server on a Node host** (Render, Railway and similar): use the `server` folder, run `node server.js`, and set `HOST=0.0.0.0`. The host usually sets `PORT` for you.

**Server with Docker:**

```bash
cd server
docker build -t applee-server .
docker run -p 3000:3000 applee-server
```

**Client:** serve the `client` folder as static files, or run `node serve.js` with `API_URL` set to your server's address. Set `CORS_ORIGIN` on the server to the client's address if you want to limit which website may call it.

Before you share a link:
- **Weights are files.** If you retrain, upload the new `server/weights/` files and redeploy. Most free hosts erase changes made while running.
- **There is no login.** The rate limit only slows people down. Anyone with the link can ask questions, so don't train on private text and host it publicly. Behind a proxy, every visitor may appear as one address and share one limit.
- This has been run locally only. Docker and the hosting services above have **not** been tried.

<br/>

## Compared With a Real AI Model

| A real model (like Claude) | Applee |
|----------------------------|--------|
| Billions of weights, trained on huge amounts of text | A few thousand weights, trained on your text in seconds |
| Writes new sentences | Returns answers from your training text |
| Understands related words and meaning | Matches the words you used, and fixes small typos (`fruit` will not find `apple`) |
| Reasons and uses tools | Matches and ranks |
| Can answer almost anything | Answers only what it was trained on, and says so otherwise |

Applee is for **learning how this works**: you can read all of it in an afternoon, change a number and watch the result change.

<br/>


## Environment Variables

| Variable | Used by | Description |
|----------|---------|-------------|
| `PORT` | server, client | Port to listen on (server `3000`, client `5173`) |
| `HOST` | server, client | Address to listen on (default `127.0.0.1`, use `0.0.0.0` on a host) |
| `PACE_MS` | server | Pause between steps in milliseconds (default `300`, `0` for none) |
| `CORS_ORIGIN` | server | Which website may call the API (default `*`, any) |
| `RATE_LIMIT` | server | Chat requests per minute for each address (default `60`) |
| `QUIET` | server | Set to anything to hide the request log |
| `API_URL` | client | Address of the server (default `http://localhost:3000`) |

<br/>

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `Cannot reach the server` in the chat | Start it with `npm run server`, or check that `client/config.js` or `API_URL` points to it. The status light at the top shows if it is reachable |
| The model menu says `No trained model` | Run `npm run train`. The chat notices within ten seconds |
| `That model has no weights yet` | Run `npm run train -- <name>` |
| `These weights are from an older version` | Weights from an earlier Applee. Run `npm run train` |
| `I haven't learned that` | The question isn't covered by the training text. Add an item that uses the same words, and retrain |
| It returns the wrong item | Add `Q:` lines for how people really ask, make the facts more specific, or raise `MIN_MATCH` in `server/src/engine.js` |
| `needs at least two items, skipped` | The `.txt` file has fewer than two items |
| `Too many questions` | You passed `RATE_LIMIT` for the minute. Wait, or raise it |
| `EADDRINUSE` / address already in use | Something else uses the port. Set `PORT=3001` (and `API_URL` for the client) |
| Works on your machine but not from another device | Set `HOST=0.0.0.0` on the server and use the computer's address in `API_URL` |
| `node: command not found` | Install Node.js 18 or newer |
