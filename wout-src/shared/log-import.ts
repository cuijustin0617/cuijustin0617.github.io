import type { Exercise, Session, WorkoutState } from './workout.ts';
import { dateInputValue, notInFuture, setSessionDate, uid } from './workout.ts';
import { DEFAULT_SESSION_NAME } from './session-title.ts';
import { equipmentKind } from './equipment.ts';

/**
 * Import a workout from rough notes (photos of handwriting / typed notes, or pasted text).
 * Claude reads the notes with the lifter's own exercise history as context, asks short follow-up
 * questions when a guess would likely be wrong, then proposes workouts. Nothing is saved until the
 * lifter reviews each one in the normal workout editor and taps Finish.
 */

export const MAX_IMPORT_IMAGES = 4;
export const MAX_QUESTION_ROUNDS = 3;

export const IMPORT_SYSTEM = `You turn a lifter's rough workout notes (photos of handwriting or typed notes, or pasted text) into workout logs for the Wout app. Reply only with JSON that matches the schema.

Decide the status:
- "questions" when something important is unclear and a wrong guess would change the log: which exercise, dumbbell vs barbell vs machine, kg vs lb, band/machine assistance amount, or what the numbers mean. Ask at most 4 short questions, each with 2-4 likely answers in "options" when possible. Don't ask what the lifter's history already makes clear. Return workouts: [] and notes: [] with questions.
- "proposal" otherwise. Return questions: [].

Exercises:
- exerciseId must be an id from the lists given. Strongly prefer exercises this lifter already logs (the first list); use the library only when none of those fit. If nothing fits, use "" and copy what was written into "written".
- "written" is always the lifter's own words for that exercise, short.

Weights (the app stores lb):
- Convert kg to lb (x 2.2046) and round to the nearest 0.5 lb.
- Dumbbell exercises: weight of one dumbbell. "15s" means 15 lb dumbbells.
- Barbell: total weight including the bar. If plates are given per side, add a 45 lb bar unless told otherwise, and say so in notes.
- Machines and cables: the number on the stack.
- Pull-ups, chin-ups, dips: weight is extra load (0 for bodyweight).
- Band or machine assisted pull-ups/dips: use the assisted exercise; weight is the assistance in lb. If the amount isn't known, ask (a band's rating, or the machine's counterweight).

Sets and reps:
- "135x5x3" means 3 sets of 5 reps at 135. "x6x3" means 6 reps, 3 sets. "10x,3x" means 10 reps, 3 sets.
- A line with only numbers under an exercise (e.g. "12.5 x6x1") is more sets of that same exercise.
- List every set separately in "sets". Reps are whole numbers of at least 1.
- Shorthand: bss = Bulgarian split squat, rdl = Romanian deadlift, ohp = overhead press, sus = suspected/unclear.

Workouts:
- Each heading or separate day is its own workout. "label" is the heading (e.g. "Arms push").
- "date" is YYYY-MM-DD only if a date is written or clearly implied (e.g. "yesterday"); otherwise "".
- "note": the lifter's remarks that aren't sets (e.g. "shoulder press: can go up soon", "BSS: next week 25"), short; "" if none.
- "notes" (top level): each assumption you made, short.`;

/** Schema the server asks Claude to follow (kept in sync with supabase/functions/ai). */
export const IMPORT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['status', 'questions', 'workouts', 'notes'],
  properties: {
    status: { type: 'string', enum: ['questions', 'proposal'] },
    questions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'question', 'options'],
      properties: { id: { type: 'string' }, question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } } } },
    workouts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['label', 'date', 'note', 'exercises'],
      properties: { label: { type: 'string' }, date: { type: 'string' }, note: { type: 'string' },
        exercises: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['exerciseId', 'written', 'sets'],
          properties: { exerciseId: { type: 'string' }, written: { type: 'string' },
            sets: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['weight', 'reps'],
              properties: { weight: { type: 'number' }, reps: { type: 'integer' } } } } } } } } } },
    notes: { type: 'array', items: { type: 'string' } },
  },
} as const;

