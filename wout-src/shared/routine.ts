import type { Exercise, Session, WorkoutState } from './workout.ts';
import { ASSISTED_IDS, uid } from './workout.ts';
import { BIG_GROUPS, bigGroupOf, rankBigGroups, type BigGroupId } from './big-groups.ts';
import { setTime } from './training-progress.ts';

/**
 * Suggested routine: built only from exercises you actually did recently, shaped like your usual
 * workout (exercise count, total sets, volume), and ordered by the big-group balance ranking.
 */
const DAY = 86_400_000;
export const ROUTINE_WINDOW_DAYS = 60;
/** How many recent workouts define "usual". */
const USUAL_SAMPLE = 8;
const MAX_SETS_PER_EXERCISE = 6;

export type PlannedSet = { weight: number; reps: number };
export type RoutineItem = {
  exercise: Exercise;
  group: BigGroupId | null;
  /** Why it's in the plan. */
  reason: string;
  sets: PlannedSet[];
  lastDone: number;
};
export type Routine = {
  items: RoutineItem[];
  totals: { exercises: number; sets: number; volume: number };
  usual: { exercises: number; sets: number; volume: number; sessions: number };
  /** Big groups the plan leads with, in balance order. */
  focus: { id: BigGroupId; name: string; daysAgo: number | null }[];
  /** Big groups due but skipped because no recent exercise exists for them. */
  missing: string[];
  windowDays: number;
};

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

type Use = { exercise: Exercise; group: BigGroupId | null; sessions: number; last: number; setCounts: number[]; lastSets: PlannedSet[] };

/** Finished workouts (not the active one), with done sets dated no later than now. */
function pastSessions(state: WorkoutState, now: number) {
  const activeId = state.active?.id;
  return state.history.filter(s => s.id !== activeId).map(s => ({
    session: s,
    at: setTime(s),
    exercises: s.exercises.map(e => ({ id: e.exerciseId, sets: e.sets.filter(x => x.done && x.reps >= 1 && setTime(s as Session, x.completedAt) <= now) }))
      .filter(e => e.sets.length > 0),
  })).filter(s => s.exercises.length > 0 && s.at <= now).sort((a, b) => b.at - a.at);
}

export function suggestRoutine(state: WorkoutState, catalog: Exercise[], now = Date.now(), variant = 0): Routine | null {
  const byId = new Map(catalog.map(e => [e.id, e]));
  const past = pastSessions(state, now);
  if (!past.length) return null;

  // Window: last 60 days; widen to 120 if that holds fewer than 2 workouts.
  let windowDays = ROUTINE_WINDOW_DAYS;
  let inWindow = past.filter(p => p.at >= now - windowDays * DAY);
  if (inWindow.length < 2) { windowDays = 120; inWindow = past.filter(p => p.at >= now - windowDays * DAY); }
  if (!inWindow.length) return null;

  // Usual shape, from the most recent workouts.
  const sample = inWindow.slice(0, USUAL_SAMPLE);
  const usual = {
    exercises: Math.max(1, Math.round(median(sample.map(p => p.exercises.length)))),
    sets: Math.max(1, Math.round(median(sample.map(p => p.exercises.reduce((n, e) => n + e.sets.length, 0))))),
    volume: Math.round(median(sample.map(p => p.exercises.reduce((n, e) => n + (ASSISTED_IDS.has(e.id) ? 0 : e.sets.reduce((v, s) => v + s.weight * s.reps, 0)), 0)))),
    sessions: sample.length,
  };
  const usualGroups = Math.max(1, Math.round(median(sample.map(p => new Set(p.exercises.map(e => byId.get(e.id)).filter(Boolean).map(e => bigGroupOf(e!)).filter(Boolean)).size))));

  // Candidate pool: exercises done in the window that still exist (newest workout first).
  const uses = new Map<string, Use>();
  for (const p of inWindow) {
    const seen = new Map<string, number>();
    for (const e of p.exercises) seen.set(e.id, (seen.get(e.id) ?? 0) + e.sets.length);
    for (const [id, count] of seen) {
      const exercise = byId.get(id);
      if (!exercise) continue;
      const u = uses.get(id);
      if (u) { u.sessions++; u.setCounts.push(count); continue; }
      const lastSets = p.exercises.filter(e => e.id === id).flatMap(e => e.sets.map(s => ({ weight: s.weight, reps: s.reps })));
      uses.set(id, { exercise, group: bigGroupOf(exercise), sessions: 1, last: p.at, setCounts: [count], lastSets });
    }
  }
  if (!uses.size) return null;
  const byUse = (a: Use, b: Use) => b.sessions - a.sessions || b.last - a.last || a.exercise.name.localeCompare(b.exercise.name);
  const pick = <T,>(xs: T[], k: number) => xs[((k % xs.length) + xs.length) % xs.length];

  // Balance order (ignore the active workout: the plan is for a fresh one).
  const ranking = rankBigGroups({ ...state, active: null }, catalog, now);
  const target = Math.min(usual.exercises, uses.size);
  const groupSlots = Math.min(usualGroups, target);
  const focusSlots: { g: (typeof ranking)[number]; options: Use[] }[] = [];
  const missing: string[] = [];
  for (const g of ranking) {
    if (focusSlots.length >= groupSlots) break;
    const options = [...uses.values()].filter(u => u.group === g.id).sort(byUse);
    if (options.length) focusSlots.push({ g, options: options.slice(0, 2) }); else missing.push(g.name);
  }
  const focus: Routine['focus'] = focusSlots.map(f => ({ id: f.g.id, name: f.g.name, daysAgo: f.g.daysAgo }));
  const focusIds = new Set(focus.map(f => f.id));

  // Every combination of each focus group's top-2 lifts (and two ways to fill the rest), scored by
  // how close the volume lands to your usual, with a small cost for not using your go-to lift.
  const plans: { routine: Routine; score: number; key: string }[] = [];
  const combos = 1 << focusSlots.length;
  for (let mask = 0; mask < combos; mask++) for (let rot = 0; rot < 2; rot++) {
    const chosen: { use: Use; reason: string }[] = [];
    let alternates = 0, ok = true;
    focusSlots.forEach((f, i) => {
      const alt = (mask >> i) & 1;
      if (alt && f.options.length < 2) { ok = false; return; }
      alternates += alt;
      chosen.push({ use: f.options[alt], reason: f.g.daysAgo === null ? 'Not trained yet' : f.g.daysAgo <= 0 ? 'Trained today' : `${f.g.daysAgo}d ago` });
    });
    if (!ok) continue;
    // Fill the rest: more for the focus groups or accessories; never groups trained more recently.
    const extras = [...uses.values()].filter(u => !chosen.some(c => c.use === u) && (u.group === null || focusIds.has(u.group))).sort(byUse);
    if (rot && extras.length <= target - chosen.length) continue;
    const pool = rot ? [...extras.slice(1), extras[0]] : extras;
    if (rot) alternates++;
    for (const u of pool) {
      if (chosen.length >= target) break;
      chosen.push({ use: u, reason: u.group ? `More ${BIG_GROUPS.find(g => g.id === u.group)!.name.toLowerCase()}` : 'Accessory' });
    }
    const routine = finish(chosen, focus, usual, missing, windowDays);
    const off = usual.volume > 0 ? Math.abs(routine.totals.volume - usual.volume) / usual.volume : 0;
    plans.push({ routine, score: off + 0.15 * alternates, key: routine.items.map(i => i.exercise.id).sort().join() });
  }
  // Distinct plans only, best first; "Shuffle" walks down the list.
  const seen = new Set<string>();
  const ranked = plans.sort((a, b) => a.score - b.score).filter(p => !seen.has(p.key) && (seen.add(p.key), true));
  return ranked[variant % ranked.length].routine;
}

