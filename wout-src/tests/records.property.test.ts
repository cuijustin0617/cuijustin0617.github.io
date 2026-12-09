/**
 * Randomized differential tests: every recap card is re-derived by an independent brute-force
 * implementation over hundreds of random histories, plus "no future leakage" and invariants.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseById } from '../shared/catalog.ts';
import { buildRecap, recordCategories, sessionTime, type RecapCard, VOLUME_WINDOW, MIN_PRIOR_APPEARANCES, MIN_PRIOR_WORKOUTS, JUMP_WINDOWS, MIN_JUMP, NEAR_MISS_RATIO, MAX_CARDS } from '../shared/records.ts';
import { bodyweightAt, bodyweightStandards, isAddedWeight, latestBodyweight, oneRepMax, percentile } from '../shared/strength.ts';
import { emptyState, levels, validateState, type Session, type WorkoutState } from '../shared/workout.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9, 18);
// Mix of barbell, dumbbell (per hand), machine proxy (CMU), tier-rated machine, added-weight bodyweight, pure bodyweight.
const POOL = ['bench-press', 'squat', 'incline-dumbbell-bench-press', 'chest-press', 'neutral-grip-pull-ups', 'dips', 'machine-row', 'romanian-deadlift', 'push-ups', 'lying-leg-curl'];
const hammer = [...exerciseById.values()].find(e => e.benchmarkTier)?.id;
if (hammer) POOL.push(hammer);

function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

function randomState(seed: number): WorkoutState {
  const r = rng(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const nSessions = 3 + Math.floor(r() * 22);
  const sessions: Session[] = [];
  let day = 200;
  for (let i = 0; i < nSessions; i++) {
    day -= 1 + Math.floor(r() * 9);
    if (day < 0) break;
    const at = NOW - day * DAY - Math.floor(r() * 10) * 3600_000;
    const nEx = 1 + Math.floor(r() * 4);
    const exercises = Array.from({ length: nEx }, (_, k) => {
      const id = pick(POOL);
      const base = id.includes('pull') || id === 'dips' ? 0 : id === 'push-ups' ? 0 : 40 + Math.floor(r() * 30) * 5;
      return { id: `s${i}e${k}`, exerciseId: id, sets: Array.from({ length: 1 + Math.floor(r() * 5) }, (_, j) => {
        const done = r() > 0.1;
        const reps = r() < 0.05 ? 35 : 1 + Math.floor(r() * 14);     // occasionally >30 reps (no 1RM)
        return { id: `s${i}e${k}s${j}`, weight: Math.max(0, base + Math.floor((r() - 0.4) * 6) * 5), reps: done ? reps : Math.floor(r() * 3), done: done && reps >= 1, completedAt: r() < 0.15 ? undefined : at - 60_000 * j };
      }) };
    });
    sessions.push({ id: 's' + i, name: 'Freestyle workout', startedAt: at - 3600_000, finishedAt: r() < 0.08 ? undefined : at, exercises });
  }
  const bodyweights = r() < 0.15 ? [] : Array.from({ length: 1 + Math.floor(r() * 6) }, (_, k) => ({ id: 'bw' + k, weight: 150 + Math.floor(r() * 50), recordedAt: NOW - Math.floor(r() * 220) * DAY }));
  return { ...emptyState(), profile: { sex: r() < 0.5 ? 'male' : 'female', bodyweight: bodyweights.length ? null : (r() < 0.5 ? 175 : null) }, bodyweights,
    history: sessions.sort((a, b) => sessionTime(b) - sessionTime(a)) };
}

// ---------- brute-force reference ----------
type Agg = { volume: number; sets: number; maxW: number; best: number | null };
function agg(state: WorkoutState, s: Session, exerciseId: string): Agg | null {
  const ex = exerciseById.get(exerciseId)!;
  let volume = 0, sets = 0, maxW = -1, best: number | null = null;
  for (const l of s.exercises) if (l.exerciseId === exerciseId) for (const x of l.sets) {
    if (!x.done || x.reps < 1) continue;
    volume += x.weight * x.reps; sets++; maxW = Math.max(maxW, x.weight);
    const at = x.completedAt ?? s.finishedAt ?? s.startedAt;
    let e: number | null;
    if (isAddedWeight(ex)) { const bw = bodyweightAt(state, at); const tot = bw === null ? null : oneRepMax(x.weight + bw, x.reps); e = tot === null || bw === null ? null : tot - bw; }
    else { const v = oneRepMax(x.weight, x.reps); e = v !== null && v > 0 ? v : null; }
    if (e !== null && (best === null || e > best)) best = e;
  }
  return sets ? { volume, sets, maxW, best } : null;
}
const of = <K extends RecapCard['kind']>(c: RecapCard[], k: K) => c.filter(x => x.kind === k) as Extract<RecapCard, { kind: K }>[];

function check(state: WorkoutState, s: Session) {
  const cards = buildRecap(state, exerciseById, s.id);
  const t = sessionTime(s);
  const prior = state.history.filter(x => sessionTime(x) < t && x.id !== s.id);
  const ids = [...new Set(s.exercises.map(e => e.exerciseId))].filter(id => agg(state, s, id));
  const refBw = bodyweightAt(state, t) ?? latestBodyweight(state);

  // invariants
  assert.equal(cards[0].kind, 'summary');
  const recordKinds = ['heaviest', 'e1rm', 'exVolume', 'workout'];
  assert.ok(cards.length <= MAX_CARDS || cards.slice(1).every(c => recordKinds.includes(c.kind) || (c.kind === 'goal' && c.status === 'reached')), 'only record cards may exceed the cap');
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length, 'card ids unique');

  const heavy = new Set(of(cards, 'heaviest').map(c => c.exerciseId));
  const e1 = new Set(of(cards, 'e1rm').map(c => c.exerciseId));
  const vol = new Set(of(cards, 'exVolume').map(c => c.exerciseId));
  const truncated = cards.length >= MAX_CARDS; // extras may have been dropped; records never are
  let anyRecord = false;

  for (const id of ids) {
    const now = agg(state, s, id)!;
    const priors = prior.map(p => agg(state, p, id)).filter((a): a is Agg => !!a);
    if (!priors.length) { assert.ok(!heavy.has(id) && !e1.has(id) && !vol.has(id), `first-time ${id} must not be a record`); continue; }
    const priorMax = Math.max(...priors.map(a => a.maxW));
    const expectHeavy = now.maxW > priorMax && now.maxW > 0;
    const bests = priors.map(a => a.best).filter((b): b is number => b !== null);
    const expectE1 = now.best !== null && bests.length > 0 && now.best > Math.max(...bests) + 1e-9;
    // volume: last N prior appearances by time
    const priorApps = prior.filter(p => agg(state, p, id)).sort((a, b) => sessionTime(a) - sessionTime(b)).slice(-VOLUME_WINDOW).map(p => agg(state, p, id)!);
    const expectVol = priorApps.length >= MIN_PRIOR_APPEARANCES && now.volume > 0 && now.volume > Math.max(...priorApps.map(a => a.volume));
    anyRecord ||= expectHeavy || expectE1 || expectVol;
    if (!truncated) {
      assert.equal(heavy.has(id), expectHeavy, `heaviest ${id} in ${s.id}`);
      assert.equal(e1.has(id), expectE1, `e1rm ${id} in ${s.id}`);
      assert.equal(vol.has(id), expectVol, `volume ${id} in ${s.id}`);
    } else {
      if (heavy.has(id)) assert.ok(expectHeavy); if (e1.has(id)) assert.ok(expectE1); if (vol.has(id)) assert.ok(expectVol);
    }
    // level-up & jump only on an e1RM record, with correct maths at the same reference bodyweight
    const ex = exerciseById.get(id)!;
    const lvl = of(cards, 'levelup').find(c => c.exerciseId === id);
    const jump = of(cards, 'jump').find(c => c.exerciseId === id);
    if (lvl || jump) assert.ok(expectE1, `level/jump for ${id} requires a new best`);
    if (expectE1 && refBw !== null && !ex.benchmarkTier) {
      const st = bodyweightStandards(ex, state.profile.sex, refBw);
      if (st) {
        const pNew = percentile(now.best!, st.values), pOld = percentile(Math.max(...bests), st.values);
        const expectLevel = levels.indexOf(pNew.level) > levels.indexOf(pOld.level) && levels.indexOf(pNew.level) >= 0;
        if (!truncated) assert.equal(!!lvl, expectLevel, `levelup ${id}`);
        // jump: brute force over windows with best-to-date baselines
        let expectJump: number | null = null;
        for (const days of JUMP_WINDOWS) {
          const base = prior.filter(p => sessionTime(p) <= t - days * DAY).map(p => agg(state, p, id)?.best ?? null).filter((b): b is number => b !== null);
          if (!base.length) continue;
          const from = percentile(Math.max(...base), st.values).value;
          if (pNew.value - from >= MIN_JUMP) { expectJump = from; break; }
        }
        if (jump && expectJump !== null) assert.ok(Math.abs(jump.fromPct - expectJump) < 1e-9, `jump baseline ${id}`);
        if (jump) assert.ok(jump.toPct - jump.fromPct >= MIN_JUMP);
        if (expectJump !== null && !truncated) assert.ok(jump, `expected jump ${id}`);
      }
    }
  }

  // biggest workout of last N
  const doneSets = (x: Session) => x.exercises.flatMap(e => e.sets).filter(z => z.done && z.reps >= 1);
  const vol0 = (x: Session) => doneSets(x).reduce((n, z) => n + z.weight * z.reps, 0);
  const lastN = [...prior].sort((a, b) => sessionTime(b) - sessionTime(a)).slice(0, VOLUME_WINDOW);
  let expectWorkout: 'volume' | 'sets' | null = null;
  if (lastN.length >= MIN_PRIOR_WORKOUTS) {
    if (vol0(s) > Math.max(...lastN.map(vol0)) && vol0(s) > 0) expectWorkout = 'volume';
    else if (doneSets(s).length > Math.max(...lastN.map(x => doneSets(x).length))) expectWorkout = 'sets';
  }
  anyRecord ||= !!expectWorkout;
  if (!truncated) assert.equal(of(cards, 'workout')[0]?.metric ?? null, expectWorkout, 'workout card');

  // consistency
  const times = state.history.map(sessionTime).filter(x => x <= t);
  const n14 = times.filter(x => x > t - 14 * DAY).length;
  const c = of(cards, 'consistency')[0];
  if (c) { assert.equal(c.workouts14, n14); assert.ok(n14 >= 4 || c.weekStreak >= 2); assert.equal(c.calendar.length, 21); }
  else if (!truncated) assert.ok(n14 < 4, 'consistency expected with 4+ workouts in 14 days');

  // near miss: only without records; suggestions beat the record
  const nm = of(cards, 'nearMiss')[0];
  if (nm) {
    assert.ok(!anyRecord, 'near miss only when nothing broke');
    assert.ok(nm.value >= nm.best * NEAR_MISS_RATIO && nm.value < nm.best);
    const ex = exerciseById.get(nm.exerciseId)!;
    for (const sg of nm.suggestions) {
      const bw = isAddedWeight(ex) ? bodyweightAt(state, t)! : 0;
      const e = isAddedWeight(ex) ? oneRepMax(sg.weight + bw, sg.reps)! - bw : oneRepMax(sg.weight, sg.reps)!;
      assert.ok(e > nm.best, `suggestion ${sg.weight}x${sg.reps} must beat ${nm.best}`);
      assert.equal(sg.weight % 5, 0);
    }
  }

  // record count = distinct records (heaviest + e1rm + volume + workout + goals reached)
  assert.equal((cards[0] as Extract<RecapCard, { kind: 'summary' }>).records,
    of(cards, 'heaviest').length + of(cards, 'e1rm').length + of(cards, 'exVolume').length + of(cards, 'workout').length + of(cards, 'goal').filter(g => g.status === 'reached').length);
  // categories: strength + volume + goal equals the record total; milestones only accompany a strength record
  const cat = recordCategories(cards);
  assert.equal(cat.strength + cat.volume + cat.goal, (cards[0] as Extract<RecapCard, { kind: 'summary' }>).records, 'category counts add up');
  if (cat.milestone) assert.ok(cat.strength > 0, 'milestone implies a strength record');
  assert.equal(cat.streak, of(cards, 'consistency').length > 0);
  return cards;
}

test('property: every card matches an independent brute-force definition (300 random histories)', () => {
  let sessionsChecked = 0, kinds = new Map<string, number>();
  for (let seed = 1; seed <= 300; seed++) {
    const st = randomState(seed);
    assert.ok(validateState(st), 'random state valid');
    for (const s of st.history) {
      const cards = check(st, s);
      sessionsChecked++;
      for (const c of cards) kinds.set(c.kind, (kinds.get(c.kind) ?? 0) + 1);
    }
  }
  // Make sure the generator actually exercised every card type.
  for (const k of ['summary', 'heaviest', 'e1rm', 'exVolume', 'workout', 'consistency', 'nearMiss', 'levelup', 'jump']) assert.ok((kinds.get(k) ?? 0) > 0, `generator never produced ${k}`);
  assert.ok(sessionsChecked > 2000, `checked ${sessionsChecked}`);
});

test('property: no future leakage — a recap is identical with later workouts removed', () => {
  for (let seed = 1000; seed < 1150; seed++) {
    const st = randomState(seed);
    for (const s of st.history) {
      const t = sessionTime(s);
      const past = { ...st, history: st.history.filter(x => sessionTime(x) <= t) };
      // Bodyweight entries after the workout may change *later* reference weights; keep those equal.
      assert.deepEqual(buildRecap(past, exerciseById, s.id), buildRecap(st, exerciseById, s.id), `seed ${seed} session ${s.id}`);
    }
  }
});

test('edge: duplicates of an exercise in one workout merge; >30 reps never yields a 1RM; no bodyweight → no added-weight 1RM', () => {
  const at = NOW;
  const mk = (id: string, daysAgo: number, ex: Session['exercises']): Session => ({ id, name: 'x', startedAt: NOW - daysAgo * DAY - 1, finishedAt: NOW - daysAgo * DAY, exercises: ex });
  const a = mk('a', 5, [{ id: 'a1', exerciseId: 'bench-press', sets: [{ id: 'a11', weight: 100, reps: 5, done: true }] }]);
  const b = mk('b', 0, [
    { id: 'b1', exerciseId: 'bench-press', sets: [{ id: 'b11', weight: 90, reps: 5, done: true }] },
    { id: 'b2', exerciseId: 'bench-press', sets: [{ id: 'b21', weight: 110, reps: 5, done: true }] },
  ]);
  const st = { ...emptyState(), history: [b, a] };
  const cards = buildRecap(st, exerciseById, 'b');
  assert.equal(of(cards, 'summary')[0].rows.length, 1, 'merged rows');
  assert.equal(of(cards, 'heaviest').length, 1);
  const c = mk('c', 0, [{ id: 'c1', exerciseId: 'bench-press', sets: [{ id: 'c11', weight: 60, reps: 40, done: true }] }]);
  assert.equal(of(buildRecap({ ...emptyState(), history: [c, a] }, exerciseById, 'c'), 'e1rm').length, 0);
  const p1 = mk('p1', 5, [{ id: 'p', exerciseId: 'neutral-grip-pull-ups', sets: [{ id: 'p11', weight: 10, reps: 5, done: true }] }]);
  const p2 = mk('p2', 0, [{ id: 'q', exerciseId: 'neutral-grip-pull-ups', sets: [{ id: 'p21', weight: 25, reps: 8, done: true }] }]);
  const noBw = { ...emptyState(), profile: { sex: 'male' as const, bodyweight: null }, history: [p2, p1] };
  const r = buildRecap(noBw, exerciseById, 'p2');
  assert.equal(of(r, 'e1rm').length, 0, 'no bodyweight → no added-weight 1RM');
  assert.equal(of(r, 'heaviest').length, 1, 'heaviest added load still counts');
  void at;
});
