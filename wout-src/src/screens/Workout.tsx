import { useCallback, useMemo, useRef, useState } from 'react';
import { ImportLog } from '../components/ImportLog.tsx';
import { draftToSession, draftSetsText, type Draft } from '../../shared/log-import.ts';
import { setQueue, useImportQueue } from '../lib/import-queue.ts';
import { addExercise, beginSession, finishSession, getPreviousSets, notInFuture, sessionStats, setSessionDate, uid, type Session, type WorkoutState } from '../../shared/workout.ts';
import { DatePick } from '../components/DatePick.tsx';
import { addAccessibleExercise, suggestExercises } from '../../shared/recommendations.ts';
import { RoutineCard } from '../components/RoutineCard.tsx';
import { DEFAULT_SESSION_NAME, isAutoName, pastSessionTitle, sessionSummary, sessionTitle } from '../../shared/session-title.ts';
import { exerciseById } from '../../shared/catalog.ts';
import { latestBodyweight } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog, useNow } from '../lib/hooks.ts';
import { dayLabel, whole } from '../lib/format.ts';
import { ExerciseCard, Menu } from '../components/ExerciseCard.tsx';
import { useImportWorkouts } from '../lib/importExport.ts';
import { NoteField } from '../components/NoteField.tsx';
import { Icon } from '../components/Icon.tsx';

export function repeatSession(state: WorkoutState, session: Session): WorkoutState {
  if (state.active) throw new Error('Finish or discard the current workout first.');
  let next: WorkoutState = { ...state, active: { id: uid(), name: session.name, startedAt: Date.now(), exercises: [] } };
  for (const e of session.exercises) next = addExercise(next, e.exerciseId);
  return next;
}

/** Exercise library shortcut for top bars (the bottom-right button is the coach off the Workout tab). */
export function ExercisesButton() {
  return <a href="#/exercises" className="icon-btn round" aria-label="Exercise library"><Icon name="search" /></a>;
}

export function ProfileButton() {
  const { user } = useWout();
  const initials = user.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <a href="#/profile" className="icon-btn round" aria-label="Profile and settings" style={{ textDecoration: 'none', fontWeight: 800, fontSize: 14 }}>
      {initials || <Icon name="user" />}
    </a>
  );
}

