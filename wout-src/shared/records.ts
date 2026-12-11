import type { Exercise, Session, WorkoutState } from './workout.ts';
import { ASSISTED_IDS, levels } from './workout.ts';
import { bodyweightAt, bodyweightStandards, effectiveLoad, isAddedWeight, isAssisted, latestBodyweight, oneRepMax, percentile, repMaxFromOneRepMax, tierRating } from './strength.ts';
import { goalEquivalent, goalTime, localDate, chartDay } from './progress-goals.ts';
import { setTime } from './training-progress.ts';
import { realism, weeklyRate, weeksUntil, onTrack, ceilTo, LIFT_SCALE, type Realism } from './goal-math.ts';

/**
 * Post-workout recap cards. Every comparison uses only workouts finished BEFORE the session
 * being recapped, so a recap opened later from History says exactly what it said on the day.
 */
const DAY = 86_400_000;
export const sessionTime = (s: Session) => s.finishedAt ?? s.startedAt;

export const VOLUME_WINDOW = 10;      // compare exercise / workout volume with your last N
export const MIN_PRIOR_APPEARANCES = 2;
export const MIN_PRIOR_WORKOUTS = 3;
export const JUMP_WINDOWS = [30, 60, 90];
export const MIN_JUMP = 5;            // percentile points
export const NEAR_MISS_RATIO = 0.9;
export const MAX_CARDS = 12;

type SetRef = { weight: number; reps: number };
type Rating = { value: number; level: string; levelIndex: number; kind: 'percentile' | 'proxy' | 'tier'; labels: string[]; standards: number[] };

/** One exercise within one finished workout. */
export type Appearance = {
  sessionId: string; at: number; volume: number; sets: number;
  maxWeight: number; maxWeightSet: SetRef;
  bestE1rm: number | null; bestE1rmSet: SetRef | null;
};

export type RecapCard =
  | { kind: 'summary'; id: string; sets: number; exercises: number; volume: number; records: number;
      rows: { exerciseId: string; best: SetRef; badge: 'PR' | 'NEW' | null }[] }
  | { kind: 'levelup'; id: string; exerciseId: string; from: string; to: string; rating: Rating; next: { level: string; e1rm: number; gap: number } | null; refBw: number }
  | { kind: 'jump'; id: string; exerciseId: string; fromPct: number; toPct: number; days: number; sinceLabel: string; estimate: boolean; refBw: number }
  | { kind: 'e1rm'; id: string; exerciseId: string; value: number; from: SetRef; previous: number; pctFrom: number | null; pctTo: number | null; estimate: boolean; refBw: number | null }
  | { kind: 'heaviest'; id: string; exerciseId: string; set: SetRef; previous: { weight: number; at: number }; trend: number[] }
  | { kind: 'goal'; id: string; exerciseId: string; target: SetRef; date: string; best: number; targetE1rm: number; pct: number; status: Realism; need: number; pace: number; todayBest: SetRef }
  | { kind: 'exVolume'; id: string; exerciseId: string; volume: number; sets: number; window: number; previousBest: number; allTime: boolean }
  | { kind: 'workout'; id: string; metric: 'volume' | 'sets'; value: number; window: number; previousBest: number }
  | { kind: 'consistency'; id: string; workouts14: number; weekStreak: number; calendar: ('done' | 'today' | 'rest' | 'future')[] }
  | { kind: 'nearMiss'; id: string; exerciseId: string; value: number; best: number; short: number; suggestions: SetRef[] };

export const RECORD_KINDS: RecapCard['kind'][] = ['levelup', 'jump', 'e1rm', 'heaviest', 'exVolume', 'workout'];

function setE1rm(state: WorkoutState, exercise: Exercise, weight: number, reps: number, at: number): number | null {
  if (isAddedWeight(exercise)) {
    const bw = bodyweightAt(state, at);
    if (bw === null) return null;
    const load = effectiveLoad(exercise, weight) + bw;
    if (load <= 0) return null;
    const total = oneRepMax(load, reps);
    return total === null ? null : total - bw;
  }
  const v = oneRepMax(weight, reps);
  return v !== null && v > 0 ? v : null;
}

