// Import from notes (parsing, safety, drafts), assisted lifts, and logging past workouts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalog, exerciseById } from '../shared/catalog.ts';
import { IMPORT_SCHEMA, answersMessage, draftToSession, importContext, parseImportReply, MAX_QUESTION_ROUNDS } from '../shared/log-import.ts';
import { beginSession, dateInputValue, emptyState, finishSession, notInFuture, sessionStats, setSessionDate, validateState, type Session, type WorkoutState } from '../shared/workout.ts';
import { effectiveLoad, isAddedWeight, isAssisted, strengthLeaderboard } from '../shared/strength.ts';
import { buildRecap } from '../shared/records.ts';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 9, 21, 30).getTime(); // local evening
const withBw = (history: Session[] = [], bw = 160): WorkoutState => ({ ...emptyState(), history, profile: { sex: 'male', bodyweight: bw }, bodyweights: [{ id: 'b', weight: bw, recordedAt: NOW - 30 * DAY }] });
const sess = (id: string, at: number, exerciseId: string, sets: [number, number][]): Session => ({ id, name: 'x', startedAt: at - 3_600_000, finishedAt: at, exercises: [{ id: id + 'e', exerciseId, sets: sets.map(([weight, reps], i) => ({ id: `${id}s${i}`, weight, reps, done: true })) }] });

// ---------- assisted lifts
test('assisted variants exist, are bodyweight-relative, and own the "assisted" aliases', () => {
  const a = exerciseById.get('assisted-pull-ups')!, d = exerciseById.get('assisted-dips')!;
  assert.ok(a && d);
  assert.ok(isAssisted(a) && isAddedWeight(a) && !isAssisted(exerciseById.get('pull-ups')!));
  assert.deepEqual(a.byBodyweight, exerciseById.get('pull-ups')!.byBodyweight, 'ranked on the pull-up standards');
  assert.ok(!exerciseById.get('pull-ups')!.aliases.some(x => /assist/i.test(x)), 'pull-ups no longer claims the assisted machine alias');
  assert.ok(a.aliases.includes('Assisted Pull Up Machine'));
  assert.equal(effectiveLoad(a, 40), -40); assert.equal(effectiveLoad(exerciseById.get('pull-ups')!, 40), 40);
  assert.equal(new Set(catalog.map(e => e.id)).size, catalog.length, 'ids stay unique');
});

test('assisted ranking: less assistance ranks higher; equals unassisted at zero', () => {
  const rank = (id: string, w: number) => strengthLeaderboard(withBw([sess('a', NOW - DAY, id, [[w, 5]])]), catalog, NOW).ranked[0];
  const heavy = rank('assisted-pull-ups', 60), light = rank('assisted-pull-ups', 20), none = rank('assisted-pull-ups', 0), plain = rank('pull-ups', 0);
  assert.ok(heavy.estimatedMax < light.estimatedMax && light.estimatedMax < none.estimatedMax);
  assert.ok(heavy.estimatedMax < 0, 'needs assistance → negative relative 1RM');
  assert.ok(Math.abs(none.estimatedMax - plain.estimatedMax) < 1e-9 && none.percentile.value === plain.percentile.value);
  assert.ok(heavy.percentile.value < light.percentile.value);
  // Assistance ≥ bodyweight lifts nothing: not ranked (no crash, no NaN).
  const silly = strengthLeaderboard(withBw([sess('a', NOW - DAY, 'assisted-pull-ups', [[200, 5]])]), catalog, NOW);
  assert.equal(silly.ranked.length, 0);
});

test('assisted: no volume, no "heaviest" record, but 1RM records still work', () => {
  const s = sess('n', NOW - DAY, 'assisted-pull-ups', [[40, 5], [40, 5]]);
  assert.equal(sessionStats(s).volume, 0);
  const prev = sess('p', NOW - 8 * DAY, 'assisted-pull-ups', [[20, 5]]);
  const now = sess('q', NOW - DAY, 'assisted-pull-ups', [[60, 5]]); // more assistance: weaker
  const recap = buildRecap(withBw([now, prev]), exerciseById, 'q');
  assert.ok(!recap.some(c => c.kind === 'heaviest'), 'more assistance is not a "heaviest" record');
  assert.ok(!recap.some(c => c.kind === 'e1rm'));
  const better = sess('r', NOW - DAY, 'assisted-pull-ups', [[10, 5]]);
  const recap2 = buildRecap(withBw([better, prev]), exerciseById, 'r');
  assert.ok(recap2.some(c => c.kind === 'e1rm'), 'less assistance is a 1RM record');
  assert.ok(!recap2.some(c => c.kind === 'heaviest' || c.kind === 'exVolume'), 'no weight/volume records for assistance');
});

