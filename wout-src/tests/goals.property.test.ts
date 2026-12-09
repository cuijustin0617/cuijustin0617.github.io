import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseById } from '../shared/catalog.ts';
import { analyzeTarget, removeTarget, repWeight, suggestLift, suggestNewGoals, targetsOf, upsertTarget, type Target } from '../shared/goals.ts';
import { realism, weeklyRate, bestToDate, LIFT_SCALE } from '../shared/goal-math.ts';
import { latestBodyweight } from '../shared/strength.ts';
import { localDate, validProgressSettings } from '../shared/progress-goals.ts';
import { emptyState, type Session, type WorkoutState } from '../shared/workout.ts';

const DAY = 86_400_000;
const NOW = Date.now();
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }
const LIFTS = ['bench-press', 'squat', 'machine-row', 'neutral-grip-pull-ups', 'incline-dumbbell-bench-press'];

function randomState(seed: number): WorkoutState {
  const r = rng(seed);
  const history: Session[] = [];
  let day = 120, w = 100 + Math.floor(r() * 20) * 5;
  const trend = (r() - 0.3) * 3; // lb per session; sometimes regressing
  for (let i = 0; day > 0; i++) {
    day -= 2 + Math.floor(r() * 6);
    if (day <= 0) break;
    w = Math.max(20, w + trend + (r() - 0.5) * 10);
    const at = NOW - day * DAY;
    history.push({ id: 's' + i, name: 'x', startedAt: at - 3600_000, finishedAt: at, exercises: LIFTS.filter(() => r() < 0.6).map((id, k) => ({
      id: `s${i}e${k}`, exerciseId: id, sets: [{ id: `s${i}e${k}a`, weight: id.includes('pull') ? Math.max(0, Math.round((w - 100) / 5) * 5) : Math.round(w / 5) * 5, reps: [3, 5, 5, 8, 10][Math.floor(r() * 5)], done: true }] })) });
  }
  return { ...emptyState(), profile: { sex: 'male', bodyweight: null }, bodyweights: [0, 30, 60, 90].map(d => ({ id: 'b' + d, weight: 170 + Math.round((r() - 0.5) * 10), recordedAt: NOW - d * DAY - 1000 })),
    history: history.sort((a, b) => b.finishedAt! - a.finishedAt!) };
}

test('property: lift suggestions are plate-rounded, at least one step up, and never rated unlikely', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const st = randomState(seed);
    for (const id of LIFTS) for (const reps of [1, 5, 8] as const) for (const weeks of [4, 8, 12]) {
      const date = localDate(NOW + weeks * 7 * DAY);
      const s = suggestLift(st, exerciseById, id, reps, date, NOW);
      if (!s || s.kind !== 'lift') continue;
      assert.equal(s.weight % 5, 0, 'multiple of 5');
      const a = analyzeTarget(st, exerciseById, s, NOW);
      const ex = exerciseById.get(id)!;
      const nowRep = repWeight(ex, a.current!, reps, latestBodyweight(st))!;
      assert.ok(s.weight >= nowRep + 5, `${id} ${s.weight} ≥ ${nowRep}+5`);
      const fallback = s.date === localDate(NOW + 26 * 7 * DAY);
      assert.ok(a.category === 'easy' || a.category === 'realistic' || fallback, `seed ${seed} ${id} ×${reps} ${weeks}wk: ${s.weight} rated ${a.category} (need ${a.need}, pace ${a.pace})`);
      assert.notEqual(a.category, 'reached');
    }
  }
});

test('property: realism is monotonic — a heavier target is never rated easier', () => {
  const order = { reached: 0, easy: 1, realistic: 2, stretch: 3, unlikely: 4 } as const;
  const r = rng(7);
  for (let i = 0; i < 5000; i++) {
    const current = 100 + r() * 200, weeks = 1 + r() * 20, rate = r() < 0.3 ? null : (r() - 0.3) * 6;
    const t1 = current + (r() - 0.2) * 60, t2 = t1 + r() * 40;
    const a = realism(current, t1, weeks, rate, 1, LIFT_SCALE).category, b = realism(current, t2, weeks, rate, 1, LIFT_SCALE).category;
    assert.ok(order[b] >= order[a], `${t1}->${a} vs ${t2}->${b}`);
    // more time never makes it harder
    const c = realism(current, t2, weeks + 4, rate, 1, LIFT_SCALE).category;
    assert.ok(order[c] <= order[b]);
  }
});

test('property: best-to-date is a running max and weekly rate of a flat series is ~0', () => {
  const pts = [5, 3, 8, 2, 9, 9, 1].map((v, i) => ({ at: i * DAY * 3, value: v }));
  assert.deepEqual(bestToDate(pts).map(p => p.value), [5, 5, 8, 8, 9, 9, 9]);
  const flat = Array.from({ length: 10 }, (_, i) => ({ at: NOW - i * 7 * DAY, value: 150 }));
  assert.ok(Math.abs(weeklyRate(flat, NOW)!) < 1e-9);
  const rising = Array.from({ length: 10 }, (_, i) => ({ at: NOW - i * 7 * DAY, value: 200 - i * 2 }));
  assert.ok(Math.abs(weeklyRate(rising, NOW)! - 2) < 1e-6);
  assert.equal(weeklyRate([{ at: NOW, value: 1 }], NOW), null);
});

