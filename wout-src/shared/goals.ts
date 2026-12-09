import type { Exercise, WorkoutState } from './workout.ts';
import { bodyweightAt, latestBodyweight, repMaxFromOneRepMax } from './strength.ts';
import { chartDay, goalEquivalent, goalTime, localDate, validProgressSettings, type GoalReps, type ProgressGoal } from './progress-goals.ts';
import { buildAppearances } from './records.ts';
import { BODYWEIGHT_SCALE, LIFT_SCALE, floorTo, realism, weeklyRate, type Point, type Realism } from './goal-math.ts';

/** One target inside a dated goal: a lift (weight × reps) or bodyweight. */
export type Target =
  | { kind: 'lift'; date: string; exerciseId: string; weight: number; reps: GoalReps }
  | { kind: 'bodyweight'; date: string; weight: number };

const DAY = 86_400_000, WEEK = 7 * DAY;
export const targetKey = (t: Target) => `${t.date}:${t.kind === 'lift' ? t.exerciseId : 'bodyweight'}`;

export function targetsOf(state: WorkoutState): Target[] {
  return (state.progressGoals ?? []).flatMap(g => [
    ...(g.bodyweight !== undefined ? [{ kind: 'bodyweight' as const, date: g.date, weight: g.bodyweight }] : []),
    ...g.lifts.map(l => ({ kind: 'lift' as const, date: g.date, exerciseId: l.exerciseId, weight: l.weight, reps: l.reps })),
  ]).sort((a, b) => a.date.localeCompare(b.date));
}

const endOfLocalDay = (date: string) => new Date(date + 'T23:59:59').getTime();
const isEnded = (date: string, now: number) => date < localDate(now);
const bwArg = (ex: Exercise, bw: number | null) => (ex.category === 'Bodyweight' ? bw ?? 0 : 0);
/** Weight at `reps` equivalent to an est. 1RM, rounded down to plates (mirrors goalEquivalent). */
export function repWeight(ex: Exercise, e1rm: number, reps: number, bw: number | null) {
  const w = repMaxFromOneRepMax(e1rm, reps, bwArg(ex, bw));
  return w === null ? null : Math.max(0, floorTo(w, 5));
}
export const typicalReps = (reps: number[]): GoalReps => {
  if (!reps.length) return 5;
  const counts = new Map<number, number>(); for (const r of reps) counts.set(r, (counts.get(r) ?? 0) + 1);
  const mode = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  return mode <= 2 ? 1 : mode <= 6 ? 5 : 8;
};

type LiftSeries = { points: Point[]; best: number | null };
function liftSeries(state: WorkoutState, byId: Map<string, Exercise>, exerciseId: string, upTo = Infinity): LiftSeries {
  const list = (buildAppearances(state, byId).get(exerciseId) ?? []).filter(a => a.bestE1rm !== null && a.at <= upTo);
  let running = -Infinity;
  const points = list.map(a => ({ at: a.at, value: (running = Math.max(running, a.bestE1rm!)) }));
  return { points, best: points.length ? points.at(-1)!.value : null };
}

export type Analysis = {
  current: number | null; currentLabel: string; targetValue: number | null; pct: number;
  weeks: number; category: Realism; need: number; pace: number; direction: 1 | -1;
  ended: boolean; reachedByEnd: boolean; endValue: number | null; change8w: number | null;
  suggestion: Target | null;
};

