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

/** A realistic lift target for `date`: recent best-to-date pace (0.75–3 lb/week), at least one plate step up. */
export function suggestLift(state: WorkoutState, byId: Map<string, Exercise>, exerciseId: string, reps: GoalReps, date: string, now = Date.now()): Target | null {
  const ex = byId.get(exerciseId);
  if (!ex) return null;
  const { points, best } = liftSeries(state, byId, exerciseId, now);
  if (best === null) return null;
  const bw = latestBodyweight(state);
  const weeks = Math.max(1, (goalTime(date) - chartDay(now)) / WEEK);
  const pace = Math.min(3, Math.max(0.75, weeklyRate(points, now) ?? 0));
  const projected = repWeight(ex, best + pace * weeks, reps, bw);
  const now5 = repWeight(ex, best, reps, bw);
  if (projected === null || now5 === null) return null;
  return { kind: 'lift', date, exerciseId, reps, weight: Math.max(projected, now5 + 5) };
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
