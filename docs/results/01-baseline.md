# Baseline on unseen paraphrases and off-topic questions

Measured 2026-12-25 on Node 22.24.0, with the current model (`rrf3`, default settings, no feedback).
Reproduce: `npm run testset -- --split dev --seeds 5` and `npm run testset -- --split test --seeds 5`.

## What the server does

| Split | Paraphrases answered right | Answered wrong | Refused | Off-topic answered |
|-------|---------------------------|----------------|---------|--------------------|
| dev (tuning) | 12/70 (17%) | 1/70 | 57/70 (81%) | 18/40 (45%) |
| test (sealed) | 12/70 (17%) | 1/70 | 57/70 (81%) | 9/40 (23%) |

95% intervals: answered right 10-28% on both; off-topic answered 31-60% (dev) and 12-38% (test).
All 5 training seeds gave the same counts.

## Ranking without thresholds

| Method | dev R@1 | dev MRR | test R@1 | test MRR |
|--------|---------|---------|----------|----------|
| coverage | 0.59 | 0.69 | 0.73 | 0.83 |
| bm25 | 0.64 | 0.72 | 0.84 | 0.89 |
| dense | 0.67 | 0.74 | 0.83 | 0.89 |
| rrf3 (used) | 0.63 | 0.71 | 0.84 | 0.89 |

## What this says

- On the test split the right answer is ranked first for 84% of paraphrases, yet only 17% are answered right. Most of the loss is the decision to refuse (`MIN_MATCH` with `UNKNOWN_WEIGHT`), not the ranking.
- Off-topic questions that share words with an answer get through, such as "longest river in europe" (answered with the Nile).
- A new model therefore has to improve **when to answer**, not only which answer comes first.
- The methods differ by too little on this many questions to prefer one.

## How far to trust it

- One author (Claude) wrote all the questions, after reading the training data. They are not real user questions.
- The paraphrases deliberately use new words, so this is a stress test. It does not estimate how often real users are refused.
- The dev and test halves are not equally hard (compare ranking and off-topic). Compare models within a split, never across.
- The labels for `facts` were first written in the wrong order. This was found from the dev failures and fixed before any model change, so the numbers above use the corrected labels.

## Rules for the sealed test split

1. Tune thresholds and settings on dev only.
2. Score test only to decide whether a finished candidate replaces the default.
3. A candidate replaces the default only if, on test, it answers more paraphrases right and gives no more wrong answers, counting answered off-topic questions as wrong.

The older held-out split (`npm run eval`) is kept. It shares most words with the training questions, and ADRs 0004 and 0005 used it to choose the method and the unknown-word weight, so it is not an independent test.
