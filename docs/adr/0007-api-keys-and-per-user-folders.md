# ADR 0007: API keys and one folder per user

**Status:** accepted

**Context.** Several people, or several programs, need to use one server without seeing each other's data. Local use by one person should stay as easy as before. No runtime dependencies (ADR 0002).

**Decision.**
- Users are created on the command line. There is no sign-up over HTTP and there are no passwords.
- A key is 32 random bytes. Only its SHA-256 is stored.
- A user key manages that user's data. A model key can only chat with one deployed model.
- Each user has their own folder. Route handlers are given the caller's folders, and jobs carry an owner. Someone else's object is answered like a missing one.
- With no key, a request counts as the `local` user only if no user key exists, the server listens on a local address, the request names a local host, carries no `X-Forwarded-For`, and comes from no other website. `AUTH=required` turns this off.

**Consequences.**
- Built-in models remain public to anyone who can reach the server.
- Keys do not expire. Anyone who sees one can use it until it is revoked, so a shared server needs HTTPS in front.
- A reverse proxy that rewrites `Host` and sends no `X-Forwarded-For` would look local: set `AUTH=required` behind any proxy.
- All users share one training queue.
