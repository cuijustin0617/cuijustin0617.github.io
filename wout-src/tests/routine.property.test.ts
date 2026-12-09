/**
 * Suggested routine + new-feature tests: randomized histories checked against the rules the
 * routine promises (recent exercises only, usual shape, balance order, no leakage), plus notes,
 * custom exercises and the grid's record-age label.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, exerciseById, setCustomExercises } from '../shared/catalog.ts';
import { suggestRoutine, startRoutine, ROUTINE_WINDOW_DAYS } from '../shared/routine.ts';
import { bigGroupOf, rankBigGroups } from '../shared/big-groups.ts';
import { exerciseMuscles } from '../shared/training-progress.ts';
import { routineMessages, trainingBrief } from '../shared/ai-context.ts';
import { validateState, emptyState, type Session, type WorkoutState } from '../shared/workout.ts';
import { toExercise, type CustomExercise } from '../shared/custom-exercises.ts';
import { buildRecap } from '../shared/records.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9, 18);
const POOL = ['bench-press', 'squat', 'incline-bench-press', 'dips', 'lat-pulldown', 'neutral-grip-pull-ups', 'machine-row', 'seated-cable-row',
  'romanian-deadlift', 'seated-leg-curl', 'dumbbell-bulgarian-split-squat', 'dumbbell-shoulder-press', 'dumbbell-lateral-raise', 'barbell-curl', 'triceps-pushdown']
  .filter(id => exerciseById.has(id));
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

function randomState(seed: number): WorkoutState {
  const r = rng(seed);
  const sessions: Session[] = [];
  let day = 1 + Math.floor(r() * 150);
  const n = 1 + Math.floor(r() * 25);
  for (let i = 0; i < n; i++) {
    const at = NOW - day * DAY;
    const ids = [...POOL].sort(() => r() - 0.5).slice(0, 1 + Math.floor(r() * 6));
    sessions.push({
      id: `s${seed}-${i}`, name: 'Freestyle workout', startedAt: at - 3600_000, finishedAt: at,
      exercises: ids.map((id, k) => ({ id: `e${i}-${k}`, exerciseId: id, sets: Array.from({ length: 1 + Math.floor(r() * 5) }, (_, j) => ({
        id: `x${i}-${k}-${j}`, weight: 5 * Math.floor(r() * 50), reps: Math.floor(r() * 12), done: r() > 0.15,
      })).map(x => ({ ...x, done: x.done && x.reps >= 1 })) })),
    });
    day += 1 + Math.floor(r() * 12);
  }
  // Sometimes a future-dated workout (must be ignored) and an active workout (must be ignored).
  if (r() < 0.3) sessions.push({ id: `future${seed}`, name: 'x', startedAt: NOW + 5 * DAY, finishedAt: NOW + 5 * DAY + 1, exercises: [{ id: 'f', exerciseId: 'barbell-curl', sets: [{ id: 'f1', weight: 999, reps: 5, done: true }] }] });
  const state: WorkoutState = { ...emptyState(), history: sessions.sort((a, b) => b.finishedAt! - a.finishedAt!) };
  if (r() < 0.3) state.active = { id: 'act', name: 'x', startedAt: NOW, exercises: [{ id: 'a', exerciseId: 'triceps-pushdown', sets: [{ id: 'a1', weight: 50, reps: 10, done: true }] }] };
  return state;
}

/** Independent re-derivation of what's eligible. */
function doneSessions(state: WorkoutState) {
  return state.history.filter(s => s.id !== state.active?.id && (s.finishedAt ?? s.startedAt) <= NOW)
    .map(s => ({ at: s.finishedAt ?? s.startedAt, ex: s.exercises.map(e => ({ id: e.exerciseId, sets: e.sets.filter(x => x.done && x.reps >= 1) })).filter(e => e.sets.length) }))
    .filter(s => s.ex.length).sort((a, b) => b.at - a.at);
}