test('property: random add / move / remove sequences keep goals valid (≤3 dates, no duplicates)', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed);
    let st: WorkoutState = randomState(seed);
    const pool: Target[] = [];
    for (let i = 0; i < 40; i++) {
      const date = localDate(NOW + (7 + Math.floor(r() * 5) * 14) * DAY);
      const op = r();
      const t: Target = r() < 0.2 ? { kind: 'bodyweight', date, weight: 150 + Math.floor(r() * 40) } : { kind: 'lift', date, exerciseId: LIFTS[Math.floor(r() * LIFTS.length)], weight: 50 + Math.floor(r() * 40) * 5, reps: ([1, 5, 8] as const)[Math.floor(r() * 3)] };
      try {
        if (op < 0.5) { st = upsertTarget(st, t); pool.push(t); }
        else if (op < 0.75 && targetsOf(st).length) { const from = targetsOf(st)[Math.floor(r() * targetsOf(st).length)]; st = upsertTarget(st, { ...from, date } as Target, from); }
        else if (targetsOf(st).length) st = removeTarget(st, targetsOf(st)[Math.floor(r() * targetsOf(st).length)]);
      } catch (e) {
        assert.match((e as Error).message, /up to 3 dates/);
      }
      assert.ok(validProgressSettings(st), `seed ${seed} step ${i}`);
      const goals = st.progressGoals ?? [];
      assert.ok(goals.length <= 3);
      assert.equal(new Set(goals.map(g => g.date)).size, goals.length);
      for (const g of goals) { assert.ok(g.bodyweight !== undefined || g.lifts.length > 0, 'no empty goals'); assert.equal(new Set(g.lifts.map(l => l.exerciseId)).size, g.lifts.length); }
    }
  }
});

test('goal end boundary uses the local calendar date: today is active, yesterday has ended', () => {
  const st = randomState(3);
  const today = localDate(NOW), yesterday = localDate(NOW - DAY);
  assert.equal(analyzeTarget(st, exerciseById, { kind: 'lift', date: today, exerciseId: 'bench-press', weight: 500, reps: 5 }, NOW).ended, false);
  assert.equal(analyzeTarget(st, exerciseById, { kind: 'lift', date: yesterday, exerciseId: 'bench-press', weight: 500, reps: 5 }, NOW).ended, true);
});

test('suggested new goals skip lifts that already have an active goal and need 3+ recent sessions', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const st0 = randomState(seed);
    const ideas = suggestNewGoals(st0, exerciseById, NOW, 5);
    for (const t of ideas) {
      if (t.kind !== 'lift') continue;
      const count = st0.history.filter(s => NOW - s.finishedAt! <= 90 * DAY && s.exercises.some(e => e.exerciseId === t.exerciseId)).length;
      assert.ok(count >= 3);
    }
    if (!ideas.length) continue;
    const first = ideas[0] as Extract<Target, { kind: 'lift' }>;
    const st1 = upsertTarget(st0, first);
    assert.ok(!suggestNewGoals(st1, exerciseById, NOW, 5).some(t => t.kind === 'lift' && t.exerciseId === first.exerciseId));
  }
});

import { placeTarget } from '../shared/goals.ts';
test('placeTarget reuses an existing date when all 3 are taken, keeping the target realistic', () => {
  for (let seed = 1; seed <= 60; seed++) {
    let st = randomState(seed);
    st = upsertTarget(st, { kind: 'bodyweight', date: localDate(NOW + 21 * DAY), weight: 170 });
    st = upsertTarget(st, { kind: 'bodyweight', date: localDate(NOW + 49 * DAY), weight: 168 });
    st = upsertTarget(st, { kind: 'bodyweight', date: localDate(NOW + 91 * DAY), weight: 166 });
    const want = suggestLift(st, exerciseById, 'bench-press', 5, localDate(NOW + 42 * DAY), NOW);
    if (!want) continue;
    const placed = placeTarget(st, exerciseById, want, undefined, NOW);
    assert.equal(placed.state.progressGoals!.length, 3);
    assert.ok([21, 49, 91].map(d => localDate(NOW + d * DAY)).includes(placed.target.date));
    const a = analyzeTarget(placed.state, exerciseById, placed.target, NOW);
    assert.ok(a.category === 'easy' || a.category === 'realistic', a.category);
  }
});

import { suggestionPaceCap } from '../shared/goals.ts';
import { goalEquivalent, goalTime, chartDay } from '../shared/progress-goals.ts';
test('property: suggestions never exceed the sustainable pace cap (beyond the one-plate minimum)', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const st = randomState(seed);
    for (const id of LIFTS) for (const reps of [1, 5, 8] as const) {
      const s = suggestLift(st, exerciseById, id, reps, localDate(NOW + 42 * DAY), NOW);
      if (!s || s.kind !== 'lift') continue;
      const ex = exerciseById.get(id)!, bw = latestBodyweight(st);
      const a = analyzeTarget(st, exerciseById, s, NOW);
      const weeks = (goalTime(s.date) - chartDay(NOW)) / (7 * DAY);
      const minStep = goalEquivalent({ exerciseId: id, weight: repWeight(ex, a.current!, reps, bw)! + 5, reps }, ex, bw)!;
      const cap = Math.max(minStep, a.current! + suggestionPaceCap(a.current! + (ex.category === 'Bodyweight' ? bw ?? 0 : 0)) * weeks * 1.2 + 1e-6);
      assert.ok(a.targetValue! <= cap, `seed ${seed} ${id} ×${reps}: target e1RM ${a.targetValue} > cap ${cap} (best ${a.current})`);
    }
  }
});