// ---------- past workouts
test('backdated workout: date moves everything, finishing keeps it on that date', () => {
  let st = beginSession(withBw());
  const yesterday = dateInputValue(NOW - DAY);
  st = { ...st, active: notInFuture(setSessionDate(st.active!, yesterday), NOW) };
  st = { ...st, active: { ...st.active!, exercises: [{ id: 'e', exerciseId: 'squat', sets: [{ id: 's', weight: 185, reps: 5, done: true, completedAt: NOW }] }] } };
  const done = finishSession(st, NOW).history[0];
  assert.equal(dateInputValue(done.startedAt), yesterday);
  assert.equal(dateInputValue(done.finishedAt!), yesterday);
  assert.equal(dateInputValue(done.exercises[0].sets[0].completedAt!), yesterday, 'set ticked today belongs to the past date');
  assert.ok(done.finishedAt! <= NOW);
});

test('today workout finishes now; a "today" move never lands in the future', () => {
  const st = beginSession(withBw());
  const late = { ...st.active!, startedAt: NOW + 2 * 3_600_000 };
  const fixed = notInFuture(late, NOW);
  assert.ok(fixed.startedAt <= NOW);
  const s2 = { ...st, active: { ...st.active!, startedAt: NOW - 3_600_000, exercises: [{ id: 'e', exerciseId: 'squat', sets: [{ id: 's', weight: 100, reps: 5, done: true, completedAt: NOW - 60_000 }] }] } };
  const done = finishSession(s2, NOW).history[0];
  assert.equal(done.finishedAt, NOW);
  assert.equal(done.exercises[0].sets[0].completedAt, NOW - 60_000, 'same-day set times untouched');
});

// ---------- import parsing
const proposal = (workouts: unknown, extra: object = {}) => JSON.stringify({ status: 'proposal', questions: [], notes: ['a', 1, ''], workouts, ...extra });

test('import: questions come back clean', () => {
  const r = parseImportReply(JSON.stringify({ status: 'questions', workouts: [], notes: [], questions: [{ id: 'q', question: '  Band?  ', options: ['25', '', 'x'.repeat(200)] }, { question: '' }] }), catalog, NOW);
  assert.equal(r.status, 'questions');
  if (r.status !== 'questions') return;
  assert.deepEqual(r.questions.map(q => q.question), ['Band?']);
  assert.equal(r.questions[0].options.length, 2); assert.equal(r.questions[0].options[1].length, 80);
});

test('import: sets sanitized, unknown exercises kept aside, duplicates merged, dates checked', () => {
  const r = parseImportReply('```json\n' + proposal([
    { label: 'Push', date: '2026-12-01', note: 'n', exercises: [
      { exerciseId: 'bench-press', written: 'bench', sets: [{ weight: 135.26, reps: 5 }, { weight: 135, reps: 0 }, { weight: 5000, reps: 5 }, { weight: 'x', reps: 5 }, { weight: 95, reps: 7.6 }] },
      { exerciseId: 'nope', written: 'sus machine', sets: [{ weight: 80, reps: 10 }] },
      { exerciseId: 'bench-press', written: 'bench again', sets: [{ weight: 100, reps: 3 }] },
      { exerciseId: 'assisted-pull-ups', written: 'band', sets: [{ weight: -40, reps: 5 }] },
      { exerciseId: 'squat', written: 'squat', sets: [] }] },
    { label: '', date: '2099-01-01', note: '', exercises: [{ exerciseId: 'squat', written: '', sets: [{ weight: 185, reps: 5 }] }] },
    { label: 'Empty', date: 'garbage', note: '', exercises: [] },
  ]) + '\n```', catalog, NOW);
  assert.equal(r.status, 'proposal'); if (r.status !== 'proposal') return;
  assert.equal(r.workouts.length, 2, 'empty workout dropped');
  const [a, b] = r.workouts;
  assert.deepEqual(a.exercises.map(e => e.exerciseId), ['bench-press', 'assisted-pull-ups']);
  assert.deepEqual(a.exercises[0].sets, [{ weight: 135.5, reps: 5 }, { weight: 95, reps: 8 }, { weight: 100, reps: 3 }]);
  assert.deepEqual(a.exercises[1].sets, [{ weight: 40, reps: 5 }], 'assistance stored positive');
  assert.deepEqual(a.unmatched.map(u => u.written), ['sus machine', 'squat']);
  assert.equal(a.date, '2026-12-01'); assert.equal(b.date, '', 'future date refused'); assert.equal(b.label, 'Workout 2');
  assert.deepEqual(r.notes, ['a']);
});

test('import: garbage replies fail clearly', () => {
  assert.throws(() => parseImportReply('sorry, I cannot', catalog, NOW), /Could not read/);
  assert.throws(() => parseImportReply(proposal([]), catalog, NOW), /No workouts found/);
});

