import { useMemo, useState } from 'react';
import { dateInputValue, editSession, notInFuture, sessionStats, setSessionDate, getPreviousSets, type Session } from '../../shared/workout.ts';
import { addAccessibleExercise } from '../../shared/recommendations.ts';
import { latestBodyweight, isAddedWeight, isAssisted } from '../../shared/strength.ts';
import { sessionTime, type RecapCard } from '../../shared/records.ts';
import { useWout } from '../lib/store.tsx';
import { go, useCatalog } from '../lib/hooks.ts';
import { dayLabel, lb, timeOfDay, whole } from '../lib/format.ts';
import { ExerciseCard } from '../components/ExerciseCard.tsx';
import { ExercisePicker } from '../components/ExercisePicker.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { Icon } from '../components/Icon.tsx';
import { NoteField } from '../components/NoteField.tsx';
import { DEFAULT_SESSION_NAME, isAutoName, muscleTitle, pastSessionTitle } from '../../shared/session-title.ts';
import { exerciseById } from '../../shared/catalog.ts';
import { repeatSession } from './Workout.tsx';
import { useRecap } from './Recap.tsx';

/** "4.2k" from 1,000 lb up, plain digits below. */
export const volumeText = (v: number) => (v >= 1000 ? `${lb(v / 1000, 1)}k` : whole(v));
/** Latest timestamp in a session (start, finish or any set). */
export const latestStamp = (s: Session) => Math.max(s.startedAt, s.finishedAt ?? 0, ...s.exercises.flatMap(e => e.sets.map(x => x.completedAt ?? 0)));
export const FUTURE_NOTE = 'Dated later than now · not counted until then. Edit to fix the date.';

type Badges = { sets: Map<string, string[]>; exercise: string[] };
const setKey = (exerciseId: string, w: number, r: number) => `${exerciseId}|${w}|${r}`;

/** Record labels per set (heaviest, best 1RM) and per exercise (volume, level up, goal) from the recap cards. */
function recordLabels(cards: RecapCard[]): Badges {
  const sets = new Map<string, string[]>(), exercise: string[] = [];
  const addSet = (k: string, label: string) => sets.set(k, [...(sets.get(k) ?? []), label]);
  const addEx = (id: string, label: string) => exercise.push(id + '|' + label);
  for (const c of cards) {
    if (c.kind === 'heaviest') addSet(setKey(c.exerciseId, c.set.weight, c.set.reps), 'Heaviest');
    else if (c.kind === 'e1rm') addSet(setKey(c.exerciseId, c.from.weight, c.from.reps), 'Best 1RM');
    else if (c.kind === 'exVolume') addEx(c.exerciseId, c.allTime ? 'Most volume' : 'Volume best');
    else if (c.kind === 'levelup') addEx(c.exerciseId, c.to);
    else if (c.kind === 'jump') addEx(c.exerciseId, 'Big jump');
    else if (c.kind === 'goal' && c.status === 'reached') addEx(c.exerciseId, 'Goal reached');
  }
  return { sets, exercise };
}

