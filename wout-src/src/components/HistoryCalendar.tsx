import { useMemo, useState } from 'react';
import type { Session } from '../../shared/workout.ts';
import { sessionTime } from '../../shared/records.ts';
import { go } from '../lib/hooks.ts';
import { shortDate } from '../lib/format.ts';
import { Icon } from './Icon.tsx';

const DAY = 86_400_000;
const startOfDay = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
const startOfWeek = (at: number) => { const d = new Date(startOfDay(at)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const addDays = (at: number, n: number) => { const d = new Date(at); d.setDate(d.getDate() + n); return d.getTime(); };
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Current run of weeks with 2+ workouts (this week counts once it reaches 2). */
function weekStreak(sessions: Session[]) {
  const perWeek = new Map<number, number>();
  for (const s of sessions) { const w = startOfWeek(sessionTime(s)); perWeek.set(w, (perWeek.get(w) ?? 0) + 1); }
  let w = startOfWeek(Date.now()), streak = 0;
  if ((perWeek.get(w) ?? 0) < 2) w = startOfWeek(w - DAY);
  while ((perWeek.get(w) ?? 0) >= 2) { streak++; w = startOfWeek(w - DAY); }
  return streak;
}

/** Four-week (Mon-start) calendar ending with the current week; arrows page by four weeks. */
export function HistoryCalendar({ sessions, records }: { sessions: Session[]; records: Map<string, number> }) {
  const [page, setPage] = useState(0);
  const now = Date.now(), today = startOfDay(now);
  const start = addDays(startOfWeek(now), -21 - 28 * page);
  const end = addDays(start, 28);
  const earliest = sessions.length ? Math.min(...sessions.map(sessionTime)) : now;
  const streak = useMemo(() => weekStreak(sessions), [sessions]);

  const { days, inWindow, withRecords } = useMemo(() => {
    const byDay = new Map<number, Session[]>();
    for (const s of sessions) { const d = startOfDay(sessionTime(s)); byDay.set(d, [...(byDay.get(d) ?? []), s]); }
    const days = Array.from({ length: 28 }, (_, i) => {
      const at = addDays(start, i), list = byDay.get(at) ?? [];
      return { at, list, recs: list.reduce((n, s) => n + (records.get(s.id) ?? 0), 0) };
    });
    const inWindow = sessions.filter(s => { const t = sessionTime(s); return t >= start && t < end; });
    return { days, inWindow, withRecords: inWindow.filter(s => (records.get(s.id) ?? 0) > 0).length };
  }, [sessions, records, start, end]);

  const heading = page === 0 ? 'Last 4 weeks' : `${shortDate(start)} – ${shortDate(addDays(end, -1))}`;
  const meta = [`${withRecords} with record${withRecords === 1 ? '' : 's'}`, page === 0 && streak > 0 ? `${streak}-week streak` : ''].filter(Boolean).join(' · ');

  return (
    <section className="hist-cal" aria-label={heading}>
      <div className="hist-cal-head">
        <div className="grow">
          <div className="hist-cal-k">{heading}</div>
          <div className="hist-cal-v">{inWindow.length} workout{inWindow.length === 1 ? '' : 's'}</div>
          <div className="hist-cal-s">{meta}</div>
        </div>
        <button className="hist-cal-nav" aria-label="Earlier weeks" disabled={start <= earliest} onClick={() => setPage(p => p + 1)}><Icon name="chevronLeft" size={16} stroke={2.6} /></button>
        <button className="hist-cal-nav" aria-label="Later weeks" disabled={page === 0} onClick={() => setPage(p => Math.max(0, p - 1))}><Icon name="chevronRight" size={16} stroke={2.6} /></button>
      </div>
      <div className="hist-cal-grid hist-cal-wd" aria-hidden="true">{WEEKDAYS.map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="hist-cal-grid">
        {days.map(({ at, list, recs }) => {
          const d = new Date(at);
          const text = d.getDate() === 1 ? shortDate(at) : String(d.getDate());
          const cls = 'hist-day' + (list.length ? (recs ? ' rec' : ' on') : '') + (at === today ? ' today' : at > today ? ' future' : '') + (d.getDate() === 1 ? ' m' : '');
          if (!list.length) return <span key={at} className={cls}>{text}</span>;
          const label = `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}: ${list.length} workout${list.length > 1 ? 's' : ''}${recs ? `, ${recs} record${recs > 1 ? 's' : ''}` : ''}`;
          const latest = list.reduce((a, b) => (sessionTime(b) > sessionTime(a) ? b : a));
          return <button key={at} className={cls} aria-label={label} title={label} onClick={() => go('history/' + latest.id)}>{text}</button>;
        })}
      </div>
      <div className="hist-cal-legend" aria-hidden="true">
        <span><i className="on" />Workout</span>
        <span><i className="rec" />Records broken</span>
        <span><i className="today" />Today</span>
      </div>
    </section>
  );
}
