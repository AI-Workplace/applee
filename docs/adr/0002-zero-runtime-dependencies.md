# ADR 0002: No runtime dependencies

**Status:** accepted

**Context.** This project is meant to be read, taught and run by people who are new to the topic. Every dependency is more to install, update, audit and explain.

**Decision.** The server and client use only what ships with Node 18 or newer. Styling is pre-built into `client/tailwind.css` and fonts are bundled, so the page works offline. Tools used only by developers (ESLint, TypeScript) are `devDependencies`.

**Consequences.**
- `npm run dev` works with no `npm install`, and there is no supply-chain surface in production.
- We wrote a small router, rate limiter, logger and metrics registry ourselves. They are covered by tests, but a larger service should use mature libraries instead.
- Rebuilding the stylesheet (`npm run css`) needs internet access.