export type DraftSet = { weight: number; reps: number };
export type DraftExercise = { exerciseId: string; written: string; sets: DraftSet[] };
export type Unmatched = { written: string; sets: DraftSet[] };
export type Draft = { id: string; label: string; date: string; note: string; exercises: DraftExercise[]; unmatched: Unmatched[] };
export type ImportQuestion = { id: string; question: string; options: string[] };
export type ImportReply =
  | { status: 'questions'; questions: ImportQuestion[]; notes: string[] }
  | { status: 'proposal'; workouts: Draft[]; notes: string[] };

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const fmtSets = (sets: DraftSet[]) => {
  // "135×5 ×3" for runs of identical sets.
  const out: string[] = [];
  for (let i = 0; i < sets.length;) {
    let j = i; while (j < sets.length && sets[j].weight === sets[i].weight && sets[j].reps === sets[i].reps) j++;
    out.push(`${sets[i].weight}×${sets[i].reps}${j - i > 1 ? ` ×${j - i}` : ''}`); i = j;
  }
  return out.join(', ');
};
export const draftSetsText = fmtSets;

/** The lifter's exercises (most logged first) and the library, as compact lines for Claude. */
export function importContext(state: WorkoutState, catalog: Exercise[], now = Date.now()) {
  const byId = new Map(catalog.map(e => [e.id, e]));
  const use = new Map<string, { n: number; last: number; sets: DraftSet[] }>();
  for (const s of state.history) {
    const at = s.finishedAt ?? s.startedAt;
    if (at > now) continue;
    for (const e of s.exercises) {
      const done = e.sets.filter(x => x.done && x.reps >= 1);
      if (!done.length || !byId.has(e.exerciseId)) continue;
      const u = use.get(e.exerciseId) ?? { n: 0, last: 0, sets: [] };
      u.n++;
      if (at > u.last) { u.last = at; u.sets = done.map(x => ({ weight: x.weight, reps: x.reps })); }
      use.set(e.exerciseId, u);
    }
  }
  const mine = [...use].sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last).slice(0, 60);
  const kind = (e: Exercise) => (e.benchmarkLoad === 'assistance' ? 'assisted: weight = assistance lb' : equipmentKind(e));
  const lines = [
    `Today is ${dateInputValue(now)}. Lifter: ${state.profile.sex}${state.profile.bodyweight ? `, ${Math.round(state.profile.bodyweight)} lb bodyweight` : ''}.`,
    '',
    `Exercises this lifter logs, most used first (id | name | equipment | times logged | last done | last sets as lb×reps):`,
    ...(mine.length ? mine.map(([id, u]) => { const e = byId.get(id)!; return `${id} | ${e.name} | ${kind(e)} | ${u.n} | ${dateInputValue(u.last)} | ${fmtSets(u.sets)}`; }) : ['(none yet)']),
    '',
    'Exercise library (id | name | equipment):',
    ...catalog.filter(e => !use.has(e.id)).map(e => `${e.id} | ${e.name} | ${kind(e)}`),
  ];
  return lines.join('\n');
}

