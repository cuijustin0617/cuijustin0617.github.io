import { emptyState, type Session, type WorkoutState } from '../shared/workout.ts';

const DAY = 86_400_000;
/** Made-up training log: 3 to 4 workouts a week for `weeks` weeks, ending the day before `now`. */
export function sampleState(now: number, weeks = 12): WorkoutState {
  const plans: [string, number, number][][] = [
    [['bench-press', 145, 6], ['incline-dumbbell-bench-press', 50, 8], ['pull-ups', 10, 6]],
    [['squat', 205, 5], ['romanian-deadlift', 155, 8]],
    [['lat-pulldown', 130, 8], ['machine-row', 120, 10], ['dumbbell-shoulder-press', 45, 8]],
    [['bench-press', 150, 5], ['machine-row', 125, 8]],
  ];
  const history: Session[] = [];
  let n = 0;
  for (let back = weeks * 7; back >= 1; back--) {
    if (![1, 3, 5].includes(back % 7) && back % 14 !== 6) continue;
    const at = now - back * DAY, plan = plans[n % plans.length], gain = Math.floor(n / 6) * 5;
    history.push({ id: `s${n}`, name: 'Freestyle workout', startedAt: at - 3_600_000, finishedAt: at,
      exercises: plan.filter(([id]) => !(back < 10 && id === 'romanian-deadlift')).map(([id, w, r], i) => ({ id: `s${n}e${i}`, exerciseId: id, sets: [0, 1, 2].map(k => ({ id: `s${n}e${i}k${k}`, weight: w + gain, reps: r, done: true, completedAt: at - 60_000 * (30 - i * 3 - k) })) })) });
    n++;
  }
  return { ...emptyState(), history, bodyweights: [{ id: 'bw', weight: 165, recordedAt: now - 40 * DAY }], profile: { sex: 'male', bodyweight: 165 } };
}
