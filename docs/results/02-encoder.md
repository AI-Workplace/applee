# Tiny transformer compared with the current network and BM25

## Protocol (written before the sealed test set was scored)

- **Systems:** the current server (`rrf3` with a coverage cutoff), BM25, the current network, the tiny transformer, and a hybrid (`rrf3` with the transformer in the network's place).
- **Encoder settings** were chosen by ranking MRR on the dev paraphrases, mean of 3 seeds.
- **Cutoffs:** each system's cutoff is chosen on dev: most paraphrases right, with no more bad answers (wrong + off-topic answered) than the current system gives on dev.
- **Candidate:** only the system, other than the shipped one, with the most dev paraphrases right can replace the default.
- **Decision:** it replaces the default only if, on test, its mean over 5 seeds answers more paraphrases right and gives no more bad answers than the shipped system, and seed 1 (the seed that would be served) does too.

## Encoder settings tried (dev MRR, mean of 3 seeds)

| Layers | Vocabulary | Epochs | Other | MRR |
|--------|-----------|--------|-------|-----|
| 1 | 150 | 60 | | 0.580 |
| 1 | 150 | 150 | | 0.595 |
| 1 | 300 | 60 | | 0.510 |
| 1 | 300 | 150 | | 0.522 |
| 2 | 150 | 60 | | 0.590 |
| 2 | 150 | 150 | | 0.561 |
| 2 | 300 | 60 | | 0.472 |
| 2 | 300 | 150 | | 0.459 |
| 1 | 80 | 150 | | 0.594 |
| 1 | 150 | 150 | width 64 | 0.580 |
| 1 | 150 | 150 | keep 50% of words | 0.572 |
| 1 | 150 | 150 | keep 90% of words (chosen) | 0.598 |
| 1 | 150 | 150 | learning rate 0.015 | 0.569 |
| 1 | 150 | 150 | 4 heads | 0.589 |

Defaults otherwise: width 32, 2 heads, keep 70%, learning rate 0.005, batch 8.

## Results

Measured 2026-12-26 on Node 22.24.0. Reproduce: `npm run compare -- --split dev` and `npm run compare -- --split test`.
Counts are means over 5 seeds. "Bad" is wrong answers plus off-topic questions that got an answer.

| System | Cutoff | dev right | dev bad | test right | test wrong | test off-topic | test bad |
|--------|--------|-----------|---------|------------|------------|----------------|----------|
| current (shipped) | 0.500 | 12/70 | 19 | 12/70 | 1/70 | 9/40 | 10 |
| BM25 | 3.457 | 30/70 | 19 | 43/70 | 4/70 | 10/40 | 14 |
| current network | 0.813 | 38.8/70 | 19 | 52.4/70 | 0.8/70 | 16.4/40 | 17.2 |
| transformer | 0.934 | 15.6/70 | 18.6 | 15.2/70 | 5.6/70 | 9.8/40 | 15.4 |
| hybrid | 0.500 | 12/70 | 19 | 12/70 | 1/70 | 9/40 | 10 |

The candidate (current network with a probability cutoff), seed 1 alone on test: 52 right, 1 wrong, 16 off-topic answered.

| Ranking only (R@1 / MRR) | held-out phrasings | messy | test paraphrases | ms per question |
|--------------------------|--------------------|-------|------------------|-----------------|
| current | 1.00 / 1.00 | 0.81 / 0.86 | 0.84 / 0.89 | 0.039 |
| BM25 | 1.00 / 1.00 | 0.80 / 0.85 | 0.84 / 0.89 | 0.008 |
| current network | 0.96 / 0.98 | 0.82 / 0.86 | 0.85 / 0.89 | 0.033 |
| transformer | 0.93 / 0.96 | 0.76 / 0.82 | 0.46 / 0.62 | 0.311 |
| hybrid | 1.00 / 1.00 | 0.80 / 0.85 | 0.75 / 0.84 | 0.363 |

Messy and held-out numbers pool all three models, so they differ from the geography-only table of `npm run eval`.

## Decision

**The default does not change.** The candidate answers many more paraphrases right (52.4 against 12) but gives more bad answers (17.2 against 10), which breaks the rule.

- The transformer is worse than the current network and BM25 at ranking unseen wording, and about 9 times slower than the network. It is not used by the server.
- A likely reason: it has only the training questions to learn from, so it knows nothing about words or meanings outside them. This was not tested separately.
- The cutoff matters more than the model here. A probability cutoff on the network is a real trade: far more answers, more off-topic answers.

## Limits

- All questions were written by one author (see 01-baseline.md), and the sets are small.
- The sealed test set has now scored five systems. A further attempt that reacts to these numbers needs fresh questions.
- The probability and BM25 cutoffs depend on how many answers a model has, so they may not carry over to other data.