export function analyzeTarget(state: WorkoutState, byId: Map<string, Exercise>, t: Target, now = Date.now()): Analysis {
  const ended = isEnded(t.date, now);
  const weeks = Math.max(0, (goalTime(t.date) - chartDay(now)) / WEEK);
  const bw = latestBodyweight(state);
  if (t.kind === 'lift') {
    const ex = byId.get(t.exerciseId);
    const goal = (state.progressGoals ?? []).find(g => g.date === t.date);
    const targetValue = ex ? goalEquivalent({ exerciseId: t.exerciseId, weight: t.weight, reps: t.reps }, ex, goal?.bodyweight ?? bw) : null;
    const series = liftSeries(state, byId, t.exerciseId, now);
    const current = series.best;
    const rate = weeklyRate(series.points, now);
    const r = current !== null && targetValue !== null ? realism(current, targetValue, weeks, rate, 1, LIFT_SCALE) : { category: 'unlikely' as Realism, need: 0, pace: 0 };
    let endValue: number | null = null, change8w: number | null = null;
    if (ended) {
      const end = endOfLocalDay(t.date);
      endValue = liftSeries(state, byId, t.exerciseId, end).best;
      const before = liftSeries(state, byId, t.exerciseId, end - 56 * DAY).best;
      change8w = endValue !== null && before !== null ? endValue - before : null;
    }
    const cw = ex && current !== null ? repWeight(ex, current, t.reps, bw) : null;
    return {
      current, currentLabel: cw !== null ? `≈${cw} × ${t.reps}` : 'Not logged yet', targetValue,
      pct: current !== null && targetValue ? Math.min(1, current / targetValue) : 0,
      weeks, category: r.category, need: r.need, pace: r.pace, direction: 1,
      ended, reachedByEnd: ended && endValue !== null && targetValue !== null && endValue >= targetValue, endValue, change8w,
      suggestion: ended || r.category === 'stretch' || r.category === 'unlikely' || r.category === 'reached'
        ? suggestLift(state, byId, t.exerciseId, t.reps, ended || r.category === 'reached' ? localDate(now + 42 * DAY) : t.date, now) : null,
    };
  }
  // Bodyweight
  const entries = (state.bodyweights ?? []).filter(e => e.recordedAt <= now).map(e => ({ at: e.recordedAt, value: e.weight }));
  const current = bw;
  const direction: 1 | -1 = current !== null && t.weight < current ? -1 : 1;
  const rate = weeklyRate(entries, now);
  const close = current !== null && Math.abs(t.weight - current) <= 0.5;
  const r = current === null ? { category: 'unlikely' as Realism, need: 0, pace: 0 } : close ? { category: 'reached' as Realism, need: 0, pace: (rate ?? 0) * direction } : realism(current, t.weight, weeks, rate, direction, BODYWEIGHT_SCALE);
  let endValue: number | null = null, change8w: number | null = null;
  if (ended) {
    const end = endOfLocalDay(t.date);
    endValue = bodyweightAt(state, end);
    const before = bodyweightAt(state, end - 56 * DAY);
    change8w = endValue !== null && before !== null ? endValue - before : null;
  }
  const start = current ?? t.weight;
  const span = Math.abs(t.weight - start) || 1;
  return {
    current, currentLabel: current !== null ? `${current} lb` : 'Log your bodyweight', targetValue: t.weight,
    pct: close ? 1 : Math.max(0, Math.min(1, 1 - Math.abs(t.weight - start) / Math.max(span, 5))),
    weeks, category: r.category, need: r.need, pace: r.pace, direction,
    ended, reachedByEnd: ended && endValue !== null && Math.abs(endValue - t.weight) <= 1, endValue, change8w,
    suggestion: ended || r.category === 'stretch' || r.category === 'unlikely'
      ? suggestBodyweight(state, direction, ended ? localDate(now + 56 * DAY) : t.date, now) : null,
  };
}

export const suggestionPaceCap = (load: number) => Math.max(0.75, 0.015 * load);

/**
 * A realistic lift target: the heaviest plate step (5 lb) that rates Easy/Realistic by `date`
 * at your recent best-to-date pace — always at least one step above what you can do now. If even
 * one step isn't realistic by then, the date moves out (8 / 12 / 16 / 26 weeks) instead.
 */
export function suggestLift(state: WorkoutState, byId: Map<string, Exercise>, exerciseId: string, reps: GoalReps, date: string, now = Date.now()): Target | null {
  const ex = byId.get(exerciseId);
  if (!ex) return null;
  const { points, best } = liftSeries(state, byId, exerciseId, now);
  if (best === null) return null;
  const bw = latestBodyweight(state);
  // Suggestions never assume faster progress than ~1.5% of the working load per week (min 0.75 lb):
  // short or noisy histories can show huge early slopes that no one sustains.
  const load = best + (ex.category === 'Bodyweight' ? bw ?? 0 : 0);
  const rate = Math.min(weeklyRate(points, now) ?? 0, suggestionPaceCap(load));
  const nowRep = repWeight(ex, best, reps, bw);
  if (nowRep === null) return null;
  const eq = (w: number) => goalEquivalent({ exerciseId, weight: w, reps }, ex, bw);
  const ok = (w: number, d: string) => {
    const target = eq(w);
    if (target === null) return false;
    const c = realism(best, target, Math.max(0, (goalTime(d) - chartDay(now)) / WEEK), rate, 1, LIFT_SCALE).category;
    return c === 'easy' || c === 'realistic';
  };
  const first = nowRep + 5;
  if (ok(first, date)) {
    let w = first;
    while (w < first + 200 && ok(w + 5, date)) w += 5;
    return { kind: 'lift', date, exerciseId, reps, weight: w };
  }
  const weeksNow = (goalTime(date) - chartDay(now)) / WEEK;
  for (const weeks of [8, 12, 16, 26]) {
    if (weeks <= weeksNow) continue;
    const d = localDate(now + weeks * WEEK);
    if (ok(first, d)) return { kind: 'lift', date: d, exerciseId, reps, weight: first };
  }
  return { kind: 'lift', date: localDate(now + 26 * WEEK), exerciseId, reps, weight: first };
}

export function suggestBodyweight(state: WorkoutState, direction: 1 | -1, date: string, now = Date.now()): Target | null {
  const current = latestBodyweight(state);
  if (current === null) return null;
  const entries = (state.bodyweights ?? []).map(e => ({ at: e.recordedAt, value: e.weight }));
  const weeks = Math.max(1, (goalTime(date) - chartDay(now)) / WEEK);
  const pace = Math.min(1, Math.max(0.25, ((weeklyRate(entries, now) ?? 0) * direction)));
  return { kind: 'bodyweight', date, weight: Math.round(current + direction * pace * weeks) };
}