test('import: randomized replies never produce an invalid workout', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const vals = [0, -5, 5, 12.5, 1e9, NaN, '10', null, 3000, 3000.5, 2.25];
  const ids = ['bench-press', 'squat', 'assisted-pull-ups', 'dumbbell-curl', 'nope', '', 42];
  for (let i = 0; i < 400; i++) {
    const workouts = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ label: pick(['A', '', 7]), date: pick(['2026-11-30', '2026-02-30', '', '2030-01-01', 'x']), note: pick(['', 'n'.repeat(900)]),
      exercises: Array.from({ length: Math.floor(rnd() * 5) }, () => ({ exerciseId: pick(ids), written: pick(['w', '', 5]), sets: Array.from({ length: Math.floor(rnd() * 6) }, () => ({ weight: pick(vals), reps: pick(vals) })) })) }));
    let r; try { r = parseImportReply(proposal(workouts), catalog, NOW); } catch { continue; }
    if (r.status !== 'proposal') continue;
    for (const d of r.workouts) {
      assert.ok(!d.date || (d.date <= dateInputValue(NOW) && !Number.isNaN(Date.parse(d.date))));
      const s = draftToSession(d, NOW);
      const state: WorkoutState = { ...withBw(), active: s };
      assert.ok(validateState(state), 'draft makes a valid workout');
      assert.ok(s.startedAt <= NOW);
      assert.ok(s.exercises.every(e => exerciseById.has(e.exerciseId) && e.sets.every(x => x.done && x.reps >= 1 && x.weight >= 0 && x.weight <= 3000)));
      if (d.unmatched.length) assert.match(s.note ?? '', /Not matched/);
    }
  }
});

test('draftToSession: past date at 6 pm, today at now, finish keeps the date', () => {
  const r = parseImportReply(proposal([{ label: 'Legs', date: '2026-12-02', note: 'next week 25', exercises: [{ exerciseId: 'squat', written: 'squat', sets: [{ weight: 77, reps: 8 }, { weight: 77, reps: 8 }] }] }]), catalog, NOW);
  if (r.status !== 'proposal') throw new Error('expected proposal');
  const s = draftToSession(r.workouts[0], NOW);
  assert.equal(dateInputValue(s.startedAt), '2026-12-02'); assert.equal(new Date(s.startedAt).getHours(), 18);
  assert.equal(s.note, 'next week 25');
  const done = finishSession({ ...withBw(), active: s }, NOW).history[0];
  assert.equal(dateInputValue(done.finishedAt!), '2026-12-02');
  const today = draftToSession({ ...r.workouts[0], date: '' }, NOW);
  assert.equal(dateInputValue(today.startedAt), dateInputValue(NOW)); assert.ok(today.startedAt <= NOW);
});

test('import context: your exercises first with last sets, then the library; no account details', () => {
  const st = withBw([sess('a', NOW - 2 * DAY, 'squat', [[185, 5]]), sess('b', NOW - 9 * DAY, 'squat', [[175, 5]]), sess('c', NOW - 3 * DAY, 'dumbbell-curl', [[25, 10]]), sess('f', NOW + DAY, 'bench-press', [[999, 5]])]);
  const ctx = importContext(st, catalog, NOW);
  const mine = ctx.slice(ctx.indexOf('Exercises this lifter logs'), ctx.indexOf('Exercise library'));
  assert.ok(mine.indexOf('squat | Squat') < mine.indexOf('dumbbell-curl'), 'most used first');
  assert.match(mine, /squat \| Squat \| barbell \| 2 \| \S+ \| 185×5/);
  assert.doesNotMatch(ctx, /999/, 'future workouts ignored');
  assert.match(ctx, /assisted-pull-ups \| Assisted Pull Ups \| assisted: weight = assistance lb/);
  assert.equal((ctx.match(/^squat \|/gm) ?? []).length, 1, 'no duplicate between your list and the library');
  assert.doesNotMatch(ctx, /@/);
});

test('answers message: fills blanks and forces a proposal on the last round', () => {
  const qs = [{ id: 'a', question: 'Band?', options: [] }, { id: 'b', question: 'DB?', options: [] }];
  const m1 = answersMessage(qs, { a: '40 lb' }, 1);
  assert.match(m1, /Band\? → 40 lb/); assert.match(m1, /DB\? → \(no answer/); assert.match(m1, /ask again/);
  assert.match(answersMessage(qs, {}, MAX_QUESTION_ROUNDS), /Propose the workouts now/);
});

test('import schema: server copy matches the app copy', () => {
  const fn = readFileSync(new URL('../supabase/functions/ai/index.ts', import.meta.url), 'utf8');
  const m = fn.match(/const IMPORT_SCHEMA = (\{[\s\S]*?\n\});/);
  assert.ok(m, 'schema found in the function');
  const server = new Function(`return (${m![1]});`)();
  assert.deepEqual(server, JSON.parse(JSON.stringify(IMPORT_SCHEMA)));
});
