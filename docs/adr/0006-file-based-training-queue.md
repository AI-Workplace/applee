# ADR 0006: Train in separate processes, with a queue kept in files

**Status:** accepted

**Context.** Training from the browser must not freeze the chat, must be cancellable, and must survive a crash. ADR 0002 rules out a queue library or database service, and Node 18 has no built-in database.

**Decision.** Each job is one JSON file, written by renaming a temporary file. One job runs at a time in its own process. The worker only writes its own progress and output files, and the server alone publishes a finished model. A worker that dies is retried, up to three attempts. Input the trainer rejects is not retried.

**Consequences.**
- Cancelling is killing a process, and a training crash cannot take the server down.
- After a server crash, running jobs are queued again from the start. There are no checkpoints.
- A worker left behind by a crashed server notices at its next epoch and exits. It cannot publish anything.
- Only one server may use a data folder. Several servers would need a real queue and database.
- There is no login yet, so the routes are off unless `PLATFORM=1`, accept only the chat screen's origin, and check the `Host` header on a local address.