/** Per-exercise appearances across finished workouts, oldest first. */
export function buildAppearances(state: WorkoutState, byId: Map<string, Exercise>): Map<string, Appearance[]> {
  const map = new Map<string, Appearance[]>();
  for (const session of state.history) {
    const at = sessionTime(session);
    const merged = new Map<string, Appearance>();
    for (const logged of session.exercises) {
      const exercise = byId.get(logged.exerciseId);
      for (const set of logged.sets) {
        if (!set.done || set.reps < 1) continue;
        const a = merged.get(logged.exerciseId) ?? { sessionId: session.id, at, volume: 0, sets: 0, maxWeight: -1, maxWeightSet: { weight: 0, reps: 0 }, bestE1rm: null, bestE1rmSet: null };
        if (!exercise || !isAssisted(exercise)) a.volume += set.weight * set.reps;
        a.sets += 1;
        if (set.weight > a.maxWeight || (set.weight === a.maxWeight && set.reps > a.maxWeightSet.reps)) { a.maxWeight = set.weight; a.maxWeightSet = { weight: set.weight, reps: set.reps }; }
        const e = exercise ? setE1rm(state, exercise, set.weight, set.reps, setTime(session, set.completedAt)) : null;
        if (e !== null && (a.bestE1rm === null || e > a.bestE1rm)) { a.bestE1rm = e; a.bestE1rmSet = { weight: set.weight, reps: set.reps }; }
        merged.set(logged.exerciseId, a);
      }
    }
    for (const [id, a] of merged) map.set(id, [...(map.get(id) ?? []), a]);
  }
  for (const list of map.values()) list.sort((a, b) => a.at - b.at);
  return map;
}

function rate(exercise: Exercise, e1rm: number, sex: string, bw: number | null): Rating | null {
  if (bw === null) return null;
  const st = bodyweightStandards(exercise, sex, bw);
  if (!st) return null;
  if (exercise.benchmarkTier) {
    const labels = exercise.benchmarkTier.labels;
    const t = tierRating(e1rm, st.values, labels);
    return { value: t.value, level: t.level, levelIndex: e1rm < st.values[0] ? -1 : labels.indexOf(t.level), kind: 'tier', labels, standards: st.values };
  }
  const p = percentile(e1rm, st.values);
  return { value: p.value, level: p.level, levelIndex: levels.indexOf(p.level), kind: exercise.benchmarkProxy?.scale ? 'proxy' : 'percentile', labels: levels, standards: st.values };
}