test('routine: randomized invariants over 600 histories', () => {
  let checked = 0, nulls = 0;
  for (let seed = 1; seed <= 600; seed++) {
    const state = randomState(seed);
    const sessions = doneSessions(state);
    for (const variant of [0, 1, 2, 5]) {
      const r = suggestRoutine(state, catalog, NOW, variant);
      let window = ROUTINE_WINDOW_DAYS;
      let recent = sessions.filter(s => s.at >= NOW - window * DAY);
      if (recent.length < 2) { window = 120; recent = sessions.filter(s => s.at >= NOW - window * DAY); }
      if (!recent.length) { assert.equal(r, null, `seed ${seed}: expected no routine`); nulls++; continue; }
      assert.ok(r, `seed ${seed}: expected a routine`);
      assert.equal(r.windowDays, window);
      const eligible = new Set(recent.flatMap(s => s.ex.map(e => e.id)));
      const ids = r.items.map(i => i.exercise.id);
      // 1. Only exercises done (with a real set) inside the window; never future/active-only ones; no duplicates.
      for (const id of ids) assert.ok(eligible.has(id), `seed ${seed}: ${id} not done in last ${window}d`);
      assert.equal(new Set(ids).size, ids.length, `seed ${seed}: duplicate exercise`);
      // 2. Usual shape: exercise count = median of the last 8 (capped by what's available).
      const sample = recent.slice(0, 8);
      const usualEx = Math.max(1, Math.round(median(sample.map(s => s.ex.length))));
      const usualSets = Math.max(1, Math.round(median(sample.map(s => s.ex.reduce((n, e) => n + e.sets.length, 0)))));
      assert.equal(r.usual.exercises, usualEx); assert.equal(r.usual.sets, usualSets);
      // Big groups never chosen must not appear, so the eligible pool can be smaller than usual.
      assert.ok(ids.length <= Math.min(usualEx, eligible.size), `seed ${seed}: too many exercises`);
      // 3. Sets: 1–6 each; total equals usual when achievable.
      const total = r.items.reduce((n, i) => n + i.sets.length, 0);
      assert.equal(total, r.totals.sets);
      for (const i of r.items) assert.ok(i.sets.length >= 1 && i.sets.length <= 6);
      if (usualSets >= ids.length && usualSets <= ids.length * 6) assert.equal(total, usualSets, `seed ${seed}: sets ${total} vs usual ${usualSets}`);
      // 4. Balance: the first focus group is the longest-ago big group that has a recent exercise.
      const ranking = rankBigGroups({ ...state, active: null }, catalog, NOW);
      const groupsAvailable = new Set([...eligible].map(id => bigGroupOf(exerciseById.get(id)!)).filter(Boolean));
      const firstAvail = ranking.find(g => groupsAvailable.has(g.id));
      if (firstAvail && r.focus.length) assert.equal(r.focus[0].id, firstAvail.id, `seed ${seed}: focus should start with ${firstAvail.id}`);
      // Big-group exercises only from focus groups; focus groups appear in ranking order.
      const focus = new Set(r.focus.map(f => f.id));
      for (const it of r.items) if (it.group) assert.ok(focus.has(it.group), `seed ${seed}: ${it.exercise.id} from a non-focus group`);
      const idx = r.focus.map(f => ranking.findIndex(g => g.id === f.id));
      assert.deepEqual(idx, [...idx].sort((a, b) => a - b));
      // 5. Prefill comes from the most recent workout that had the exercise.
      for (const it of r.items) {
        const last = recent.find(s => s.ex.some(e => e.id === it.exercise.id))!;
        const prev = last.ex.filter(e => e.id === it.exercise.id).flatMap(e => e.sets);
        it.sets.forEach((s, k) => { const p = prev[k] ?? prev.at(-1)!; assert.deepEqual(s, { weight: p.weight, reps: p.reps }); });
      }
      // 6. Volume total is exact.
      assert.equal(r.totals.volume, r.items.reduce((n, i) => n + i.sets.reduce((v, s) => v + s.weight * s.reps, 0), 0));
      checked++;
    }
    // Deterministic.
    assert.deepEqual(suggestRoutine(state, catalog, NOW, 0), suggestRoutine(state, catalog, NOW, 0));
    // Variant 0 is the closest-volume plan among the go-to choices (shuffle never beats it by >15%).
    const v0 = suggestRoutine(state, catalog, NOW, 0), v1 = suggestRoutine(state, catalog, NOW, 1);
    if (v0 && v1 && v0.usual.volume > 0) {
      const off = (x: typeof v0) => Math.abs(x.totals.volume - x.usual.volume) / x.usual.volume;
      assert.ok(off(v0) <= off(v1) + 0.15 * v0.items.length + 1e-9);
    }
  }
  assert.ok(checked > 1500, `only ${checked} routines checked`); assert.ok(nulls < checked);
});

test('routine: startRoutine prefills an active workout without marking sets done', () => {
  const state = randomState(7);
  assert.ok(validateState(state), 'fixture valid');
  const r = suggestRoutine(state, catalog, NOW)!;
  const next = startRoutine({ ...state, active: null }, r, NOW);
  assert.ok(validateState(next));
  assert.equal(next.active!.exercises.length, r.items.length);
  assert.ok(next.active!.exercises.every(e => e.sets.every(s => !s.done)));
  assert.deepEqual(next.active!.exercises.map(e => e.sets.map(s => [s.weight, s.reps])), r.items.map(i => i.sets.map(s => [s.weight, s.reps])));
  assert.throws(() => startRoutine({ ...state, active: next.active }, r, NOW));
});