/** Validate and tidy Claude's reply. Unknown exercises are kept aside, never guessed. */
export function parseImportReply(text: string, catalog: Exercise[], now = Date.now()): ImportReply {
  let raw: any;
  try { raw = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); }
  catch { const m = text.match(/\{[\s\S]*\}/); if (!m) throw new Error('Could not read the AI reply.'); raw = JSON.parse(m[0]); }
  if (!raw || typeof raw !== 'object') throw new Error('Could not read the AI reply.');
  const notes = (Array.isArray(raw.notes) ? raw.notes : []).map((n: unknown) => str(n, 300)).filter(Boolean).slice(0, 12);
  const questions: ImportQuestion[] = (Array.isArray(raw.questions) ? raw.questions : []).slice(0, 6).map((q: any, i: number) => ({
    id: str(q?.id, 40) || `q${i + 1}`, question: str(q?.question, 300),
    options: (Array.isArray(q?.options) ? q.options : []).map((o: unknown) => str(o, 80)).filter(Boolean).slice(0, 5),
  })).filter((q: ImportQuestion) => q.question);
  if (raw.status === 'questions' && questions.length) return { status: 'questions', questions, notes };

  const ids = new Map(catalog.map(e => [e.id, e]));
  const today = dateInputValue(now);
  const workouts: Draft[] = (Array.isArray(raw.workouts) ? raw.workouts : []).slice(0, 7).map((w: any, i: number) => {
    const exercises: DraftExercise[] = [], unmatched: Unmatched[] = [];
    for (const e of (Array.isArray(w?.exercises) ? w.exercises : []).slice(0, 30)) {
      const exercise = ids.get(str(e?.exerciseId, 80));
      const sets: DraftSet[] = (Array.isArray(e?.sets) ? e.sets : []).slice(0, 30).flatMap((s: any) => {
        let weight = Number(s?.weight), reps = Number(s?.reps);
        if (!Number.isFinite(weight) || !Number.isFinite(reps)) return [];
        reps = Math.round(reps);
        weight = Math.round(Math.abs(weight) * 2) / 2; // assistance is stored as a positive number
        return reps >= 1 && reps <= 999 && weight <= 3000 ? [{ weight, reps }] : [];
      });
      const written = str(e?.written, 120);
      if (exercise && sets.length) {
        // Same exercise twice in one workout: merge into one card, in order.
        const prev = exercises.find(x => x.exerciseId === exercise.id);
        if (prev) prev.sets.push(...sets); else exercises.push({ exerciseId: exercise.id, written, sets });
      } else if (written || sets.length) unmatched.push({ written: written || str(e?.exerciseId, 80) || 'Unknown exercise', sets });
    }
    const wd = str(w?.date, 10);
    const real = /^(\d{4})-(\d{2})-(\d{2})$/.exec(wd) && dateInputValue(new Date(Number(wd.slice(0, 4)), Number(wd.slice(5, 7)) - 1, Number(wd.slice(8, 10)), 12).getTime()) === wd;
    const date = real && wd <= today ? wd : '';
    return { id: `d${i}-${Math.random().toString(36).slice(2, 8)}`, label: str(w?.label, 60) || `Workout ${i + 1}`, date, note: str(w?.note, 500), exercises, unmatched };
  }).filter((d: Draft) => d.exercises.length || d.unmatched.length);
  if (!workouts.length) {
    if (questions.length) return { status: 'questions', questions, notes };
    throw new Error('No workouts found in those notes. Try a clearer photo, or type them in.');
  }
  return { status: 'proposal', workouts, notes };
}

/** An editable workout from a reviewed draft: sets already done, dated, never in the future. */
export function draftToSession(draft: Draft, now = Date.now()): Session {
  const unmatched = draft.unmatched.map(u => `Not matched: ${u.written}${u.sets.length ? ` ${fmtSets(u.sets)}` : ''}`);
  const note = [draft.note, ...unmatched].filter(Boolean).join('\n').slice(0, 2000);
  const session: Session = {
    id: uid(), name: DEFAULT_SESSION_NAME, startedAt: now,
    exercises: draft.exercises.map(e => ({ id: uid(), exerciseId: e.exerciseId, sets: e.sets.map(s => ({ id: uid(), weight: s.weight, reps: s.reps, done: true })) })),
    ...(note ? { note } : {}),
  };
  const date = draft.date || dateInputValue(now);
  const dated = setSessionDate(session, date);
  // A past day gets an evening time so it sorts after anything else logged that day.
  const evening = date < dateInputValue(now) ? (() => { const d = new Date(dated.startedAt); d.setHours(18, 0, 0, 0); return d.getTime(); })() : dated.startedAt;
  return notInFuture({ ...dated, startedAt: Math.min(evening, now) }, now);
}

/** Build the follow-up message after the lifter answers Claude's questions. */
export function answersMessage(questions: ImportQuestion[], answers: Record<string, string>, round: number) {
  const lines = questions.map(q => `- ${q.question} → ${answers[q.id]?.trim() || "(no answer: use your best guess)"}`);
  const last = round >= MAX_QUESTION_ROUNDS;
  return `Answers:\n${lines.join('\n')}\n\n${last ? 'Propose the workouts now. Use your best guess for anything still unclear and list it in notes.' : 'If something important is still unclear, ask again; otherwise propose the workouts.'}`;
}