const maxBy = (list: Appearance[], f: (a: Appearance) => number | null) => list.reduce<number | null>((m, a) => { const v = f(a); return v !== null && (m === null || v > m) ? v : m; }, null);
const startOfDay = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
const startOfWeek = (at: number) => { const d = new Date(startOfDay(at)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };

export function buildRecap(state: WorkoutState, byId: Map<string, Exercise>, sessionId: string, all = buildAppearances(state, byId)): RecapCard[] {
  const session = state.history.find(s => s.id === sessionId);
  if (!session) return [];
  const t = sessionTime(session);
  const refBw = bodyweightAt(state, t) ?? latestBodyweight(state);
  const sex = state.profile.sex;
  const cards: RecapCard[] = [];
  const prBadge = new Set<string>(), firstTime = new Set<string>();
  const thisSession = new Map<string, Appearance>();
  // Workout order (not map order), so a recap never reshuffles when later workouts are added.
  for (const logged of session.exercises) {
    if (thisSession.has(logged.exerciseId)) continue;
    const a = all.get(logged.exerciseId)?.find(x => x.sessionId === sessionId);
    if (a) thisSession.set(logged.exerciseId, a);
  }
  const priorOf = (id: string) => (all.get(id) ?? []).filter(a => a.at < t && a.sessionId !== sessionId);

  const levelups: RecapCard[] = [], jumps: RecapCard[] = [], e1rms: RecapCard[] = [], heaviest: RecapCard[] = [], volumes: RecapCard[] = [], goals: RecapCard[] = [];
  let anyCloseCall: { exerciseId: string; ratio: number; value: number; best: number; set: SetRef } | null = null;

  for (const [exerciseId, now] of thisSession) {
    const exercise = byId.get(exerciseId);
    const prior = priorOf(exerciseId);
    if (!exercise) continue;
    if (!prior.length) { firstTime.add(exerciseId); continue; }

    // Heaviest weight ever (added load for weighted bodyweight moves). Zero-load sets never count.
    const priorMax = maxBy(prior, a => a.maxWeight);
    if (!isAssisted(exercise) && priorMax !== null && now.maxWeight > priorMax && now.maxWeight > 0) {
      const at = prior.filter(a => a.maxWeight === priorMax).at(-1)!.at;
      heaviest.push({ kind: 'heaviest', id: 'heavy-' + exerciseId, exerciseId, set: now.maxWeightSet, previous: { weight: priorMax, at }, trend: [...prior.slice(-6).map(a => a.maxWeight), now.maxWeight] });
      prBadge.add(exerciseId);
    }

    // Best estimated 1RM ever.
    const priorBest = maxBy(prior, a => a.bestE1rm);
    if (now.bestE1rm !== null && priorBest !== null) {
      if (now.bestE1rm > priorBest + 1e-9) {
        prBadge.add(exerciseId);
        const rNew = rate(exercise, now.bestE1rm, sex, refBw), rOld = rate(exercise, priorBest, sex, refBw);
        const pctOk = rNew && rOld && rNew.kind !== 'tier';
        e1rms.push({ kind: 'e1rm', id: 'e1rm-' + exerciseId, exerciseId, value: now.bestE1rm, from: now.bestE1rmSet!, previous: priorBest,
          pctFrom: pctOk ? rOld!.value : null, pctTo: pctOk ? rNew!.value : null, estimate: rNew?.kind === 'proxy', refBw });

        // Level up: crossing a tier boundary, same reference bodyweight for both sides.
        if (rNew && rOld && rNew.levelIndex > rOld.levelIndex && rNew.levelIndex >= 0) {
          const nextIndex = rNew.levelIndex + 1;
          const next = nextIndex < rNew.standards.length ? { level: rNew.labels[nextIndex], e1rm: rNew.standards[nextIndex], gap: rNew.standards[nextIndex] - now.bestE1rm } : null;
          levelups.push({ kind: 'levelup', id: 'level-' + exerciseId, exerciseId, from: rOld.levelIndex < 0 ? 'Below ' + rNew.labels[0].toLowerCase() : rOld.level, to: rNew.level, rating: rNew, next, refBw: refBw! });
        }

        // Percentile jump vs. best-to-date at an earlier date (running max, never a single weak day).
        if (rNew && rNew.kind !== 'tier' && refBw !== null) {
          const pctOf = (e: number) => rate(exercise, e, sex, refBw)!.value;
          let found: { from: number; days: number; label: string } | null = null;
          for (const days of JUMP_WINDOWS) {
            const base = maxBy(prior.filter(a => a.at <= t - days * DAY), a => a.bestE1rm);
            if (base === null) continue;
            const from = pctOf(base);
            if (rNew.value - from >= MIN_JUMP) { found = { from, days, label: `${days} days` }; break; }
          }
          if (!found) {
            const first = prior.find(a => a.bestE1rm !== null);
            const days = first ? Math.floor((t - first.at) / DAY) : 0;
            if (first && days >= 14) {
              const from = pctOf(first.bestE1rm!);
              if (rNew.value - from >= MIN_JUMP) found = { from, days, label: 'since your first log' };
            }
          }
          if (found) jumps.push({ kind: 'jump', id: 'jump-' + exerciseId, exerciseId, fromPct: found.from, toPct: rNew.value, days: found.days, sinceLabel: found.label, estimate: rNew.kind === 'proxy', refBw });
        }
      } else if (now.bestE1rm < priorBest - 1e-9 && now.bestE1rm >= priorBest * NEAR_MISS_RATIO) {
        const ratio = now.bestE1rm / priorBest;
        if (!anyCloseCall || ratio > anyCloseCall.ratio) anyCloseCall = { exerciseId, ratio, value: now.bestE1rm, best: priorBest, set: now.bestE1rmSet! };
      }
    }

    // Most volume for this exercise across its last N appearances.
    const window = prior.slice(-VOLUME_WINDOW);
    if (window.length >= MIN_PRIOR_APPEARANCES && now.volume > 0) {
      const best = Math.max(...window.map(a => a.volume));
      if (now.volume > best) {
        const allBest = Math.max(...prior.map(a => a.volume));
        volumes.push({ kind: 'exVolume', id: 'vol-' + exerciseId, exerciseId, volume: now.volume, sets: now.sets, window: window.length, previousBest: best, allTime: now.volume > allBest });
      }
    }
  }

  // Goal progress for active goals that include a lift done today.
  const seenGoalLift = new Set<string>();
  for (const goal of [...(state.progressGoals ?? [])].sort((a, b) => a.date.localeCompare(b.date))) {
    if (goal.date < localDate(t)) continue;
    for (const lift of goal.lifts) {
      const exercise = byId.get(lift.exerciseId), today = thisSession.get(lift.exerciseId);
      if (!exercise || !today || seenGoalLift.has(lift.exerciseId)) continue;
      seenGoalLift.add(lift.exerciseId);
      const bw = goal.bodyweight ?? refBw;
      const targetE1rm = goalEquivalent(lift, exercise, bw);
      const series = (all.get(lift.exerciseId) ?? []).filter(a => a.at <= t && a.bestE1rm !== null);
      if (targetE1rm === null || !series.length) continue;
      const best = Math.max(...series.map(a => a.bestE1rm!));
      let running = -Infinity;
      const points = series.map(a => ({ at: a.at, value: (running = Math.max(running, a.bestE1rm!)) }));
      const r = realism(best, targetE1rm, weeksUntil(goalTime(goal.date), chartDay(t)), weeklyRate(points, t), 1, LIFT_SCALE);
      goals.push({ kind: 'goal', id: `goal-${goal.date}-${lift.exerciseId}`, exerciseId: lift.exerciseId, target: { weight: lift.weight, reps: lift.reps }, date: goal.date,
        best, targetE1rm, pct: Math.min(1, best / targetE1rm), status: r.category, need: r.need, pace: r.pace, todayBest: today.bestE1rmSet ?? today.maxWeightSet });
    }
  }

  // Biggest workout (total volume, else total sets) of your last N workouts.
  const priorSessions = state.history.filter(s => s.id !== sessionId && sessionTime(s) < t).sort((a, b) => sessionTime(b) - sessionTime(a)).slice(0, VOLUME_WINDOW);
  const doneSets = (s: Session) => s.exercises.flatMap(e => e.sets).filter(x => x.done && x.reps >= 1);
  const vol = (s: Session) => s.exercises.filter(e => !ASSISTED_IDS.has(e.exerciseId)).flatMap(e => e.sets).filter(x => x.done && x.reps >= 1).reduce((n, x) => n + x.weight * x.reps, 0);
  const totalSets = doneSets(session).length, totalVolume = vol(session);
  const workoutCards: RecapCard[] = [];
  if (priorSessions.length >= MIN_PRIOR_WORKOUTS) {
    const bestVol = Math.max(...priorSessions.map(vol)), bestSets = Math.max(...priorSessions.map(s => doneSets(s).length));
    if (totalVolume > bestVol && totalVolume > 0) workoutCards.push({ kind: 'workout', id: 'workout', metric: 'volume', value: totalVolume, window: priorSessions.length, previousBest: bestVol });
    else if (totalSets > bestSets) workoutCards.push({ kind: 'workout', id: 'workout', metric: 'sets', value: totalSets, window: priorSessions.length, previousBest: bestSets });
  }

  // Consistency: shown whenever you're in a rhythm (not a record).
  const times = state.history.filter(s => sessionTime(s) <= t).map(sessionTime);
  const workouts14 = times.filter(x => x > t - 14 * DAY).length;
  const perWeek = new Map<number, number>();
  for (const x of times) perWeek.set(startOfWeek(x), (perWeek.get(startOfWeek(x)) ?? 0) + 1);
  let week = startOfWeek(t), streak = 0;
  if ((perWeek.get(week) ?? 0) < 2) week = startOfWeek(week - DAY); // the current week may still be in progress
  while ((perWeek.get(week) ?? 0) >= 2) { streak++; week = startOfWeek(week - DAY); }
  const days = new Set(times.map(startOfDay));
  const calStart = startOfWeek(t) - 14 * DAY, today = startOfDay(t);
  const calendar = Array.from({ length: 21 }, (_, i) => {
    const d = startOfDay(calStart + i * DAY + 12 * 3_600_000);
    return d > today ? 'future' as const : d === today ? 'today' as const : days.has(d) ? 'done' as const : 'rest' as const;
  });
  const consistency: RecapCard[] = workouts14 >= 4 || streak >= 2 ? [{ kind: 'consistency', id: 'consistency', workouts14, weekStreak: streak, calendar }] : [];

  const records = e1rms.length + heaviest.length + volumes.length + workoutCards.length + goals.filter(g => g.kind === 'goal' && g.status === 'reached').length;

  // Near miss only when nothing else was a record.
  const nearMiss: RecapCard[] = [];
  if (!records && anyCloseCall) {
    const exercise = byId.get(anyCloseCall.exerciseId)!;
    const bwArg = exercise.category === 'Bodyweight' || isAddedWeight(exercise) ? (refBw ?? 0) : 0;
    const step = 5;
    const suggestions: SetRef[] = [];
    for (const reps of [...new Set([Math.min(Math.max(anyCloseCall.set.reps, 1), 12), Math.max(1, Math.min(anyCloseCall.set.reps, 12) - 2)])]) {
      const need = repMaxFromOneRepMax(anyCloseCall.best + 0.01, reps, bwArg);
      if (need === null) continue;
      let weight = Math.max(0, ceilTo(need, step));
      // Guarantee the suggestion really beats the record under the same formula.
      while ((setE1rm(state, exercise, weight, reps, t) ?? 0) <= anyCloseCall.best) weight += step;
      suggestions.push({ weight, reps });
    }
    nearMiss.push({ kind: 'nearMiss', id: 'near', exerciseId: anyCloseCall.exerciseId, value: anyCloseCall.value, best: anyCloseCall.best, short: anyCloseCall.best - anyCloseCall.value, suggestions });
  }

  // Summary first: best (heaviest) set per exercise, PR / first-time badges.
  const rows = [...thisSession.entries()].sort((a, b) => session.exercises.findIndex(e => e.exerciseId === a[0]) - session.exercises.findIndex(e => e.exerciseId === b[0]))
    .map(([exerciseId, a]) => ({ exerciseId, best: a.maxWeightSet, badge: prBadge.has(exerciseId) ? 'PR' as const : firstTime.has(exerciseId) ? 'NEW' as const : null }));
  cards.push({ kind: 'summary', id: 'summary', sets: totalSets, exercises: thisSession.size, volume: totalVolume, records, rows });

  // Record cards are never dropped. Extras (celebrations, goal progress, consistency) fill up to MAX_CARDS.
  const recordCards = [...e1rms, ...heaviest, ...goals.filter(g => g.kind === 'goal' && g.status === 'reached'), ...volumes, ...workoutCards];
  const extras = [...levelups, ...jumps, ...goals.filter(g => g.kind === 'goal' && g.status !== 'reached'), ...consistency, ...nearMiss];
  const room = Math.max(0, MAX_CARDS - 1 - recordCards.length);
  const keptExtras = new Set(extras.slice(0, room));
  const order = [...levelups, ...jumps, ...e1rms, ...heaviest, ...goals, ...volumes, ...workoutCards, ...consistency, ...nearMiss];
  cards.push(...order.filter(c => recordCards.includes(c) || keptExtras.has(c)));
  return cards;
}

/** Record symbols, grouped: strength (heaviest / 1RM), milestone (level up / jump), volume, goal, streak. */
export type RecordCategories = { strength: number; milestone: number; volume: number; goal: number; streak: boolean };
export const CATEGORY_OF: Partial<Record<RecapCard['kind'], keyof Omit<RecordCategories, 'streak'>>> = {
  e1rm: 'strength', heaviest: 'strength', levelup: 'milestone', jump: 'milestone', exVolume: 'volume', workout: 'volume',
};
export function recordCategories(cards: RecapCard[]): RecordCategories {
  const c: RecordCategories = { strength: 0, milestone: 0, volume: 0, goal: 0, streak: false };
  for (const card of cards) {
    const k = CATEGORY_OF[card.kind];
    if (k) c[k]++;
    else if (card.kind === 'goal' && card.status === 'reached') c.goal++;
    else if (card.kind === 'consistency') c.streak = true;
  }
  return c;
}

export const recordCount = (cards: RecapCard[]) => (cards[0]?.kind === 'summary' ? cards[0].records : 0);
export const goalOnTrack = (status: Realism) => onTrack(status);
