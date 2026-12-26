# ADR 0005: Words the model has never seen count against a match

**Status:** accepted

**Context.** Whether to answer is decided by coverage: the share of the question's weight found in an answer, with a minimum of 50%. A word the model has never seen cannot match anything. If it were ignored, "capital of Narnia" would look like "capital of", and the system would confidently answer with a real capital.

**Decision.** Unknown words add weight to the question's total (`UNKNOWN_WEIGHT = 1`, a typical rare word) but never match, so they pull coverage down.

**Evaluation.** `UNKNOWN_WEIGHT` was swept on the geography held-out questions:

| Weight | Held-out answered correctly | Answered wrongly | Off-topic answered (of 7) |
|--------|-----------------------------|------------------|---------------------------|
| 1.0 | 83% | 0% | 1 |
| 0.5 | 96% | 0% | 2 |

At 0.5 more rephrasings are answered, but "capital of Narnia" would also be answered on the `facts` model (coverage 55%, above the 50% bar), which is exactly the kind of confident wrong answer to avoid.

**Decision (final).** Keep 1.0. Precision comes first: a refusal is cheaper than a wrong answer.

**Consequences.**
- About 1 in 6 reasonable rephrasings that use words absent from the training text is refused. The intended fix is cheap and visible: add another `Q:` line with that wording, then retrain.
- Hard cases still slip through when a question shares nearly all its words with a real one. "Tallest mountain on Mars" is answered with the Everest sentence. Word matching cannot tell the difference, and the evaluation reports the off-topic count so this stays visible.
- A guard stops the typo fixer from "correcting" a real word into a prefix of itself. Before it, "seat" became "sea" and broke the match for "Japan seat of government". `core.test.js` covers it.
