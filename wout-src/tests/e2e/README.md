# Browser end-to-end tests

Run against the GitHub Pages build with a local stand-in for Supabase (no real project needed):

```bash
npm run build:pages
node tests/e2e/mock-supabase.mjs dist-pages 9000 &
node tests/e2e/sync.e2e.cjs /tmp/shots http://localhost:9000 path/to/wout-workouts.json
node tests/e2e/recap-goals.e2e.cjs http://localhost:9000 path/to/wout-workouts.json /tmp/shots
node tests/e2e/features.e2e.cjs http://localhost:9000 path/to/wout-workouts.json /tmp/shots [bento]
# AI coach: start a second mock with the stand-in AI endpoint
MOCK_AI=1 node tests/e2e/mock-supabase.mjs dist-pages 9001 &
node tests/e2e/coach.e2e.cjs http://localhost:9001 path/to/wout-workouts.json /tmp/shots [bento] [dark]
# Past workout, assisted pull-ups, import from notes (needs any photo of notes; stays local)
node tests/e2e/import.e2e.cjs http://localhost:9001 path/to/wout-workouts.json /tmp/shots path/to/notes.jpg [bento]
```

Both take an exported `wout-workouts.json` (yours stays local; never commit it). Requires Playwright.

The widget suite works with any export, or with made-up data from `tests/sample-state.ts`:

```bash
node tests/e2e/widget.e2e.cjs http://localhost:9000 path/to/wout-workouts.json /tmp/shots [glacier|violet|expressive] [dark]
```

Some checks in the older suites count things known only for the original 10-workout export.
