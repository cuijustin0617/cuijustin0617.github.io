# Browser end-to-end tests

Run against the GitHub Pages build with a local stand-in for Supabase (no real project needed):

```bash
npm run build:pages
node tests/e2e/mock-supabase.mjs dist-pages 9000 &
node tests/e2e/sync.e2e.cjs /tmp/shots http://localhost:9000 path/to/wout-workouts.json
node tests/e2e/recap-goals.e2e.cjs http://localhost:9000 path/to/wout-workouts.json /tmp/shots
node tests/e2e/features.e2e.cjs http://localhost:9000 path/to/wout-workouts.json /tmp/shots [bento]
```

Both take an exported `wout-workouts.json` (yours stays local; never commit it). Requires Playwright.
