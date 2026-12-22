<p align="center">
  <img alt="Applee logo" src="assets/applee.png" width="150">
</p>

<p align="center">
  <b>Applee</b> a tiny neural network you train on your own text, with a chat screen on top
</p>

<p align="center">
  train in the terminal, ask in the browser, no packages to install
</p>


> **New to neural networks?** Don't worry, this guide goes step by step and skips nothing.


## Table of Contents

1. [What is Applee?](#what-is-applee)
2. [Before You Start](#before-you-start)
3. [Installation](#installation)
4. [Your First Chat](#your-first-chat)
5. [Commands](#commands)
6. [Training Options](#training-options)
7. [Writing Training Data](#writing-training-data)
8. [How Training Works](#how-training-works)
9. [How Answering Works](#how-answering-works)
10. [The API](#the-api)
11. [The Client](#the-client)
12. [Deploying](#deploying)
13. [Compared With a Real AI Model](#compared-with-a-real-ai-model)
14. [Where Things Are Stored](#where-things-are-stored)
15. [Environment Variables](#environment-variables)
16. [Troubleshooting](#troubleshooting)

<br/>

## What is Applee?

**Applee** has two parts that run separately:

- **The server** reads text files, trains a small neural network on them, saves the result as **weights**, and answers questions from those weights.
- **The client** is a chat screen that runs in your browser and talks to the server.

You teach it by writing sentences in a `.txt` file and running one command. It answers by finding the trained sentence that best fits your question. It does **not** write new sentences, and it only knows what you gave it.

**Applee can:**
- Train one model per text file, each saved as its own weights file
- Switch between your models from the chat screen
- Stream its steps and answer live, and stop an answer part way
- Keep chat history in your browser
- Check itself after training and report a recall score
- Run with **no dependencies**, only Node.js

<br/>

## Before You Start

You need:
- **Node.js 18** or newer ([nodejs.org](https://nodejs.org)). Check with `node -v`.
- A browser, and an internet connection for the first load, because the client fetches its styling from the Tailwind CDN.

Nothing else. There is no `npm install` step.

<br/>

## Installation

Unzip or clone the project, then open a terminal in the `applee` folder.

```bash
node -v        # should print v18 or higher
npm run train  # trains a model from each file in server/data/
npm test       # optional: checks a few sample questions
```

It was built and tested on Linux with Node 22. It uses nothing that is specific to Linux, but it has not been tried on Windows or macOS.

<br/>

## Your First Chat

```bash
npm run dev
```

This starts the server and the client together. Open **http://localhost:5173**, choose a model from the menu at the bottom of the input box, and ask:

```
what is sweet?
capital of Japan
highest mountain
```

To run the two parts in separate terminals instead:

```bash
npm run server     # terminal 1: http://localhost:3000
npm run client     # terminal 2: http://localhost:5173
```

You can also check the server without the client:

```bash
curl http://localhost:3000/models
curl -N -X POST http://localhost:3000/chat -d '{"message":"capital of Japan","model":"facts"}'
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
| `npm test` | Ask the `facts` model six questions and check the answers |

Inside `server/` or `client/` you can also use `npm start`, and in `server/` `npm run train` and `npm test`.

<br/>

## Training Options

Put options after `--` so npm passes them on:

```bash
npm run train -- food --epochs 200 --hidden 64 --lr 0.05 --seed 7
```

| Option | Default | Description |
|--------|---------|-------------|
| `<name>` | all files | Train only `server/data/<name>.txt` |
| `--epochs N` | `150` | How many times it studies every sentence |
| `--hidden N` | `32` | Neurons in the hidden layer. More can learn more, and is slower |
| `--lr X` | `0.1` | Learning rate: how big each correction is |
| `--seed N` | `1` | Starting point for the random numbers. The same seed gives the same weights |

At the end of each model it prints a **recall** score. That is how often the network picks the right sentence when it only sees some of that sentence's words. It is measured on the training sentences themselves, so it shows that the network learned the text, not how it handles new questions.

<br/>

## Writing Training Data

Each `.txt` file in `server/data/` becomes one model. The file name is the model name.

```
An apple is sweet. A lemon is sour.
Paris is the capital of France. Tokyo is the capital of Japan.
```

Tips:
- **One fact per sentence.** An answer is a whole sentence, so keep each one short and complete.
- **Use the words people will ask with.** It matches words, not meaning. If you ask about a "fruit", the sentence needs the word "fruit".
- **Put different topics in different files.** Smaller models are quicker and less likely to give a wrong answer.
- **At least two sentences** per file. Up to a few hundred works well. Beyond that, training slows down.
- After changing a file, run `npm run train -- <name>` and reload the chat page.

<br/>

## How Training Works

1. **Clean the text.** Split it into sentences, lowercase everything, drop filler words (`the`, `is`, `of`...), and trim a plural `s`. Every distinct word goes into the **vocabulary** with a number.
2. **Build the network.** Words go in. A hidden layer of `tanh` neurons sits in the middle. The output has one score for each trained sentence, turned into probabilities with softmax. The weights start as small random numbers.
3. **Make practice questions.** Each sentence is its own right answer. Every round uses a random 60% of its words, so the network learns to recognise a sentence from a few words.
4. **Learn.** The network guesses, and the guess is compared with the right sentence. The error is passed backwards (backpropagation) and each weight that was used moves a little to reduce it. This repeats for every epoch, with smaller steps near the end.
5. **Check and save.** It tests itself and writes `server/weights/<name>.json`, which holds the weights, the vocabulary, the sentences, word importance and the recall score.

<br/>

## How Answering Works

1. The question gets the same cleaning as the training text.
2. **Overlap score.** Each word has a weight, and rare words count more. A sentence's overlap is the share of the question's total weight that it contains. Words the model has never seen count against a match.
3. **Network score.** The network gives every sentence a probability.
4. **Final score** = overlap + 0.5 × network probability.
5. Sentences with at least **50% overlap** and a score close to the best one are kept, up to two.
6. If none qualify, it says it hasn't learned that.

For example, `capital of Japan` has two words. "Tokyo is the capital of Japan" contains both, so it overlaps 100%. "Paris is the capital of France" contains only `capital`, a common word, so it scores about 40% and is dropped.

The 50% cutoff is `MIN_MATCH` in `server/model.js`. Lower it to get more answers, and more wrong ones.

<br/>

## The API

The server returns JSON, except for chat, which streams.

| Request | Description |
|---------|-------------|
| `GET /health` | `{"ok":true,"models":2}` |
| `GET /models` | List of models with `name`, `sentences`, `words`, `recall`, `trainedAt` |
| `POST /chat` | Body `{"message":"...","model":"facts"}`. Streams server-sent events |

`/chat` sends these events as they happen:

```
event: step     data: "Found 2 words the model knows: capital, japan"
event: token    data: "Tokyo "
event: done     data: {"confidence":100}
```

`step` events describe what the server did, `token` events are the answer word by word, and `done` carries the match percentage. Closing the connection stops the answer. Messages over 10 KB are rejected.

<br/>

## The Client

The client is a single page that you can serve from anywhere. It finds the server through `client/config.js`:

```js
window.APPLEE_API = 'http://localhost:3000';
```

`npm run client` builds that file from the `API_URL` environment variable, so you can point it elsewhere without editing:

```bash
API_URL=https://my-server.example.com npm run client
```

If you host the client as plain files, edit `config.js` instead.

The chat screen has a history sidebar, a model menu, a **Stop** button while it answers, and a **Thought for Ns** section that lists the steps. Chats are saved in your browser's local storage: they stay on that device and don't go to the server.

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

**Client:** serve the `client` folder as static files, or run `node serve.js` with `API_URL` set to your server's address. Set `CORS_ORIGIN` on the server to the client's address if you want to restrict who can call it.

Before you share a link:
- **Weights are files.** If you retrain, upload the new `server/weights/` files and redeploy. Most free hosts erase changes made while running.
- **There is no login and no rate limit.** Anyone with the link can ask questions, so don't train on private text and host it publicly.
- This has been run locally only. Docker and the hosting services above have **not** been tried.

<br/>

## Compared With a Real AI Model

| A real model (like Claude) | Applee |
|----------------------------|--------|
| Billions of weights, trained on huge amounts of text | A few thousand weights, trained on your text in seconds |
| Writes new sentences | Returns whole sentences from your training text |
| Understands related words and meaning | Matches the words you used (`fruit` will not find `apple`) |
| Reasons and uses tools | Matches and ranks |
| Learns from conversations only when retrained | The same. Add text, retrain |
| Can answer almost anything | Answers only what it was trained on, and says so otherwise |

Applee is for **learning how this works**: you can read all of it in an afternoon, change a number and watch the result change.

<br/>

## Where Things Are Stored

```
server/data/<name>.txt         your training text
server/weights/<name>.json     the trained model
client/config.js               where the client finds the server
```

Chat history lives in your browser (local storage), not in these folders.

<br/>

## Environment Variables

| Variable | Used by | Description |
|----------|---------|-------------|
| `PORT` | server, client | Port to listen on (server `3000`, client `5173`) |
| `HOST` | server, client | Address to listen on (default `127.0.0.1`, use `0.0.0.0` on a host) |
| `PACE_MS` | server | Pause between steps in milliseconds (default `300`, `0` for none) |
| `CORS_ORIGIN` | server | Which website may call the API (default `*`, any) |
| `API_URL` | client | Address of the server (default `http://localhost:3000`) |

<br/>

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `Cannot reach the server` in the chat | Start it with `npm run server`, or check that `client/config.js` or `API_URL` points to it |
| The model menu says `No trained model` | Run `npm run train`, then reload the page |
| `That model has no weights yet` | Run `npm run train -- <name>` |
| `I haven't learned that` | The question isn't covered by the training text. Add a sentence that uses the same words, and retrain |
| It returns the wrong sentence | Make the facts more specific, or raise `MIN_MATCH` in `server/model.js` |
| My new text doesn't show up | Retrain, then reload the page. The server picks up new weights by itself |
| `needs at least two sentences, skipped` | The `.txt` file has fewer than two sentences |
| `EADDRINUSE` / address already in use | Something else uses the port. Set `PORT=3001` (and `API_URL` for the client) |
| The page loads without styling | The first load needs internet for the Tailwind CDN |
| Works on your machine but not from another device | Set `HOST=0.0.0.0` on the server and use the computer's address in `API_URL` |
| `node: command not found` | Install Node.js 18 or newer |