/** Lifts you train regularly (3+ times in 90 days) without an active goal, with realistic 6-week targets. */
export function suggestNewGoals(state: WorkoutState, byId: Map<string, Exercise>, now = Date.now(), limit = 2): Target[] {
  const active = new Set(targetsOf(state).filter(t => !isEnded(t.date, now) && t.kind === 'lift').map(t => (t as { exerciseId: string }).exerciseId));
  const recent = new Map<string, { count: number; last: number; reps: number[] }>();
  for (const s of state.history) {
    const at = s.finishedAt ?? s.startedAt;
    if (now - at > 90 * DAY || at > now) continue;
    for (const e of s.exercises) {
      const done = e.sets.filter(x => x.done && x.reps >= 1);
      if (!done.length) continue;
      const r = recent.get(e.exerciseId) ?? { count: 0, last: 0, reps: [] };
      r.count++; r.last = Math.max(r.last, at); r.reps.push(...done.map(x => x.reps));
      recent.set(e.exerciseId, r);
    }
  }
  const date = localDate(now + 42 * DAY);
  return [...recent.entries()]
    .filter(([id, r]) => r.count >= 3 && !active.has(id) && byId.has(id))
    .sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last)
    .map(([id, r]) => suggestLift(state, byId, id, typicalReps(r.reps), date, now))
    .filter((t): t is Target => !!t)
    .slice(0, limit);
}

/** Remove one target; a goal with nothing left is removed too. */
export function removeTarget(state: WorkoutState, t: Target): WorkoutState {
  const goals = (state.progressGoals ?? []).map(g => {
    if (g.date !== t.date) return g;
    if (t.kind === 'lift') return { ...g, lifts: g.lifts.filter(l => l.exerciseId !== t.exerciseId) };
    const { bodyweight: _drop, ...rest } = g;
    return rest as ProgressGoal;
  }).filter(g => g.bodyweight !== undefined || g.lifts.length);
  const { progressGoals: _old, ...rest } = state;
  return goals.length ? { ...state, progressGoals: goals } : (rest as WorkoutState);
}

/** Add or replace a target (optionally moving it from `replacing`). Max 3 goal dates. */
export function upsertTarget(state: WorkoutState, t: Target, replacing?: Target): WorkoutState {
  let next = replacing ? removeTarget(state, replacing) : state;
  const goals = [...(next.progressGoals ?? [])];
  const i = goals.findIndex(g => g.date === t.date);
  if (i >= 0) {
    const g = goals[i];
    goals[i] = t.kind === 'lift'
      ? { ...g, lifts: [...g.lifts.filter(l => l.exerciseId !== t.exerciseId), { exerciseId: t.exerciseId, weight: t.weight, reps: t.reps }] }
      : { ...g, bodyweight: t.weight };
  } else {
    if (goals.length >= 3) throw new Error('Goals can use up to 3 dates. Pick one of your existing goal dates.');
    goals.push(t.kind === 'lift' ? { date: t.date, lifts: [{ exerciseId: t.exerciseId, weight: t.weight, reps: t.reps }] } : { date: t.date, bodyweight: t.weight, lifts: [] });
  }
  next = { ...next, progressGoals: goals.sort((a, b) => a.date.localeCompare(b.date)) };
  if (!validProgressSettings(next)) throw new Error('That goal is not valid. Check the date and target.');
  return next;
}

/**
 * Like upsertTarget, but when all 3 goal dates are taken it reuses the nearest existing goal date
 * at least 2 weeks out (re-sizing a lift target realistically for that date). For one-tap suggestions.
 */
export function placeTarget(state: WorkoutState, byId: Map<string, Exercise>, t: Target, replacing?: Target, now = Date.now()): { state: WorkoutState; target: Target } {
  try { return { state: upsertTarget(state, t, replacing), target: t }; }
  catch (e) {
    if (!/up to 3 dates/.test((e as Error).message)) throw e;
    const base = replacing ? removeTarget(state, replacing) : state;
    const minDate = localDate(now + 14 * DAY);
    const dates = (base.progressGoals ?? []).map(g => g.date).filter(d => d >= minDate)
      .sort((a, b) => Math.abs(goalTime(a) - goalTime(t.date)) - Math.abs(goalTime(b) - goalTime(t.date)));
    for (const date of dates) {
      const moved: Target | null = t.kind === 'lift' ? suggestLift(base, byId, t.exerciseId, t.reps, date, now) : { ...t, date };
      if (!moved || moved.date !== date) continue;
      return { state: upsertTarget(base, moved), target: moved };
    }
    throw e;
  }
}

/** Measured series for a goal category: best-to-date est. 1RM for a lift, raw entries for bodyweight. */
export function categorySeries(state: WorkoutState, byId: Map<string, Exercise>, exerciseId: string | null, now = Date.now()) {
  if (exerciseId) {
    const { points, best } = liftSeries(state, byId, exerciseId, now);
    return { points, current: best, rate: weeklyRate(points, now) };
  }
  const points = (state.bodyweights ?? []).filter(e => e.recordedAt <= now).sort((a, b) => a.recordedAt - b.recordedAt).map(e => ({ at: e.recordedAt, value: e.weight }));
  return { points, current: latestBodyweight(state), rate: weeklyRate(points, now) };
}