test('routine: none without history; old-only history uses the 120-day fallback', () => {
  assert.equal(suggestRoutine(emptyState(), catalog, NOW), null);
  const old: Session = { id: 'o', name: 'x', startedAt: NOW - 100 * DAY, finishedAt: NOW - 100 * DAY, exercises: [{ id: 'e', exerciseId: 'squat', sets: [{ id: 's', weight: 135, reps: 5, done: true }] }] };
  const r = suggestRoutine({ ...emptyState(), history: [old] }, catalog, NOW)!;
  assert.equal(r.windowDays, 120); assert.equal(r.items[0].exercise.id, 'squat');
  const ancient = { ...old, startedAt: NOW - 200 * DAY, finishedAt: NOW - 200 * DAY };
  assert.equal(suggestRoutine({ ...emptyState(), history: [ancient] }, catalog, NOW), null);
});

test('AI context: contains workouts and plan, never account details', () => {
  const state = randomState(11);
  const r = suggestRoutine(state, catalog, NOW)!;
  const msgs = routineMessages(state, catalog, r, 'Is this good?', NOW);
  const text = msgs.map(m => m.content).join('\n');
  assert.match(text, /Recent workouts/); assert.match(text, /Suggested workout/); assert.match(text, /Question: Is this good\?/);
  assert.doesNotMatch(text, /@|email/i);
  assert.ok(text.length < 24_000);
  assert.doesNotMatch(trainingBrief(state, catalog, NOW), /999×5/, 'future-dated workout leaked into AI context');
});

test('notes: validated, optional, bounded', () => {
  const base = randomState(3);
  const withNote = { ...base, history: base.history.map((s, i) => (i === 0 ? { ...s, note: 'Felt strong. Left shoulder tight.' } : s)) };
  assert.ok(validateState(withNote));
  assert.ok(!validateState({ ...base, history: base.history.map((s, i) => (i === 0 ? { ...s, note: 'x'.repeat(2001) } : s)) }));
  assert.ok(!validateState({ ...base, history: base.history.map((s, i) => (i === 0 ? { ...s, note: 42 } : s)) }));
});

test('custom exercises: validated, registered, and counted in muscles, big groups and records', () => {
  const custom: CustomExercise = { id: 'custom-landmine-press', name: 'Landmine Press', category: 'Barbell', bodypart: 'Shoulders', primary: ['deltoids'] as any, secondary: ['triceps'] as any, bigGroup: 'none' } as CustomExercise;
  const row: CustomExercise = { id: 'custom-seal-row', name: 'Seal Row', category: 'Barbell', bodypart: 'Back', primary: ['upper-back'] as any, secondary: [], bigGroup: 'auto' } as CustomExercise;
  const state: WorkoutState = { ...emptyState(), customExercises: [custom, row] };
  assert.ok(validateState(state), 'valid custom exercises');
  assert.ok(!validateState({ ...state, customExercises: [{ ...custom, primary: [] }] }), 'needs a primary muscle');
  assert.ok(!validateState({ ...state, customExercises: [custom, { ...custom }] }), 'duplicate ids rejected');
  setCustomExercises(state.customExercises);
  try {
    assert.equal(exerciseById.get('custom-seal-row')?.name, 'Seal Row');
    assert.ok(catalog.some(e => e.id === 'custom-landmine-press'));
    assert.equal(bigGroupOf(toExercise(row)), 'horizontal-back', 'auto infers from name');
    assert.equal(bigGroupOf(toExercise(custom)), null);
    const m = exerciseMuscles(exerciseById.get('custom-landmine-press')!);
    assert.ok(JSON.stringify(m).includes('deltoids'));
    const at = NOW - DAY;
    const sessions: Session[] = [0, 1, 2].map(k => ({ id: `c${k}`, name: 'x', startedAt: at - (3 - k) * 3 * DAY, finishedAt: at - (3 - k) * 3 * DAY,
      exercises: [{ id: `e${k}`, exerciseId: 'custom-seal-row', sets: [{ id: `s${k}`, weight: 100 + 10 * k, reps: 8, done: true }] }] }));
    const st = { ...state, history: sessions.reverse() };
    assert.ok(validateState(st));
    const recap = buildRecap(st, exerciseById, 'c2');
    assert.ok(recap.some(c => c.kind !== 'summary'), 'custom exercise produces record cards');
    const r = suggestRoutine(st, catalog, NOW)!;
    assert.equal(r.items[0].exercise.id, 'custom-seal-row');
  } finally { setCustomExercises([]); }
  assert.ok(!exerciseById.has('custom-seal-row'), 'unregistered after reset');
});
