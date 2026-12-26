# ADR 0003: Stream answers with server-sent events

**Status:** accepted

**Context.** The chat shows the steps it took and then the answer as it arrives. The data only flows from server to browser.

**Decision.** `POST /v1/chat` replies with `text/event-stream` and three event types (`step`, `token`, `done`). `?stream=0` returns the same result as one JSON object for scripts and tests.

**Consequences.**
- It is plain HTTP, so it works with `fetch`, CORS, proxies and `curl` without extra libraries.
- Closing the connection cancels the work on the server.
- A WebSocket would only be needed if the browser had to send data mid-answer, which it does not.
- The pause between steps (`PACE_MS`, 300 ms) exists only so people can read them, and can be set to 0.
