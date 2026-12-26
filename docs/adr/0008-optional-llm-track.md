# ADR 0008: An optional LLM track beside the core

**Status:** accepted

**Context.** The core trains a small network from scratch and retrieves answers you wrote
([ADR 0001](0001-retrieval-not-generation.md)), with no runtime dependencies
([ADR 0002](0002-zero-runtime-dependencies.md)). Fine-tuning an open language model needs
a pretrained model, several gigabytes of Python libraries and preferably a GPU.

**Decision.** Keep two tracks. The core stays as it is and remains the default. LLM work
lives only in `llm/`, in Python, with its own requirements. Nothing in the core imports it
or needs it installed. It uses QLoRA (4-bit weights, LoRA adapter) through PyTorch,
Transformers, PEFT and bitsandbytes, and saves only the adapter. No external AI service is
called: the base model is downloaded once and runs on your own machine. Model repositories
are not allowed to run their own code (`trust_remote_code` stays off).

**Consequences.**
- The core keeps its guarantees and installs as before.
- The LLM track can answer in new words, and can therefore invent facts. It must be
  labelled as such wherever it answers.
- Two languages and two sets of dependencies to keep current.
- It becomes a default for nothing until it is measured against the current system on
  held-out questions.
