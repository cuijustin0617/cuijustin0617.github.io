import type { Exercise, WorkoutState } from './workout.ts';
import { levels } from './workout.ts';
import { rankBigGroups, type BigGroupId } from './big-groups.ts';
import { buildAppearances, buildRecap, recordCount, sessionTime } from './records.ts';
import { pastSessionTitle } from './session-title.ts';
import { isAddedWeight, isAssisted, strengthLeaderboard } from './strength.ts';
import { equipmentKind } from './equipment.ts';

const DAY = 86_400_000;

/**
 * Everything the iPhone widget may show, and nothing else: no bodyweight, notes, email or full log.
 * Holds timestamps instead of "days ago", so the widget stays right between saves.
 */
export type WidgetSummary = {
  v: 1;
  /** Big groups, longest since trained first (null = never). `tip`: the usual exercise for it. */
  groups: { id: BigGroupId; name: string; last: number | null; tip: string | null }[];
  /** Finished workouts in the last 26 weeks, newest first: [time, 1 if it broke a record]. Records cover 5 weeks. */
  sessions: [number, 0 | 1][];
  last: { at: number; title: string; sets: number } | null;
  /** Ranked lifts, featured ones first. `level` 0 = below beginner … 5 = Elite. */
  lifts: { name: string; max: string; unit: string; set: string; tier: string; level: number; at: number }[];
};

const num = (n: number) => String(Math.round(n));

export function widgetSummary(state: WorkoutState, catalog: Exercise[], featured: string[] = [], now = Date.now()): WidgetSummary {
  const byId = new Map(catalog.map(e => [e.id, e]));
  const groups = rankBigGroups(state, catalog, now)
    .map(g => ({ id: g.id, name: g.name, last: g.last, tip: g.options[0]?.name.slice(0, 60) ?? null }))
    .sort((a, b) => (a.last ?? -1) - (b.last ?? -1));

  const finished = state.history.filter(s => sessionTime(s) <= now).sort((a, b) => sessionTime(b) - sessionTime(a));
  const all = buildAppearances(state, byId);
  const sessions = finished.filter(s => sessionTime(s) >= now - 182 * DAY).slice(0, 400).map((s): [number, 0 | 1] => {
    const at = sessionTime(s);
    return [at, at >= now - 35 * DAY && recordCount(buildRecap(state, byId, s.id, all)) > 0 ? 1 : 0];
  });

  const latest = finished[0];
  const last = latest ? {
    at: sessionTime(latest),
    title: pastSessionTitle(latest, byId).slice(0, 80),
    sets: latest.exercises.flatMap(e => e.sets).filter(s => s.done).length,
  } : null;

  const { ranked } = strengthLeaderboard(state, catalog, now);
  const first = featured.map(id => ranked.find(r => r.exercise.id === id)).filter(r => !!r);
  const lifts = [...new Set([...first, ...ranked])].slice(0, 6).map(r => {
    const { exercise: e, estimatedMax: m, set } = r;
    const added = isAddedWeight(e);
    const names = r.rankingKind === 'tier' ? e.benchmarkTier!.labels : levels;
    const at = names.indexOf(r.percentile.level);
    return {
      name: e.name.slice(0, 60),
      max: added ? (m >= 0 ? '+' + num(m) : num(-m)) : num(m),
      unit: added ? (m >= 0 ? 'lb added' : 'lb assist') : equipmentKind(e) === 'dumbbell' ? 'lb each' : 'lb',
      set: isAssisted(e) ? `${set.weight} assist × ${set.reps}` : added ? `${set.weight ? '+' + set.weight : 'BW'} × ${set.reps}` : `${set.weight} × ${set.reps}`,
      tier: r.percentile.level,
      level: at < 0 ? 0 : Math.max(1, Math.round(((at + 1) / names.length) * 5)),
      at: r.at,
    };
  });
  return { v: 1, groups, sessions, last, lifts };
}
