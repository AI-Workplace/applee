# The maths in Applee

Every formula below is implemented in the file named next to it.

## The network (`server/src/core/nn.js`)

V words, H hidden neurons, K answers. A question is a set of word ids (a vector `x` with a 1 for each word present).

```
a_j = b_j + Σ over words i in the question of W[i][j]        hidden input
h_j = tanh(a_j)                                               hidden output, between −1 and 1
z_k = c_k + Σ_j V[k][j] · h_j                                 one raw score per answer
p_k = e^(z_k) / Σ e^(z)                                       softmax: positive, adds up to 1
L   = −ln(p_t)                                                cross-entropy, t = the right answer
```

Because `x` is mostly zeros, the sum over words is just adding up a few rows of `W`.

## Learning (`nn.js`, `ml/trainer.js`)

Backpropagation applies the chain rule from the output backwards:

```
dz_k      = p_k − [k = t]            for softmax with cross-entropy the error is "said minus should have said"
dV[k][j]  = dz_k · h_j               dc_k = dz_k
dh_j      = Σ_k dz_k · V[k][j]
da_j      = (1 − h_j²) · dh_j        the slope of tanh is 1 − tanh²
dW[i][j]  = da_j  (only words in the question)      db_j = da_j
```

Gradient descent with weight decay λ and a learning rate that shrinks over training:

```
V ← V − lr·(dV + λV)      W ← W − lr·(dW + λW)      b ← b − lr·db      c ← c − lr·dc
lr_epoch = lr · (1 − 0.8 · epoch / epochs)
```

Training pairs are `(random 60% of a question's words, the answer's number)`. Every 5 epochs the model is tested on partial questions and the best weights are kept.

## Rare words matter more (`ml/engine.js`)

N answers, `df(w)` of them contain word *w*:

```
idf(w) = ln(1 + N / df(w))
```

## Coverage (`ml/engine.js`)

```
coverage(answer) = Σ idf(w) for question words found in the answer
                   ───────────────────────────────────────────────────────────────
                   Σ idf(w) for known question words + (unknown words) · UNKNOWN_WEIGHT · ln(1 + N)
```

For answers with several phrasings, the best phrasing is used. An answer needs coverage of at least `MIN_MATCH` (0.5).

## BM25 (`core/bm25.js`)

```
idf(q)       = ln(1 + (N − n_q + 0.5) / (n_q + 0.5))
score(D, Q)  = Σ over q in Q of  idf(q) · f(q,D)·(k1 + 1) / ( f(q,D) + k1·(1 − b + b·|D| / avgdl) )
```

`f(q,D)` is how often the word appears in the answer's text, `|D|` its length, `k1 = 1.2` and `b = 0.75`.

## Reciprocal rank fusion (`core/fusion.js`)

Each retriever ranks the answers (1 is best). The fused score of an answer is:

```
RRF(answer) = Σ over retrievers of 1 / (60 + rank_in_that_retriever)
```

Only positions are used, so scores on different scales can be combined.

## Typo fixing (`core/text.js`)

Levenshtein distance, the number of single-letter inserts, deletes and substitutions between two words:

```
d(i, j) = min( d(i−1, j) + 1,  d(i, j−1) + 1,  d(i−1, j−1) + [aᵢ ≠ bⱼ] )
```

A word of 4 or more letters not in the vocabulary is replaced by the closest known word within 1 edit (2 edits for words over 7 letters), unless that word is a prefix of it or it of the word.

## Evaluation metrics (`core/metrics.js`)

For each test question, `rank` is the position of the right answer (∞ if it is missing):

```
Recall@k = share of questions with rank ≤ k
MRR      = average of 1 / rank
```

## Automatic differentiation (`core/autograd.js`)

Each operation stores how to pass the gradient of its output, `ḡ = ∂L/∂output`, back to its inputs. `backward()` visits the operations in reverse order and adds these up, so a tensor used twice gets both contributions.

```
C = A + B            Ā += C̄              B̄ += C̄            (a repeated row sums its gradients)
C = A ⊙ B            Ā += C̄ ⊙ B          B̄ += C̄ ⊙ A
C = A · B            Ā += C̄ · Bᵀ         B̄ += Aᵀ · C̄
y = f(x)             x̄ += ȳ · f′(x)      tanh: 1 − y²       relu: [x > 0]
p = softmax(x)       x̄ += p ⊙ (p̄ − Σ p̄ ⊙ p)
L = cross-entropy    x̄ += (softmax(x) − onehot) / rows
rows picked by id    the gradient is added back to the row it came from
y = g·x̂ + b          x̂ = (x − μ) / s,  d = ȳ ⊙ g
  (layer norm)       x̄ += (d − mean(d) − x̂ · mean(d ⊙ x̂)) / s
```

**Checking it** (`core/gradcheck.js`): every number is nudged up and down by `h = 1e-5`, and the measured slope `(f(x+h) − f(x−h)) / 2h` is compared with the computed one. Run `npm run gradcheck`.

## The tiny transformer (`core/encoder.js`, not used by the server)

```
x_t        = token[id_t] + position[t]
attention  = softmax(x·Q (x·K)ᵀ / √d_head) · x·V        one per head, joined, then × O
y          = layernorm(x + attention)
x'         = layernorm(y + gelu(y·W1 + c1)·W2 + c2)
p          = softmax(mean_t(x'_t) · H + h)               one probability per answer
```

**Subwords** (`core/tokenizer.js`): byte-pair encoding, which starts from characters and repeatedly joins the most frequent neighbouring pair. **Adam** (`core/optim.js`) keeps running averages of each gradient and its square, and clips the total gradient length to 1.
