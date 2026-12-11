import type { Exercise, WorkoutState } from './workout.ts';
import { rankBigGroups, sinceLabel } from './big-groups.ts';
import { shortExerciseName, muscleTitle } from './session-title.ts';
import type { Routine } from './routine.ts';
import { strengthLeaderboard } from './strength.ts';

/**
 * Plain-text context for an LLM. Only what the question needs: recent workouts in compact
 * notation, the balance ranking and (optionally) a plan. No names, emails or account IDs.
 */
export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

const fmtDate = (at: number) => new Date(at).toISOString().slice(0, 10);

export function trainingBrief(state: WorkoutState, catalog: Exercise[], now = Date.now(), maxWorkouts = 8) {
  const byId = new Map(catalog.map(e => [e.id, e]));
  const lines: string[] = [];
  const bw = state.profile.bodyweight;
  lines.push(`Lifter: ${state.profile.sex}${bw ? `, ${Math.round(bw)} lb bodyweight` : ''}. Weights in lb.`);
  const recent = [...state.history].filter(s => (s.finishedAt ?? s.startedAt) <= now)
    .sort((a, b) => (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt)).slice(0, maxWorkouts);
  lines.push(`Recent workouts (newest first, done sets as weight×reps):`);
  for (const s of recent) {
    const parts = s.exercises.map(e => {
      const done = e.sets.filter(x => x.done && x.reps >= 1);
      return done.length ? `${shortExerciseName(byId.get(e.exerciseId), e.exerciseId)} ${done.map(x => `${x.weight}×${x.reps}`).join(', ')}` : '';
    }).filter(Boolean);
    if (parts.length) lines.push(`- ${fmtDate(s.finishedAt ?? s.startedAt)} (${muscleTitle(s, byId)}): ${parts.join('; ')}${s.note ? ` — note: "${s.note.slice(0, 200)}"` : ''}`);
  }
  lines.push('Big muscle groups, trained longest ago first:');
  for (const g of rankBigGroups({ ...state, active: null }, catalog, now)) lines.push(`- ${g.name}: ${sinceLabel(g.daysAgo).toLowerCase()}, ${g.sets7d} sets in 7 days`);
  return lines.join('\n');
}

export function routineText(r: Routine) {
  return [
    `Suggested workout (${r.totals.exercises} exercises, ${r.totals.sets} sets, ${r.totals.volume} lb volume; usual is ${r.usual.exercises} exercises, ${r.usual.sets} sets, ${r.usual.volume} lb):`,
    ...r.items.map(it => `- ${it.exercise.name}: ${it.sets.map(s => `${s.weight}×${s.reps}`).join(', ')} (${it.group ? `${it.group} group, ` : ''}${it.reason.toLowerCase()})`),
  ].join('\n');
}

export const COACH_SYSTEM = 'You are Wout Coach, a concise strength-training coach inside a workout log app. Ground every answer in the data given; '
  + 'if the data cannot answer something, say so briefly. Lead with the answer, then short Markdown bullets or a small table when it helps. '
  + 'Keep answers under 180 words unless asked for more. Give concrete weights in lb and sets × reps. '
  + 'Only suggest exercises from the lifter\'s recent workouts unless they ask for new ones. Flag anything that sounds like pain or injury and suggest seeing a professional.';

/** Best estimated 1RM per ranked lift, with the strength level. */
export function strengthSummary(state: WorkoutState, catalog: Exercise[], now = Date.now(), max = 14) {
  const board = strengthLeaderboard(state, catalog, now);
  if (!board.ranked.length) return '';
  return ['Strength (best estimated 1RM · the set behind it · level vs. lifters at this bodyweight):',
    ...board.ranked.slice(0, max).map(r => `- ${r.exercise.name}: ${Math.round(r.estimatedMax)} lb from ${r.set.weight}×${r.set.reps} on ${fmtDate(r.at)} · ${r.percentile.level}${r.rankingKind === 'percentile' ? ` (${Math.round(r.percentile.value)}th pct)` : ''}`)].join('\n');
}

function activeText(state: WorkoutState, catalog: Exercise[]) {
  const a = state.active;
  if (!a || !a.exercises.length) return '';
  const byId = new Map(catalog.map(e => [e.id, e]));
  return ['Workout in progress right now:', ...a.exercises.map(e => `- ${byId.get(e.exerciseId)?.name ?? e.exerciseId}: ${e.sets.map(s => `${s.weight}×${s.reps}${s.done ? ' ✓' : ''}`).join(', ')}`)].join('\n');
}

/** First message of a coach chat: everything the coach knows, then the question. */
export function coachMessages(state: WorkoutState, catalog: Exercise[], question: string, opts: { routine?: Routine | null; now?: number } = {}): ChatMessage[] {
  const now = opts.now ?? Date.now();
  const parts = [trainingBrief(state, catalog, now), strengthSummary(state, catalog, now), activeText(state, catalog), opts.routine ? routineText(opts.routine) : ''].filter(Boolean);
  return [
    { role: 'system', content: COACH_SYSTEM },
    { role: 'user', content: `${parts.join('\n\n')}\n\nQuestion: ${question}` },
  ];
}

export function routineMessages(state: WorkoutState, catalog: Exercise[], routine: Routine, question: string, now = Date.now()): ChatMessage[] {
  return [
    { role: 'system', content: COACH_SYSTEM },
    { role: 'user', content: `${trainingBrief(state, catalog, now)}\n\n${routineText(routine)}\n\nOnly suggest exercises from my recent workouts unless I ask otherwise.\n\nQuestion: ${question}` },
  ];
}

/** One paste-able prompt, for using any chat assistant before the in-app AI is connected. */
export const asPrompt = (messages: ChatMessage[]) => messages.map(m => (m.role === 'system' ? m.content : m.content)).join('\n\n');
