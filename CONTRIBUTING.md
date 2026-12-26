# Contributing

```bash
npm run check        # lint, type check and tests (after: npm install)
npm test             # tests only, no install needed
npm run eval         # does a change to the model help or hurt?
```

- **Changing how answers are chosen?** Run `npm run eval` before and after, and put the numbers in the pull request. `test/quality.test.js` must still pass.
- **Comparing models?** Tune with `npm run testset` (dev split). The test split is sealed: the rules are in `docs/results/01-baseline.md`.
- **Making a design decision?** Add a short record to `docs/adr/` with the context, the options you measured and what you chose.
- **Changing the API?** Update `docs/openapi.yaml`. A test fails if a documented route does not exist.
- **Changing the client's CSS classes?** Run `npm run css` to rebuild `client/tailwind.css`.
- Keep layers one-way: `core` imports nothing, `ml` imports `core`, and nothing imports `http`.
