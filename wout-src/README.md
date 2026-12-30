# Wout

A quiet, phone-first strength log. Expressive tonal UI (compact density) with a Glass floating bubble navigation, synced to your own server.

- **Workout** — active session with elapsed time, sets and volume; set rows with previous performance, ±5 lb steppers, reps and complete toggles; automatic rest timer; balance suggestions (muscle group first, 1–3 exercise choices) and "likely next" chips; repeat a past workout.
- **Progress** — Weight (log bodyweight, trend, entries) · Strength (community percentiles with the 5-anchor tier track, expandable source/clamping/estimate notes) · Muscles (front/back body map of weekly/monthly credited sets, due muscle) · Goals (up to 3 dated targets, measured history, targets and a dashed projection).
- **History** — sessions by month, expand, repeat, edit (name, date, sets, exercises), delete with undo.
- **Exercises** — 291-exercise catalog search, favorites/recent/frequent, availability, standards and 1RM trend per exercise.
- **Profile** — account, sync status, reference sex/bodyweight, rest-timer default, export/import `wout-workouts.json`, sign out.

## Run it

Requires Node.js ≥ 22.13 (uses the built-in `node:sqlite`).

```bash
npm install
npm run dev          # API on :8787 + Vite on :5173 → open http://localhost:5173
```

Production (one process serves the API and the built app):

```bash
npm run build
PORT=8787 WOUT_DB=./var/wout.db SECURE_COOKIES=1 npm start
```

Set `SECURE_COOKIES=1` whenever the app is served over HTTPS (it should be in production). Put it behind any HTTPS reverse proxy (Caddy, nginx, Fly.io, Render, a VPS). Back up the SQLite file in `WOUT_DB`.

```bash
npm test             # domain formulas (1RM, percentiles, CMU equivalence) + API (auth, sync, conflicts, origin checks)
npm run typecheck
```

## Architecture

```
shared/   Domain logic ported verbatim from the Wout transfer package (validation, 1RM, strength
          standards, muscle credit, suggestions, goals/projection). Used by client and server.
server/   Hono API on Node. SQLite via node:sqlite.
          users + auth_sessions (scrypt passwords, HTTP-only session cookie, sliding 60-day expiry)
          user_state(user_id, data, revision, updated_at) — identical to the original schema.
src/      React + Vite client. Local-first store: every change is written to localStorage
          (`set-pending-<userId>`) and synced with optimistic concurrency.
data/     Exercise catalog, standards, CMU calibration, provenance, JSON schema, MuscleMap paths.
```

### API

| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/signup` | `{name, email, password}` (≥ 8 chars) |
| POST | `/api/auth/login` | `{email, password}`; rate-limited |
| POST | `/api/auth/logout` | |
| GET | `/api/auth/me` | |
| GET | `/api/state` | `{state, revision, user}`; empty state for new accounts |
| PUT | `/api/state` | `{state, revision, expectedUserId}` → `{revision, conflict}`; 409 on stale revision |

Mutating requests must carry a same-host `Origin`. State is validated with the reference `validateState` and capped at 4 MB.

### Sync & conflicts

Edits apply instantly and are saved after ~0.6 s. Offline edits stay on the device and retry when the network or tab focus returns. If another device saved first (409), a banner offers **Use cloud** or **Keep this device**. The rest timer is device-local and is not part of the export.

## AI assistant (Claude, optional)

Off until connected. Until then, the ✦ button on the suggested workout copies your question plus
your recent workouts (no name or email) to paste into any AI chat.

How it connects: the browser never holds an API key. It sends chat messages to
`supabase/functions/ai`, a Supabase Edge Function that checks the user is signed in, then calls
the Claude API with the official Anthropic SDK (`claude-opus-5-5` by default, with server-side
refusal fallback) and returns the text.

1. Get a Claude API key at https://platform.claude.com (Settings → API keys).
2. Supabase dashboard → **Edge Functions → Deploy a new function → Via editor**: name it `ai`,
   paste `supabase/functions/ai/index.ts`, deploy. (CLI alternative: `supabase functions deploy ai`.)
3. **Edge Functions → Secrets**: add `ANTHROPIC_API_KEY`. Optional: `CLAUDE_MODEL`, `AI_EFFORT`
   (`low` | `medium` | `high`, default `medium`), `ALLOWED_ORIGIN`.
4. In `wout/config.min.js` add `ai: { endpoint: "supabase" },`.

Code: `src/lib/ai.ts` (client), `shared/ai-context.ts` (what gets sent), `src/components/AiSheet.tsx` (UI).
Requests are capped at 20 messages / 24k characters, and only signed-in users can call the function.

## Migrating your data

Sign in, open **Profile → Import workouts**, and choose the `wout-workouts.json` you exported from the original app. IDs, ordering and timestamps are preserved; all derived values are recomputed.

## Credits

Strength standards: Strength Level community data (see `data/provenance/`). CMU Chest Press is a bench-equivalent estimate, not population data. Body diagrams: [MuscleMap](https://github.com/melihcolpan/MuscleMap) by Melih Colpan, MIT (`data/MUSCLEMAP-LICENSE.md`).

## iPhone widget

Home Screen and Lock Screen widget, drawn by the free [Scriptable](https://apps.apple.com/app/scriptable/id1405459188) app.

- **Turn it on for the site (once):** run `supabase/widget.sql` in Supabase → SQL Editor. Until then, Profile › iPhone widget says it isn't switched on.
- **Each person:** Profile › iPhone widget → pick a style → Turn on → Copy my script → paste into Scriptable. No sign-in in the widget.
- **How it syncs:** after each save the app writes a small summary (`shared/widget-summary.ts`) to `wout_widgets`. The pasted script (`widget/loader.js`) holds a private read-only link to that summary and downloads the design (`widget/wout-widget.js`, published as `wout/widget.min.js`), so design changes need no re-pasting.
- **Looks:** `next`, `calendar`, `strength`, `minimal` × `glacier`, `violet`, `expressive` × `auto`, `light`, `dark`. Picked in Profile, or per widget in Scriptable's Parameter box (e.g. `calendar violet dark`).
- **Sizes:** small is the headline. Medium and large add the suggested workout, sets per group in 7 days, a 4-week calendar with sets per week, recent workouts, and the strength grid. A widget still showing a summary from an older app version falls back to what it has until Wout is opened.
- **Preview:** `src/lib/scriptable-preview.ts` runs the same widget code in the browser.
- **Tests:** `npm test` (includes the pasted script in a simulated Scriptable), `npm run test:sql` (access rules on a throwaway Postgres), `tests/e2e/widget.e2e.cjs`.

## Static files

`static/` holds icons, the manifest and a blank `config.min.js` (Vite's public folder; not named `public/` because the site's `.gitignore` skips that name). When deploying, keep the live `wout/config.min.js`.