function finish(chosen: { use: Use; reason: string }[], focus: Routine['focus'], usual: Routine['usual'], missing: string[], windowDays: number): Routine {
  // Order: each focus group's lifts together (balance order), then accessories.
  const order = (c: { use: Use }) => { const i = focus.findIndex(f => f.id === c.use.group); return i < 0 ? focus.length : i; };
  chosen = [...chosen].sort((a, b) => order(a) - order(b));
  // Sets: your usual per exercise, then nudged so the total matches your usual workout.
  const counts = chosen.map(c => Math.min(MAX_SETS_PER_EXERCISE, Math.max(1, Math.round(median(c.use.setCounts)))));
  const goal = Math.max(chosen.length, Math.min(usual.sets, chosen.length * MAX_SETS_PER_EXERCISE));
  let total = counts.reduce((a, b) => a + b, 0);
  for (let guard = 0; total !== goal && guard < 200; guard++) {
    let best = -1;
    if (total < goal) {
      // Add to the lowest-count exercise, focus lifts first.
      counts.forEach((n, i) => { if (n < MAX_SETS_PER_EXERCISE && (best < 0 || n < counts[best])) best = i; });
      if (best < 0) break;
      counts[best]++; total++;
    } else {
      // Remove from the highest-count exercise, accessories (end of list) first.
      for (let i = counts.length - 1; i >= 0; i--) if (counts[i] > 1 && (best < 0 || counts[i] > counts[best])) best = i;
      if (best < 0) break;
      counts[best]--; total--;
    }
  }
  const items: RoutineItem[] = chosen.map((c, i) => {
    const last = c.use.lastSets;
    const sets = Array.from({ length: counts[i] }, (_, k) => ({ ...(last[k] ?? last.at(-1)!) }));
    return { exercise: c.use.exercise, group: c.use.group, reason: c.reason, sets, lastDone: c.use.last };
  });
  const volume = items.reduce((n, it) => n + (ASSISTED_IDS.has(it.exercise.id) ? 0 : it.sets.reduce((v, s) => v + s.weight * s.reps, 0)), 0);
  return { items, totals: { exercises: items.length, sets: total, volume }, usual, focus, missing, windowDays };
}

/** Start a workout from a routine: weights and reps prefilled, nothing marked done. */
export function startRoutine(state: WorkoutState, routine: Routine, now = Date.now()): WorkoutState {
  if (state.active) throw new Error('Finish or discard the current workout first.');
  return {
    ...state,
    active: {
      id: uid(), name: 'Freestyle workout', startedAt: now,
      exercises: routine.items.map(it => ({ id: uid(), exerciseId: it.exercise.id, sets: it.sets.map(s => ({ id: uid(), weight: s.weight, reps: s.reps, done: false })) })),
    },
  };
}