export function HistoryDetail({ id }: { id: string }) {
  const { state, update } = useWout();
  const { byId, name } = useCatalog();
  const [editing, setEditing] = useState(false);
  const session = state.history.find(h => h.id === id);
  const cards = useRecap(id);
  const badges = useMemo(() => recordLabels(cards), [cards]);

  if (!session) {
    return (
      <>
        <div className="hdet-head">
          <button className="icon-btn round hdet-back" aria-label="Back to history" onClick={() => go('history')}><Icon name="chevronLeft" size={20} stroke={2.4} /></button>
        </div>
        <div className="card empty"><strong>Workout not found</strong><a href="#/history">Back to history</a></div>
      </>
    );
  }

  const stats = sessionStats(session);
  const at = sessionTime(session);
  const records = cards[0]?.kind === 'summary' ? cards[0].records : 0;
  const repeat = () => { if (update(st => repeatSession(st, session))) go('workout'); };
  const remove = () => {
    setEditing(false);
    go('history');
    update(st => ({ ...st, history: st.history.filter(h => h.id !== id) }), 'Workout deleted');
  };

  return (
    <div className="hdet">
      <header className="hdet-head">
        <button className="icon-btn round hdet-back" aria-label="Back to history" onClick={() => go('history')}><Icon name="chevronLeft" size={20} stroke={2.4} /></button>
        <div className="grow">
          <h1 className="hdet-title">{pastSessionTitle(session, exerciseById)}</h1>
          <div className="hdet-when">{dayLabel(at)} · {timeOfDay(at)}</div>
        </div>
        <button className="btn hdet-edit" onClick={() => setEditing(true)}><Icon name="edit" size={16} stroke={2.2} />Edit</button>
      </header>

      <div className="hdet-pills">
        {records > 0 && <span className="hdet-pill rec"><Icon name="trophy" size={14} stroke={2.4} />{records} record{records === 1 ? '' : 's'}</span>}
        <span className="hdet-pill">{stats.sets} sets{stats.volume > 0 ? ` · ${volumeText(stats.volume)} lb` : ''}</span>
      </div>
      {latestStamp(session) > Date.now() && <div className="banner warn">{FUTURE_NOTE}</div>}

      {session.exercises.length > 0 ? (
        <section className="group hist-group hdet-card" aria-label="Exercises">
          {session.exercises.map(e => {
            const ex = byId.get(e.exerciseId);
            const kind = ex && isAssisted(ex) ? 'assisted' : ex && isAddedWeight(ex) ? 'added' : 'plain';
            const exBadges = badges.exercise.filter(b => b.startsWith(e.exerciseId + '|')).map(b => b.slice(e.exerciseId.length + 1));
            const used = new Set<string>();
            return (
              <div key={e.id} className="list-row hdet-ex">
                <div className="hdet-ex-name">
                  <span className="grow">{name(e.exerciseId)}</span>
                  {exBadges.map(b => <span key={b} className="rec-badges hdet-badge">{b}</span>)}
                </div>
                {e.sets.map((x, i) => {
                  const k = setKey(e.exerciseId, x.weight, x.reps);
                  const labels = x.done && !used.has(k) ? badges.sets.get(k) ?? [] : [];
                  if (labels.length) used.add(k);
                  const load = kind === 'assisted' ? `${lb(x.weight)} lb assist` : kind === 'added' ? (x.weight ? `+${lb(x.weight)} lb` : 'Bodyweight') : x.weight ? `${lb(x.weight)} lb` : '';
                  return (
                    <div key={x.id ?? i} className={'hdet-set' + (x.done ? '' : ' off')}>
                      <span className="n">{i + 1}</span>
                      <span className="grow">{load ? `${load} × ${x.reps}` : `${x.reps} reps`}</span>
                      {labels.map(l => <span key={l} className="rec-badges hdet-badge">{l}</span>)}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </section>
      ) : <div className="card empty small">No exercises logged.</div>}

      {session.note && (
        <section className="hdet-note">
          <Icon name="note" size={18} />
          <div className="history-note hdet-note-text">{session.note}</div>
        </section>
      )}

      <div className="hdet-actions">
        <button className="btn lg tonal" aria-label="Open cards" onClick={() => go('recap/' + id)}><Icon name="cards" size={18} />Cards</button>
        <button className="btn lg primary" onClick={repeat}><Icon name="repeat" size={18} />Repeat workout</button>
      </div>

      {editing && <SessionEditor id={id} onClose={() => setEditing(false)} onDelete={remove} />}
    </div>
  );
}

function SessionEditor({ id, onClose, onDelete }: { id: string; onClose: () => void; onDelete: () => void }) {
  const { state, update, toast } = useWout();
  const [picking, setPicking] = useState(false);
  const session = state.history.find(h => h.id === id);
  if (!session) return null;
  const edit = (fn: (s: Session) => Session, undo?: string) => update(st => editSession(st, id, fn), undo);
  const bodyweight = latestBodyweight(state);
  // "Previous" for an edited session = the latest earlier session with that exercise.
  const earlier = { ...state, history: state.history.filter(h => (h.finishedAt ?? h.startedAt) < (session.finishedAt ?? session.startedAt)) };

  return (
    <Sheet title="Edit workout" onClose={onClose}>
      <div className="row" style={{ gap: 6 }}>
        <input className="input on-surface grow" aria-label="Workout name (leave empty for automatic)" maxLength={200}
          defaultValue={isAutoName(session.name) ? '' : session.name} placeholder={muscleTitle(session, exerciseById) || 'Workout name'}
          onBlur={e => { const n = e.target.value.trim() || DEFAULT_SESSION_NAME; if (n !== session.name) edit(s => ({ ...s, name: n })); }} />
        <input type="date" className="input on-surface" style={{ width: 160 }} aria-label="Workout date" value={dateInputValue(session.finishedAt ?? session.startedAt)}
          max={dateInputValue(Date.now())}
          onChange={e => { if (!e.target.value) return; try { edit(s => notInFuture(setSessionDate(s, e.target.value))); } catch (err) { toast((err as Error).message); } }} />
      </div>
      {session.exercises.map((logged, i) => (
        <ExerciseCard key={logged.id} logged={logged} mode="history" previous={getPreviousSets(earlier, logged.exerciseId)} bodyweight={bodyweight}
          canMoveUp={i > 0} canMoveDown={i < session.exercises.length - 1}
          onSets={(sets, undo) => edit(s => ({ ...s, exercises: s.exercises.map(e => (e.id === logged.id ? { ...e, sets } : e)) }), undo)}
          onRemove={() => edit(s => ({ ...s, exercises: s.exercises.filter(e => e.id !== logged.id) }), 'Exercise removed')}
          onMove={dir => edit(s => { const list = [...s.exercises], j = i + dir; [list[i], list[j]] = [list[j], list[i]]; return { ...s, exercises: list }; })} />
      ))}
      <button className="btn tonal" onClick={() => setPicking(true)}><Icon name="plus" size={16} stroke={2.6} />Add exercise</button>
      <NoteField value={session.note} onSave={note => edit(s => { const { note: _old, ...rest } = s; return note ? { ...rest, note } : rest; })} />
      <p className="tiny muted">Sets with at least one rep count as completed. Changes save automatically.</p>
      <button className="btn hdet-delete" onClick={onDelete}><Icon name="trash" size={16} />Delete workout</button>
      {picking && <ExercisePicker onClose={() => setPicking(false)} onPick={exerciseId => {
        // Historical sets get a completion time on the session's day.
        update(st => {
          const next = addAccessibleExercise(st, exerciseId, id);
          return editSession(next, id, s => ({ ...s, exercises: s.exercises.map((e, k) => (k === s.exercises.length - 1 ? { ...e, sets: e.sets.map(x => ({ ...x, done: x.reps >= 1, completedAt: x.reps >= 1 ? (s.finishedAt ?? s.startedAt) : undefined })) } : e)) }));
        });
        setPicking(false);
      }} />}
    </Sheet>
  );
}
