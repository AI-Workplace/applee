# ADR 0004: Rank with three retrievers, chosen by measurement

**Status:** accepted

**Context.** There are three ways to score how well an answer fits a question: **coverage** (the share of the question's rare-word weight found in the answer), **BM25** (the standard keyword ranking) and **dense** (the trained network). They can be combined by adding scores, or with reciprocal rank fusion (RRF), which uses only each item's position.

**Evaluation.** `npm run eval` trains on the `geography` data (24 answers, 3 phrasings each) with the last phrasing of each answer held out, then ranks the held-out questions, and also 240 messy versions of the training questions (words dropped, one typo). MRR is the mean of 1 / (position of the right answer).

| Method | Held-out MRR | Messy MRR |
|--------|--------------|-----------|
| coverage | 1.00 | 0.82 |
| bm25 | 1.00 | 0.83 |
| dense (network alone) | 0.98 | 0.83 |
| weighted (coverage + 0.5 × dense) | 0.98 | 0.83 |
| rrf (bm25 + dense) | 0.98 | 0.83 |
| **rrf3 (coverage + bm25 + dense)** | **1.00** | **0.83** |

**Decision.** Use `rrf3`. It ties for best on both sets and does not depend on the scale of any single score. The first version used the weighted sum, which the data showed was slightly worse on unseen phrasings.

**Consequences.**
- The test set is small (24 held-out questions, so one question is worth about 0.04). The evidence supports "no worse than the alternatives", not "clearly better".
- On this data the network alone matches the keyword scorers. It earns its place by being a learned, trainable component, and the evaluation will show if it starts to matter on larger data.
- A quality gate (`test/quality.test.js`) fails if held-out MRR drops below 0.95.
- The method can be changed by editing `DEFAULT_METHOD`, and `npm run eval` will say whether the change helped.
