import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseById } from '../shared/catalog.ts';
import { buildRecap, type RecapCard } from '../shared/records.ts';
import { oneRepMax } from '../shared/strength.ts';
import { emptyState, type Session, type WorkoutState } from '../shared/workout.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9, 18);
let n = 0;
const session = (daysAgo: number, ex: [string, [number, number][]][]): Session => {
  const at = NOW - daysAgo * DAY, id = 's' + (++n);
  return { id, name: 'Freestyle workout', startedAt: at - 3600_000, finishedAt: at,
    exercises: ex.map(([exerciseId, sets], i) => ({ id: id + 'e' + i, exerciseId, sets: sets.map(([weight, reps], j) => ({ id: `${id}-${i}-${j}`, weight, reps, done: true, completedAt: at - 60_000 })) })) };
};
const state = (sessions: Session[]): WorkoutState => ({ ...emptyState(), profile: { sex: 'male', bodyweight: 180 },
  bodyweights: [{ id: 'bw', weight: 180, recordedAt: NOW - 400 * DAY }], history: [...sessions].sort((a, b) => b.finishedAt! - a.finishedAt!) });
const kinds = (cards: RecapCard[]) => cards.map(c => c.kind);
const find = <K extends RecapCard['kind']>(cards: RecapCard[], k: K) => cards.filter(c => c.kind === k) as Extract<RecapCard, { kind: K }>[];

test('first time doing an exercise is NEW, not a record', () => {
  const s = session(0, [['bench-press', [[135, 5]]]]);
  const cards = buildRecap(state([s]), exerciseById, s.id);
  assert.deepEqual(kinds(cards), ['summary']);
  assert.equal(find(cards, 'summary')[0].rows[0].badge, 'NEW');
  assert.equal(find(cards, 'summary')[0].records, 0);
});

test('heaviest weight and best e1RM are separate records, judged only against earlier workouts', () => {
  const a = session(10, [['bench-press', [[150, 5]]]]);
  const b = session(5, [['bench-press', [[155, 3]]]]);    // heavier, but lower e1RM than 150×5
  const c = session(0, [['bench-press', [[145, 10]]]]);   // lighter, but best e1RM (Epley 193 > Brzycki 169)
  const st = state([a, b, c]);
  const rb = buildRecap(st, exerciseById, b.id);
  assert.equal(find(rb, 'heaviest').length, 1);
  assert.equal(find(rb, 'e1rm').length, 0);
  const rc = buildRecap(st, exerciseById, c.id);
  assert.equal(find(rc, 'heaviest').length, 0);
  const e = find(rc, 'e1rm')[0];
  assert.ok(Math.abs(e.value - oneRepMax(145, 10)!) < 1e-9 && Math.abs(e.previous - oneRepMax(150, 5)!) < 1e-9);
  // Recapping the older workout later ignores the newer one.
  assert.equal(find(buildRecap(st, exerciseById, a.id), 'heaviest').length, 0);
});

test('exercise volume: needs 2 earlier appearances and compares only the last 10', () => {
  const big = session(200, [['squat', [[300, 10], [300, 10], [300, 10], [300, 10]]]]); // old all-time best
  const mids = Array.from({ length: 10 }, (_, i) => session(100 - i * 5, [['squat', [[200, 5], [200, 5]]]]));
  const today = session(0, [['squat', [[200, 5], [200, 5], [200, 5]]]]);
  const v = find(buildRecap(state([big, ...mids, today]), exerciseById, today.id), 'exVolume')[0];
  assert.ok(v && v.window === 10 && !v.allTime && v.previousBest === 2000);
  const one = session(3, [['squat', [[100, 5]]]]), two = session(0, [['squat', [[100, 5], [100, 5]]]]);
  assert.equal(find(buildRecap(state([one, two]), exerciseById, two.id), 'exVolume').length, 0);
});

test('percentile jump uses best-to-date at the earlier date, never a single weak day', () => {
  const strong = session(60, [['bench-press', [[200, 1]]]]);
  const weak = session(30, [['bench-press', [[150, 1]]]]);
  const today = session(0, [['bench-press', [[205, 1]]]]);
  const cards = buildRecap(state([strong, weak, today]), exerciseById, today.id);
  assert.equal(find(cards, 'jump').length, 0, 'a 5 lb gain over the real best is not a big jump');
  const early = session(45, [['bench-press', [[150, 1]]]]);
  const now2 = session(0, [['bench-press', [[200, 1]]]]);
  const j = find(buildRecap(state([early, now2]), exerciseById, now2.id), 'jump')[0];
  assert.ok(j && j.days === 30 && j.toPct - j.fromPct >= 5);
});

test('level up when an e1RM crosses a tier at the same reference bodyweight', () => {
  const a = session(20, [['bench-press', [[205, 1]]]]);  // 180 lb anchors: 127,169,220,277,339 → Novice
  const b = session(0, [['bench-press', [[225, 1]]]]);   // → Intermediate
  const l = find(buildRecap(state([a, b]), exerciseById, b.id), 'levelup')[0];
  assert.ok(l && l.from === 'Novice' && l.to === 'Intermediate' && l.next?.level === 'Advanced');
});

