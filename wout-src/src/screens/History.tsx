import { useMemo, useState } from 'react';
import { dateInputValue, editSession, sessionStats, setSessionDate, getPreviousSets, type Session } from '../../shared/workout.ts';
import { addAccessibleExercise } from '../../shared/recommendations.ts';
import { latestBodyweight } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { go, useCatalog } from '../lib/hooks.ts';
import { dayLabel, lb, monthLabel, whole } from '../lib/format.ts';
import { ExerciseCard } from '../components/ExerciseCard.tsx';
import { ExercisePicker } from '../components/ExercisePicker.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { Icon } from '../components/Icon.tsx';
import { DEFAULT_SESSION_NAME, isAutoName, muscleTitle, pastSessionTitle } from '../../shared/session-title.ts';
import { exerciseById } from '../../shared/catalog.ts';
import { ExercisesButton, ProfileButton, repeatSession } from './Workout.tsx';
import { useRecordSummaries } from './Recap.tsx';
import { RecordBadges } from '../components/RecordBadges.tsx';
import { NoteField } from '../components/NoteField.tsx';

/** Latest timestamp in a session (start, finish or any set). */
function latestTime(s: Session) {
  return Math.max(s.startedAt, s.finishedAt ?? 0, ...s.exercises.flatMap(e => e.sets.map(x => x.completedAt ?? 0)));
}

/**
 * Moving a workout to a date keeps its time of day, so moving an evening workout to "today"
 * can land it in the future, where workload and suggestions ignore it. Shift it back to now.
 */
function notInFuture(s: Session): Session {
  const shift = Math.min(0, Date.now() - latestTime(s));
  if (!shift) return s;
  const at = (t: number) => t + shift;
  return { ...s, startedAt: at(s.startedAt), ...(s.finishedAt === undefined ? {} : { finishedAt: at(s.finishedAt) }),
    exercises: s.exercises.map(e => ({ ...e, sets: e.sets.map(x => (x.completedAt === undefined ? x : { ...x, completedAt: at(x.completedAt) })) })) };
}

/** This month's workouts and records, plus the current run of weeks with 2+ workouts. */
function MonthTiles({ sessions, records }: { sessions: Session[]; records: Map<string, number> }) {
  const now = new Date();
  const thisMonth = sessions.filter(s => { const d = new Date(s.finishedAt ?? s.startedAt); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
  const recs = thisMonth.reduce((n, s) => n + (records.get(s.id) ?? 0), 0);
  const weekStart = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
  const perWeek = new Map<number, number>();
  for (const s of sessions) { const w = weekStart(s.finishedAt ?? s.startedAt); perWeek.set(w, (perWeek.get(w) ?? 0) + 1); }
  let w = weekStart(Date.now()), streak = 0;
  if ((perWeek.get(w) ?? 0) < 2) w = weekStart(w - 86_400_000);
  while ((perWeek.get(w) ?? 0) >= 2) { streak++; w = weekStart(w - 86_400_000); }
  return (
    <div className="tiles" style={{ gap: 8 }}>
      <div className="tile month-a"><div className="k">This month</div><div className="v">{thisMonth.length}</div><div className="k">workouts</div></div>
      <div className="tile month-b"><div className="k">Records</div><div className="v">{recs}</div><div className="k">this month</div></div>
      <div className="tile month-c"><div className="k">Streak</div><div className="v">{streak} wk</div><div className="k">2+ per week</div></div>
    </div>
  );
}

export function HistoryScreen() {
  const { state, update } = useWout();
  const { name } = useCatalog();
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const summaries = useRecordSummaries();
  const records = new Map([...summaries].map(([id, v]) => [id, v.total]));
  const sessions = useMemo(() => [...state.history].sort((a, b) => (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt)), [state.history]);
  const months = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const s of sessions) { const k = monthLabel(s.finishedAt ?? s.startedAt); map.set(k, [...(map.get(k) ?? []), s]); }
    return [...map.entries()];
  }, [sessions]);

  const repeat = (s: Session) => { if (update(st => repeatSession(st, s))) go('workout'); };
  const remove = (s: Session) => update(st => ({ ...st, history: st.history.filter(h => h.id !== s.id) }), 'Workout deleted');

  return (
    <>
      <div className="topbar">
        <h1 className="title">History</h1>
        <ExercisesButton />
        <ProfileButton />
      </div>
      {sessions.length === 0 && <div className="card empty"><strong>No finished workouts yet</strong>Finish a workout and it appears here.</div>}
      {sessions.length > 0 && <MonthTiles sessions={sessions} records={records} />}
      {months.map(([month, list]) => (
        <section key={month}>
          <div className="section-label">{month} <span>{list.length} workout{list.length > 1 ? 's' : ''}</span></div>
          <div className="group" style={{ marginTop: 6 }}>
            {list.map(s => {
              const stats = sessionStats(s);
              const isOpen = open === s.id;
              return (
                <div key={s.id}>
                  <button className="list-row" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}>
                    <div className="grow">
                      <div className="t session-title">{pastSessionTitle(s, exerciseById)}</div>
                      <div className="s ellipsis">
                        {dayLabel(s.finishedAt ?? s.startedAt)} · {stats.sets} sets · {s.exercises.length} exercises · {whole(stats.volume)} lb
                      </div>
                      {latestTime(s) > Date.now() && <div className="tiny" style={{ color: 'var(--tertiary)', fontWeight: 700 }}>Dated later than now · not counted until then. Edit to fix the date.</div>}
                    </div>
                    {summaries.get(s.id) && <RecordBadges c={summaries.get(s.id)!.categories} />}
                    <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={18} />
                  </button>
                  {isOpen && (
                    <div style={{ padding: '0 14px 12px' }}>
                      {s.exercises.map(e => (
                        <div key={e.id} className="row small" style={{ alignItems: 'baseline', padding: '3px 0' }}>
                          <span className="grow ellipsis" style={{ fontWeight: 700 }}>{name(e.exerciseId)}</span>
                          <span className="muted" style={{ flexShrink: 0 }}>{e.sets.map(x => `${lb(x.weight)}×${x.reps}`).join('  ')}</span>
                        </div>
                      ))}
                      {s.note && <div className="history-note">{s.note}</div>}
                      <div className="row" style={{ gap: 6, marginTop: 8 }}>
                        <button className="btn sm primary" onClick={() => go('recap/' + s.id)}>Open cards</button>
                        <button className="btn sm tonal" onClick={() => repeat(s)}><Icon name="repeat" size={15} />Repeat</button>
                        <button className="btn sm tonal" onClick={() => setEditing(s.id)}><Icon name="edit" size={15} />Edit</button>
                        <button className="btn sm danger" onClick={() => remove(s)}><Icon name="trash" size={15} />Delete</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {editing && <SessionEditor id={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function SessionEditor({ id, onClose }: { id: string; onClose: () => void }) {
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
