# ADR 0001: Retrieve answers instead of generating them

**Status:** accepted

**Context.** The goal is a system you can train on a few paragraphs in seconds, and whose every decision you can explain. A model that writes new sentences needs far more data and compute than that, and its mistakes are hard to inspect.

**Decision.** Treat each fact or question and answer pair as an *item*. Training teaches the system which item a question points to, and answering means picking the best item, or none.

**Consequences.**
- Answers are always text you supplied, so it cannot invent facts.
- It can say "I haven't learned that", which a generator rarely does.
- Every step can be shown to the user ("Thought for 1s").
- It cannot combine facts or answer questions in new words. That is a deliberate limit, and the README says so.