test('consistency shows with 4 workouts in 14 days, not with 2', () => {
  const few = [session(9, [['squat', [[100, 5]]]]), session(0, [['squat', [[100, 5]]]])];
  assert.equal(find(buildRecap(state(few), exerciseById, few[1].id), 'consistency').length, 0);
  const many = [12, 8, 4, 0].map(d => session(d, [['squat', [[100, 5]]]]));
  const c = find(buildRecap(state(many), exerciseById, many[3].id), 'consistency')[0];
  assert.ok(c && c.workouts14 === 4 && c.calendar.length === 21);
});

test('near miss only when nothing broke, and its suggestions really beat the record', () => {
  const a = session(7, [['squat', [[200, 5]]]]);
  const b = session(0, [['squat', [[195, 5]]]]);
  const cards = buildRecap(state([a, b]), exerciseById, b.id);
  const m = find(cards, 'nearMiss')[0];
  assert.ok(m);
  for (const s of m.suggestions) assert.ok(oneRepMax(s.weight, s.reps)! > oneRepMax(200, 5)!, `${s.weight}×${s.reps}`);
  const pr = session(0, [['squat', [[205, 5]]]]);
  assert.equal(find(buildRecap(state([a, pr]), exerciseById, pr.id), 'nearMiss').length, 0);
});

test('goal card: progress toward an active goal that includes a lift done today', () => {
  const a = session(14, [['bench-press', [[150, 5]]]]);
  const b = session(0, [['bench-press', [[160, 5]]]]);
  const goalDate = new Date(NOW + 28 * DAY).toISOString().slice(0, 10);
  const st = { ...state([a, b]), progressGoals: [{ date: goalDate, lifts: [{ exerciseId: 'bench-press', weight: 185, reps: 5 as const }] }] };
  const g = find(buildRecap(st, exerciseById, b.id), 'goal')[0];
  assert.ok(g && g.pct > 0.8 && g.pct < 1 && g.status !== 'reached');
});

import { analyzeTarget, removeTarget, suggestNewGoals, upsertTarget, targetsOf } from '../shared/goals.ts';

const iso = (daysFromNow: number) => { const d = new Date(NOW + daysFromNow * DAY); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('goals: steady progress makes a modest target realistic and a huge one a stretch with a realistic suggestion', () => {
  const sessions = [56, 42, 28, 14, 0].map((d, i) => session(d, [['bench-press', [[140 + i * 5, 5]]]]));
  const base = state(sessions);
  const ok = analyzeTarget(base, exerciseById, { kind: 'lift', date: iso(28), exerciseId: 'bench-press', weight: 170, reps: 5 }, NOW);
  assert.ok(ok.category === 'easy' || ok.category === 'realistic', ok.category);
  const big = analyzeTarget(base, exerciseById, { kind: 'lift', date: iso(28), exerciseId: 'bench-press', weight: 250, reps: 5 }, NOW);
  assert.ok(big.category === 'unlikely' && big.suggestion && big.suggestion.weight < 250 && big.suggestion.weight >= 165);
  const sugg = analyzeTarget(base, exerciseById, big.suggestion!, NOW);
  assert.ok(sugg.category !== 'unlikely' && sugg.category !== 'stretch', 'suggestion should itself be realistic: ' + sugg.category);
});

test('goals: ended goals report best by the end date and suggest a fresh goal; add/remove keep max 3 dates', () => {
  const sessions = [70, 50, 30].map((d, i) => session(d, [['squat', [[180 + i * 10, 5]]]]));
  const ended = analyzeTarget(state(sessions), exerciseById, { kind: 'lift', date: iso(-40), exerciseId: 'squat', weight: 225, reps: 5 }, NOW);
  assert.ok(ended.ended && !ended.reachedByEnd && ended.endValue! < ended.targetValue! && ended.suggestion && ended.suggestion.date > iso(0));
  let st: WorkoutState = state(sessions);
  st = upsertTarget(st, { kind: 'lift', date: iso(10), exerciseId: 'squat', weight: 225, reps: 5 });
  st = upsertTarget(st, { kind: 'bodyweight', date: iso(10), weight: 175 });
  st = upsertTarget(st, { kind: 'lift', date: iso(20), exerciseId: 'bench-press', weight: 150, reps: 5 });
  st = upsertTarget(st, { kind: 'lift', date: iso(30), exerciseId: 'machine-row', weight: 150, reps: 8 });
  assert.throws(() => upsertTarget(st, { kind: 'lift', date: iso(40), exerciseId: 'dips', weight: 20, reps: 8 }));
  assert.equal(targetsOf(st).length, 4);
  st = removeTarget(st, { kind: 'lift', date: iso(10), exerciseId: 'squat', weight: 225, reps: 5 });
  st = removeTarget(st, { kind: 'bodyweight', date: iso(10), weight: 175 });
  assert.equal(st.progressGoals!.length, 2);
  assert.ok(suggestNewGoals(state(sessions), exerciseById, NOW).some(t => t.kind === 'lift' && t.exerciseId === 'squat'));
});