export function WorkoutScreen({ onAddExercise, onFinished }: { onAddExercise: () => void; onFinished: (sessionId: string) => void }) {
  const { state, update, startRest, stopRest } = useWout();
  const { catalog } = useCatalog();
  const active = state.active;
  const minute = useNow(60_000);
  const suggestions = useMemo(() => suggestExercises(state, catalog, Date.now(), 4), [state, catalog, minute]);
  // The exercise holding the current set: the one being edited, else the first with sets left.
  const [focusEx, setFocusEx] = useState<string | null>(null);

  const add = (id: string) => update(s => addAccessibleExercise(s, id));

  if (!active) return <IdleWorkout />;

  const bodyweight = latestBodyweight(state);
  const hasOpenSets = (e: Session['exercises'][number]) => e.sets.some(s => !s.done);
  const currentEx = (active.exercises.find(e => e.id === focusEx && hasOpenSets(e)) ?? active.exercises.find(hasOpenSets))?.id;
  const editActive = (fn: (s: Session) => Session, undo?: string) => update(s => (s.active ? { ...s, active: fn(s.active) } : s), undo);
  const finish = () => {
    const id = active.id;
    // Open the recap in the same render as saving, so the first frame after Finish is the cards.
    if (update(s => finishSession(s))) { stopRest(); onFinished(id); }
  };
  const discard = () => {
    if (!window.confirm('Discard this workout? Completed sets in it will not be saved.')) return;
    stopRest();
    update(s => ({ ...s, active: null }), 'Workout discarded');
  };

  return (
    <>
      <div className="wk-active-top">
        <DatePick value={active.startedAt} label="Workout date" className="date-chip wk-date" onChange={date => editActive(s => notInFuture(setSessionDate(s, date)))}>
          <Icon name="calendar" size={15} stroke={2.2} />{dayLabel(active.startedAt)}<Icon name="chevronDown" size={14} stroke={2.4} />
        </DatePick>
        <div className="wk-active-actions">
          <Menu label="Workout options" buttonClassName="icon-btn round wk-round-btn" items={[{ label: 'Discard workout', onClick: discard, danger: true }]} />
          <button className="btn cta wk-finish" onClick={finish}>Finish</button>
        </div>
      </div>
      <div className="wk-active-title">
        <ActiveTitle session={active} onRename={name => editActive(s => (s.name === name ? s : { ...s, name }))} />
      </div>

      <ActiveProgress session={active} />

      {active.exercises.length === 0 && (
        <div className="card empty"><strong>No exercises yet</strong>Add one with the + button{suggestions.likely.length > 0 ? ' or a suggestion below' : ''}.</div>
      )}
      {active.exercises.map((logged, i) => (
        <ExerciseCard key={logged.id} logged={logged} mode="active" previous={getPreviousSets(state, logged.exerciseId)} bodyweight={bodyweight}
          canMoveUp={i > 0} canMoveDown={i < active.exercises.length - 1}
          current={logged.id === currentEx} onFocusSet={() => setFocusEx(logged.id)}
          onComplete={() => startRest()}
          onSets={(sets, undo) => editActive(s => ({ ...s, exercises: s.exercises.map(e => (e.id === logged.id ? { ...e, sets } : e)) }), undo)}
          onRemove={() => editActive(s => ({ ...s, exercises: s.exercises.filter(e => e.id !== logged.id) }), 'Exercise removed')}
          onMove={dir => editActive(s => {
            const list = [...s.exercises], j = i + dir;
            [list[i], list[j]] = [list[j], list[i]];
            return { ...s, exercises: list };
          })} />
      ))}
      {suggestions.likely.length > 0 && (
        <div className="wk-next">
          <div className="wk-next-label">Suggested next</div>
          <div className="chips wk-chips" aria-label="Likely next exercises">
            {suggestions.likely.map(s => (
              <button key={s.exercise.id} className="wk-chip" onClick={() => add(s.exercise.id)} title={s.reason}>
                <Icon name="plus" size={14} stroke={2.6} />{s.exercise.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <button className="btn tonal wk-add-exercise" onClick={onAddExercise}><Icon name="plus" size={18} stroke={2.6} />Add exercise</button>
      <NoteField value={active.note} onSave={note => editActive(s => { const { note: _old, ...rest } = s; return note ? { ...rest, note } : rest; })} />
    </>
  );
}

/**
 * Workout title: a custom name, or the generated "3×Bench · 4×Squat" summary. Tap to rename;
 * clearing the name goes back to the automatic title.
 */
function ActiveTitle({ session, onRename }: { session: Session; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const auto = isAutoName(session.name);
  const title = sessionTitle(session, exerciseById);
  if (editing) {
    return (
      <input className="name-input" aria-label="Workout name (leave empty for automatic)" autoFocus maxLength={200}
        defaultValue={auto ? '' : session.name} placeholder={sessionSummary(session, exerciseById) || 'Workout name'}
        onBlur={e => { onRename(e.target.value.trim() || DEFAULT_SESSION_NAME); setEditing(false); }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(false); }} />
    );
  }
  return (
    <button className="title-button" onClick={() => setEditing(true)} aria-label={`${title}. Rename workout`}>
      <h1 className={auto ? 'auto-title' : 'name-title'}>{title}</h1>
    </button>
  );
}

/** Slim progress card: sets done of planned, exercises, volume, and a bar. */
function ActiveProgress({ session }: { session: Session }) {
  const stats = sessionStats(session);
  const pct = stats.total ? Math.round((stats.sets / stats.total) * 100) : 0;
  return (
    <section className="wk-progress" aria-label="Workout summary">
      <div className="wk-progress-stats">
        <div><div className="k">Sets done</div><div className="v">{stats.sets}<small> / {stats.total}</small></div></div>
        <div><div className="k">Exercises</div><div className="v">{stats.exercises}</div></div>
        <div><div className="k">Volume</div><div className="v">{whole(stats.volume)}<small> lb</small></div></div>
      </div>
      <div className="wk-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
    </section>
  );
}

const DAY = 86_400_000;
const dayStart = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
const weekStart = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const sessionAt = (s: Session) => s.finishedAt ?? s.startedAt;

/** Weeks in a row with 2+ workouts (the current week counts once it has 2). Same rule as History. */
function weekStreak(times: number[], now: number) {
  const perWeek = new Map<number, number>();
  for (const t of times) { const w = weekStart(t); perWeek.set(w, (perWeek.get(w) ?? 0) + 1); }
  let w = weekStart(now), streak = 0;
  if ((perWeek.get(w) ?? 0) < 2) w = weekStart(w - DAY);
  while ((perWeek.get(w) ?? 0) >= 2) { streak++; w = weekStart(w - DAY); }
  return streak;
}

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Mon–Sun strip: workout days filled, today outlined, count and streak on the right. */
function WeekStrip({ sessions }: { sessions: Session[] }) {
  const now = Date.now();
  const start = weekStart(now), today = dayStart(now);
  const times = sessions.map(sessionAt).filter(t => t <= now);
  const trained = new Set(times.map(dayStart));
  const count = times.filter(t => weekStart(t) === start).length;
  const streak = weekStreak(times, now);
  const days = LETTERS.map((letter, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return { letter, at: d.getTime() }; });
  return (
    <section className="wk-week" aria-label="This week">
      <div className="wk-week-head">
        <h2>This week</h2>
        <span>{count ? `${count} workout${count === 1 ? '' : 's'}` : 'No workouts yet'}{streak > 0 ? ` · ${streak}-week streak` : ''}</span>
      </div>
      <ol className="wk-days">
        {days.map(({ letter, at }) => {
          const did = trained.has(at), isToday = at === today, future = at > today;
          const name = new Date(at).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
          return (
            <li key={at} className={[did && 'did', isToday && 'today', future && 'future'].filter(Boolean).join(' ')}>
              <span className="l" aria-hidden="true">{letter}</span>
              <span className="d" aria-hidden="true">{new Date(at).getDate()}</span>
              <span className="sr-only">{name}{isToday ? ', today' : ''}{did ? ': trained' : ''}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** "4×6": sets × the most common rep count. */
function setsShape(sets: Session['exercises'][number]['sets']) {
  const done = sets.filter(s => s.done && s.reps >= 1);
  const rows = done.length ? done : sets;
  if (!rows.length) return '';
  const freq = new Map<number, number>();
  for (const s of rows) freq.set(s.reps, (freq.get(s.reps) ?? 0) + 1);
  const reps = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  return `${rows.length}×${reps}`;
}

/** A past workout as a horizontally scrolling card with a Repeat button. */
function RecentCard({ session, onRepeat }: { session: Session; onRepeat: () => void }) {
  const sets = session.exercises.reduce((n, e) => n + e.sets.filter(s => s.done && s.reps >= 1).length, 0);
  const shown = session.exercises.slice(0, 3);
  const more = session.exercises.length - shown.length;
  return (
    <article className="wk-recent-card">
      <div className="wk-recent-meta">{dayLabel(sessionAt(session))} · {sets} set{sets === 1 ? '' : 's'}</div>
      <div className="wk-recent-title">{pastSessionTitle(session, exerciseById)}</div>
      <ul className="wk-recent-list">
        {shown.map(e => <li key={e.id}><span className="ellipsis">{exerciseById.get(e.exerciseId)?.name ?? e.exerciseId}</span><b>{setsShape(e.sets)}</b></li>)}
        {more > 0 && <li className="more">+{more} more</li>}
      </ul>
      <button className="btn sm tonal" onClick={onRepeat}><Icon name="repeat" size={15} stroke={2.3} />Repeat</button>
    </article>
  );
}

function IdleWorkout() {
  const { state, update, user } = useWout();
  const [importing, setImporting] = useState(false);
  const closeImport = useCallback(() => setImporting(false), []);
  const queue = useImportQueue(user.id);
  // Open an imported workout in the editor (only when nothing is in progress).
  const openDraft = (d: Draft) => {
    if (state.active) return false;
    update(s => (s.active ? s : { ...s, active: draftToSession(d) }));
    return true;
  };
  const startPast = (date: string) => update(s => { const b = beginSession(s); return b.active ? { ...b, active: notInFuture(setSessionDate(b.active, date)) } : b; });
  const recent = state.history.slice(0, 6);
  const importWorkouts = useImportWorkouts();
  const file = useRef<HTMLInputElement>(null);
  const fresh = state.history.length === 0 && !(state.bodyweights?.length);
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  return (
    <>
      <header className="wk-head">
        <div className="grow">
          <div className="wk-head-date">{today}</div>
          <h1 className="title">Workout</h1>
        </div>
        <ProfileButton />
      </header>
      {fresh && (
        <section className="wk-card wk-fresh">
          <span className="wk-tile-ico" aria-hidden="true"><Icon name="upload" size={18} /></span>
          <div className="grow">
            <div className="wk-card-t">Coming from the old Wout?</div>
            <div className="wk-card-s">Import your wout-workouts.json to bring every workout, bodyweight and goal.</div>
          </div>
          <button className="btn sm tonal" onClick={() => file.current?.click()}>Import</button>
          <input ref={file} type="file" accept="application/json,.json" hidden aria-label="Import wout-workouts.json"
            onChange={e => { const f = e.target.files?.[0]; if (f) void importWorkouts(f); e.target.value = ''; }} />
        </section>
      )}
      <WeekStrip sessions={state.history} />
      {queue.length > 0 && (
        <section className="wk-card" aria-label="Imported workouts to review">
          <div className="wk-card-t">Imported workouts to review</div>
          <div className="wk-card-s">Open each one, fix anything, then tap Finish to save it.</div>
          <div className="wk-rows">
            {queue.map(d => (
              <div key={d.id} className="wk-row">
                <div className="grow">
                  <div className="t">{d.label}</div>
                  <div className="s ellipsis">{d.date ? dayLabel(new Date(d.date + 'T12:00').getTime()) : 'Today'} · {d.exercises.map(e => `${exerciseById.get(e.exerciseId)?.name ?? e.exerciseId} ${draftSetsText(e.sets)}`).join('; ')}</div>
                </div>
                <button className="btn sm tonal" onClick={() => { if (openDraft(d)) setQueue(user.id, queue.filter(x => x.id !== d.id)); }}>Review</button>
                <button className="icon-btn round sm plain" aria-label={`Remove imported ${d.label}`} onClick={() => setQueue(user.id, queue.filter(x => x.id !== d.id))}><Icon name="trash" size={16} /></button>
              </div>
            ))}
          </div>
        </section>
      )}
      <RoutineCard fallback={
        <section className="wk-suggest wk-ready" aria-label="Get started">
          <h2 className="wk-suggest-title">Ready when you are</h2>
          <div className="wk-why">Log a few workouts and a suggested plan shows up here.</div>
          <div className="wk-suggest-foot">
            <span />
            <button className="btn cta" onClick={() => update(beginSession)}><Icon name="plus" size={18} stroke={2.6} />Start a workout</button>
          </div>
        </section>
      } />
      <div className="wk-quick">
        <button className="wk-tile" onClick={() => update(beginSession)}>
          <span className="wk-tile-ico" aria-hidden="true"><Icon name="plus" size={18} stroke={2.4} /></span>
          <span className="wk-tile-t">Empty workout<span className="sr-only"> (start workout)</span></span>
        </button>
        <DatePick value={null} label="Log a past workout: choose its date" className="wk-tile" onChange={startPast}>
          <span className="wk-tile-ico" aria-hidden="true"><Icon name="calendar" size={18} stroke={2.1} /></span>
          <span className="wk-tile-t">Past date</span>
        </DatePick>
        <button className="wk-tile" onClick={() => setImporting(true)}>
          <span className="wk-tile-ico" aria-hidden="true"><Icon name="note" size={18} stroke={2.1} /></span>
          <span className="wk-tile-t">Import notes</span>
        </button>
      </div>
      {importing && <ImportLog onClose={closeImport} onOpenDraft={openDraft} />}
      {recent.length > 0 && (
        <>
          <h2 className="section-label">Recent workouts<a href="#/history">History</a></h2>
          <div className="wk-recent" role="list">
            {recent.map(s => (
              <div role="listitem" key={s.id}><RecentCard session={s} onRepeat={() => update(st => repeatSession(st, s))} /></div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
