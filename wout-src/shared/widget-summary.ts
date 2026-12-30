import type { Exercise, SetRow, WorkoutState } from './workout.ts';
import { levels } from './workout.ts';
import { bigGroupOf, rankBigGroups, type BigGroupId } from './big-groups.ts';
import { suggestRoutine } from './routine.ts';
import { setTime } from './training-progress.ts';
import { buildAppearances, buildRecap, recordCount, sessionTime } from './records.ts';
import { pastSessionTitle, shortExerciseName } from './session-title.ts';
import { isAddedWeight, isAssisted, strengthLeaderboard } from './strength.ts';
import { equipmentKind } from './equipment.ts';

const DAY = 86_400_000;

/**
 * Everything the iPhone widget may show, and nothing else: no bodyweight, notes, email or full log.
 * Holds timestamps instead of "days ago", so the widget stays right between saves.
 */
export type WidgetSummary = {
  v: 1;
  /**
   * Big groups, longest since trained first (null = never). `tip`: the usual exercise for it, `top` its heaviest set
   * last time, `recent`: sets per workout over the last 2 weeks as [time, sets].
   */
  groups: { id: BigGroupId; name: string; last: number | null; tip: string | null; top: string | null; recent: [number, number][] }[];
  /** Finished workouts in the last 26 weeks, newest first: [time, 1 if it broke a record, sets]. Records cover 5 weeks. */
  sessions: [number, 0 | 1, number][];
  last: { at: number; title: string; sets: number } | null;
  /** The newest few workouts. */
  log: { at: number; title: string; sets: number; record: 0 | 1 }[];
  /** The app's suggested workout as of the last save: exercise, sets, heaviest planned set. */
  plan: { name: string; short: string; sets: number; top: string }[];
  /** Ranked lifts, featured ones first. `level` 0 = below beginner … 5 = Elite. `next`: what is left to the next level. */
  lifts: { name: string; short: string; max: string; unit: string; set: string; tier: string; level: number; next: string | null; at: number }[];
};

const num = (n: number) => String(Math.round(n));
const doneSets = (s: { exercises: { sets: SetRow[] }[] }) => s.exercises.flatMap(e => e.sets).filter(x => x.done && x.reps >= 1).length;
/** "155 × 8", "+25 × 8", "BW × 8", "30 assist × 8". */
const setText = (e: Exercise, set: { weight: number; reps: number }) =>
  isAssisted(e) ? `${set.weight} assist × ${set.reps}` : isAddedWeight(e) ? `${set.weight ? '+' + set.weight : 'BW'} × ${set.reps}` : `${set.weight} × ${set.reps}`;
/** Heaviest set, most reps breaking ties; for assisted lifts the least help. */
const topSet = <T extends { weight: number; reps: number }>(e: Exercise, sets: T[]) =>
  [...sets].sort((a, b) => (isAssisted(e) ? a.weight - b.weight : b.weight - a.weight) || b.reps - a.reps)[0];

export function widgetSummary(state: WorkoutState, catalog: Exercise[], featured: string[] = [], now = Date.now()): WidgetSummary {
  const byId = new Map(catalog.map(e => [e.id, e]));
  const finished = state.history.filter(s => sessionTime(s) <= now).sort((a, b) => sessionTime(b) - sessionTime(a));
  const trained = [...(state.active ? [state.active] : []), ...finished];
  const groups = rankBigGroups(state, catalog, now).map(g => {
    const tip = g.options[0] ?? null;
    const lastTip = tip && finished.flatMap(s => s.exercises.filter(e => e.exerciseId === tip.id).map(e => e.sets.filter(x => x.done && x.reps >= 1))).find(sets => sets.length);
    const recent = trained.map((s): [number, number] => {
      const sets = s.exercises.filter(e => { const x = byId.get(e.exerciseId); return x && bigGroupOf(x) === g.id; })
        .flatMap(e => e.sets).filter(x => x.done && x.reps >= 1 && setTime(s, x.completedAt) <= now);
      return [sets.length ? Math.max(...sets.map(x => setTime(s, x.completedAt))) : 0, sets.length];
    }).filter(([at, n]) => n > 0 && at >= now - 14 * DAY).slice(0, 14);
    return { id: g.id, name: g.name, last: g.last, tip: tip?.name.slice(0, 60) ?? null, top: tip && lastTip ? setText(tip, topSet(tip, lastTip)) : null, recent };
  }).sort((a, b) => (a.last ?? -1) - (b.last ?? -1));

  const all = buildAppearances(state, byId);
  const sessions = finished.filter(s => sessionTime(s) >= now - 182 * DAY).slice(0, 400).map((s): [number, 0 | 1, number] => {
    const at = sessionTime(s);
    return [at, at >= now - 35 * DAY && recordCount(buildRecap(state, byId, s.id, all)) > 0 ? 1 : 0, doneSets(s)];
  });

  const log = finished.slice(0, 5).map((s, i) => ({ at: sessionTime(s), title: pastSessionTitle(s, byId).slice(0, 80), sets: doneSets(s), record: sessions[i]?.[1] ?? (0 as const) }));
  const last = log[0] ? { at: log[0].at, title: log[0].title, sets: log[0].sets } : null;

  const plan = (suggestRoutine({ ...state, active: null }, catalog, now)?.items ?? []).slice(0, 8)
    .map(i => ({ name: i.exercise.name.slice(0, 60), short: shortExerciseName(i.exercise).slice(0, 30), sets: i.sets.length, top: setText(i.exercise, topSet(i.exercise, i.sets)) }));

  const { ranked } = strengthLeaderboard(state, catalog, now);
  const first = featured.map(id => ranked.find(r => r.exercise.id === id)).filter(r => !!r);
  const lifts = [...new Set([...first, ...ranked])].slice(0, 12).map(r => {
    const { exercise: e, estimatedMax: m, set } = r;
    const added = isAddedWeight(e);
    const names = r.rankingKind === 'tier' ? e.benchmarkTier!.labels : levels;
    const at = names.indexOf(r.percentile.level);
    // Standards are in the lift's own terms (added weight, or minus the assistance), so the gap is always pounds to gain.
    const step = r.standards.findIndex(v => v > m);
    return {
      name: e.name.slice(0, 60),
      short: shortExerciseName(e).slice(0, 30),
      max: added ? (m >= 0 ? '+' + num(m) : num(-m)) : num(m),
      unit: added ? (m >= 0 ? 'lb added' : 'lb assist') : equipmentKind(e) === 'dumbbell' ? 'lb each' : 'lb',
      set: setText(e, set),
      tier: r.percentile.level,
      level: at < 0 ? 0 : Math.max(1, Math.round(((at + 1) / names.length) * 5)),
      next: step >= 0 && names[step] ? `${Math.ceil(r.standards[step] - m)} lb to ${names[step]}` : null,
      at: r.at,
    };
  });
  return { v: 1, groups, sessions, last, log, plan, lifts };
}
