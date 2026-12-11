import { useMemo } from 'react';
import { sessionStats, type Session } from '../../shared/workout.ts';
import { sessionTime } from '../../shared/records.ts';
import { useWout } from '../lib/store.tsx';
import { go } from '../lib/hooks.ts';
import { monthLabel } from '../lib/format.ts';
import { Icon } from '../components/Icon.tsx';
import { pastSessionTitle } from '../../shared/session-title.ts';
import { exerciseById } from '../../shared/catalog.ts';
import { ExercisesButton, ProfileButton } from './Workout.tsx';
import { useRecordSummaries } from './Recap.tsx';
import { RecordBadges } from '../components/RecordBadges.tsx';
import { HistoryCalendar } from '../components/HistoryCalendar.tsx';
import { FUTURE_NOTE, HistoryDetail, latestStamp, volumeText } from './HistoryDetail.tsx';

/** History list, or one workout's detail page at #/history/<sessionId>. */
export function HistoryScreen({ sessionId }: { sessionId?: string }) {
  if (sessionId) return <HistoryDetail key={sessionId} id={sessionId} />;
  return <HistoryList />;
}

function HistoryList() {
  const { state } = useWout();
  const summaries = useRecordSummaries();
  const records = useMemo(() => new Map([...summaries].map(([id, v]) => [id, v.total])), [summaries]);
  const sessions = useMemo(() => [...state.history].sort((a, b) => sessionTime(b) - sessionTime(a)), [state.history]);
  const months = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const s of sessions) { const k = monthLabel(sessionTime(s)); map.set(k, [...(map.get(k) ?? []), s]); }
    return [...map.entries()];
  }, [sessions]);
  const thisYear = ' ' + new Date().getFullYear();

  return (
    <>
      <div className="topbar">
        <h1 className="title">History</h1>
        <ExercisesButton />
        <ProfileButton />
      </div>
      {sessions.length === 0 && <div className="card empty"><strong>No finished workouts yet</strong>Finish a workout and it appears here.</div>}
      {sessions.length > 0 && <HistoryCalendar sessions={sessions} records={records} />}
      {months.map(([month, list]) => (
        <section key={month} className="hist-month">
          <h2 className="section-label">{month.endsWith(thisYear) ? month.slice(0, -thisYear.length) : month} <span>{list.length} workout{list.length > 1 ? 's' : ''}</span></h2>
          <div className="group hist-group">
            {list.map(s => {
              const stats = sessionStats(s);
              const d = new Date(sessionTime(s));
              const badge = summaries.get(s.id);
              return (
                <button key={s.id} className="list-row hist-row" onClick={() => go('history/' + s.id)}>
                  <span className="hist-date" aria-hidden="true">
                    <span>{d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()}</span>
                    <b>{d.getDate()}</b>
                  </span>
                  <span className="grow">
                    <span className="t session-title ellipsis">{pastSessionTitle(s, exerciseById)}</span>
                    <span className="s ellipsis">
                      <span className="sr-only">{d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}, </span>
                      {stats.sets} sets · {s.exercises.length} exercise{s.exercises.length === 1 ? '' : 's'}{stats.volume > 0 ? ` · ${volumeText(stats.volume)} lb` : ''}
                    </span>
                    {latestStamp(s) > Date.now() && <span className="hist-warn">{FUTURE_NOTE}</span>}
                  </span>
                  {badge && <RecordBadges c={badge.categories} />}
                  <Icon name="chevronRight" size={18} />
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
