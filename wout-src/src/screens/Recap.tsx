import { useMemo, useRef, useState, type ReactNode } from 'react';
import { exerciseById } from '../../shared/catalog.ts';
import { buildAppearances, buildRecap, recordCategories, sessionTime, type RecapCard, type RecordCategories } from '../../shared/records.ts';
import { pastSessionTitle, sessionTitle } from '../../shared/session-title.ts';
import { goalTime } from '../../shared/progress-goals.ts';
import { useWout } from '../lib/store.tsx';
import { go } from '../lib/hooks.ts';
import { dayLabel, lb, shortDate, whole } from '../lib/format.ts';
import { bwFromDisplay, bwStep, bwToDisplay, fmtBw, getBwUnit, useBwUnit } from '../lib/units.ts';
import { Icon, type IconName } from '../components/Icon.tsx';

const name = (id: string) => exerciseById.get(id)?.name ?? 'Exercise';
const set = (s: { weight: number; reps: number }) => `${lb(s.weight)} × ${s.reps}`;
const pctText = (v: number) => (v <= 5 ? '<5' : v >= 95 ? '>95' : String(Math.round(v)));
const goalDateLabel = (date: string) => shortDate(goalTime(date) + new Date().getTimezoneOffset() * 60_000);

export function useRecap(sessionId: string) {
  const { state } = useWout();
  return useMemo(() => buildRecap(state, exerciseById, sessionId), [state, sessionId]);
}

/** Full-screen deck of recap cards for one finished workout. */
export function RecapScreen({ sessionId, onClose = () => go('history') }: { sessionId: string; onClose?: () => void }) {
  const { state, toast } = useWout();
  const session = state.history.find(s => s.id === sessionId);
  const cards = useRecap(sessionId);
  const [index, setIndex] = useState(0);
  const deck = useRef<HTMLDivElement>(null);
  if (!session) return <div className="card empty"><strong>Workout not found</strong><a href="#/history">Back to history</a></div>;
  const records = cards[0]?.kind === 'summary' ? cards[0].records : 0;
  const onScroll = () => {
    const el = deck.current; if (!el) return;
    const w = el.firstElementChild?.getBoundingClientRect().width ?? el.clientWidth;
    setIndex(Math.max(0, Math.min(cards.length - 1, Math.round(el.scrollLeft / (w + 12)))));
  };
  const goTo = (i: number) => {
    const el = deck.current; const child = el?.children[i] as HTMLElement | undefined;
    child?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };
  const share = async () => {
    const text = shareText(cards[index], session) + '\n— logged with Wout';
    try {
      if (navigator.share) await navigator.share({ title: 'Wout', text });
      else { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); }
    } catch { /* cancelled */ }
  };
  return (
    <div className="recap">
      <div className="recap-head">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="small muted" style={{ fontWeight: 700 }}>{dayLabel(sessionTime(session))} · workout saved</div>
          <button className="icon-btn round sm" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        <h1 className="title" style={{ fontSize: 28 }}>{records ? `${records} record${records === 1 ? '' : 's'} broken` : 'Nice work'}</h1>
        <div className="small muted">{cards.length > 1 ? 'Swipe through your cards' : 'Your workout summary'}</div>
      </div>
      <div className="recap-deck" ref={deck} onScroll={onScroll}>
        {cards.map((c, i) => <CardView key={c.id} card={c} index={i} total={cards.length} session={session} />)}
      </div>
      {cards.length > 1 && (
        <div className="recap-dots" role="tablist" aria-label="Cards">
          {cards.map((c, i) => <button key={c.id} role="tab" aria-selected={i === index} aria-label={`Card ${i + 1}`} className={i === index ? 'on' : ''} onClick={() => goTo(i)} />)}
        </div>
      )}
      <div className="recap-actions">
        <button className="btn lg" style={{ background: 'var(--rc-card)', color: 'var(--ink)' }} onClick={share}><Icon name="upload" size={18} />Share card</button>
        <button className="btn lg dark grow" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

function Shell({ tone, kicker, icon, index, total, children }: { tone: string; kicker: string; icon?: IconName; index: number; total: number; children: ReactNode }) {
  return (
    <section className={'rc ' + tone} aria-roledescription="card" aria-label={`${kicker}, card ${index + 1} of ${total}`}>
      <div className="rc-top">
        <span className="rc-kicker">{icon && <Icon name={icon} size={14} stroke={2.4} />}{kicker}</span>
        <span className="rc-count">{index + 1} / {total}</span>
      </div>
      {children}
    </section>
  );
}

function CardView({ card: c, index, total, session }: { card: RecapCard; index: number; total: number; session: Parameters<typeof sessionTitle>[0] & { note?: string } }) {
  const p = { index, total };
  switch (c.kind) {
    case 'summary':
      return (
        <Shell tone="card" kicker="Workout" {...p}>
          <div className="rc-title">{pastSessionTitle(session, exerciseById)}</div>
          <div className="rc-stats">
            <div className="a"><b>{c.sets}</b><span>sets</span></div>
            <div className="b"><b>{c.exercises}</b><span>exercises</span></div>
            <div className="c"><b>{c.volume >= 10000 ? `${lb(c.volume / 1000)}k` : whole(c.volume)}</b><span>lb volume</span></div>
          </div>
          <div className="rc-rows">
            {c.rows.map(r => (
              <div key={r.exerciseId} className="rc-row">
                <span className="ellipsis">{name(r.exerciseId)}</span>
                <span className="row" style={{ gap: 6, flexShrink: 0 }}>{r.badge && <span className={'rc-badge' + (r.badge === 'NEW' ? ' new' : '')}>{r.badge}</span>}{set(r.best)}</span>
              </div>
            ))}
          </div>
          {session.note && <div className="rc-note-box">“{session.note.length > 140 ? session.note.slice(0, 140) + '…' : session.note}”</div>}
          <div className="rc-foot">{c.records ? `${c.records} record${c.records === 1 ? '' : 's'} · swipe for details →` : total > 1 ? 'Swipe for more →' : 'Keep showing up — records follow.'}</div>
        </Shell>
      );
    case 'levelup':
      return (
        <Shell tone="bold" kicker="Level up" icon="milestone" {...p}>
          <div className="rc-name" style={{ marginTop: 20 }}>{name(c.exerciseId)}</div>
          <div className="rc-levels">{c.from} <span>→</span><br />{c.to}</div>
          {c.rating.kind !== 'tier' && <div className="rc-note">Stronger than {pctText(c.rating.value)}% of {c.refBw ? `lifters at ${fmtBw(c.refBw, 0)}` : 'lifters'} in the community data{c.rating.kind === 'proxy' ? ' (machine estimate)' : ''}.</div>}
          {c.rating.kind === 'tier' && <div className="rc-note">Provisional tier from machine-family standards.</div>}
          {c.next && <div className="rc-panel">Next: {c.next.level} at {lb(c.next.e1rm, 0)} lb est. 1RM <span style={{ opacity: 0.75 }}>(+{lb(c.next.gap, 0)} lb)</span></div>}
        </Shell>
      );
    case 'jump':
      return (
        <Shell tone="b" kicker="Big jump" icon="milestone" {...p}>
          <div className="rc-label">Percentile, best-to-date</div>
          <div className="rc-name">{name(c.exerciseId)}</div>
          <div className="rc-big">+{Math.round(c.toPct - c.fromPct)}<small> pts</small></div>
          <div className="rc-sub">{pctText(c.fromPct)}% → {pctText(c.toPct)}% {c.sinceLabel === 'since your first log' ? `since your first log (${c.days} days)` : `in ${c.days} days`}</div>
          <div className="rc-panel">
            <div className="rc-jumpbar"><div style={{ width: c.fromPct + '%' }} /><div className="gain" style={{ left: c.fromPct + '%', width: (c.toPct - c.fromPct) + '%' }} /></div>
            <div className="tiny" style={{ marginTop: 6, opacity: 0.8 }}>{c.sinceLabel === 'since your first log' ? `Compared with your first logged best (${c.days} days ago)` : `Compared with your best-to-date as of ${c.days} days ago`}, at {fmtBw(c.refBw, 0)} bodyweight{c.estimate ? ' · machine estimate' : ''}.</div>
          </div>
        </Shell>
      );
    case 'e1rm':
      return (
        <Shell tone="b" kicker="New record" icon="trophy" {...p}>
          <div className="rc-label">Best estimated 1RM</div>
          <div className="rc-name">{name(c.exerciseId)}</div>
          <div className="rc-big">{lb(c.value, 0)}<small> lb</small></div>
          <div className="rc-sub">from {set(c.from)} · was {lb(c.previous, 0)} lb</div>
          {c.pctFrom !== null && c.pctTo !== null && (
            <div className="rc-panel">
              <div className="row" style={{ justifyContent: 'space-between' }}><span>Percentile{c.estimate ? ' (estimate)' : ''}</span><span>{pctText(c.pctFrom)}% → <b>{pctText(c.pctTo)}%</b></span></div>
              <div className="rc-jumpbar"><div style={{ width: c.pctFrom + '%' }} /><div className="gain" style={{ left: c.pctFrom + '%', width: Math.max(1, c.pctTo - c.pctFrom) + '%' }} /></div>
            </div>
          )}
        </Shell>
      );
    case 'heaviest': {
      const max = Math.max(...c.trend), min = Math.min(...c.trend), span = Math.max(1, max - min);
      const pts = c.trend.map((v, i) => `${(i / Math.max(1, c.trend.length - 1)) * 260 + 8},${62 - ((v - min) / span) * 52}`).join(' ');
      return (
        <Shell tone="a" kicker="New record" icon="trophy" {...p}>
          <div className="rc-label">Heaviest weight</div>
          <div className="rc-name">{name(c.exerciseId)}</div>
          <div className="rc-big">{lb(c.set.weight)}<small> lb</small></div>
          <div className="rc-sub">× {c.set.reps} rep{c.set.reps === 1 ? '' : 's'}</div>
          <span className="rc-chip">+{lb(c.set.weight - c.previous.weight)} lb over {lb(c.previous.weight)} lb ({shortDate(c.previous.at)})</span>
          {c.trend.length > 2 && <svg className="rc-spark" viewBox="0 0 276 70" role="img" aria-label={`Heaviest ${name(c.exerciseId)} weight over recent workouts`}><polyline points={pts} fill="none" stroke="var(--rc-accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>}
        </Shell>
      );
    }
    case 'goal':
      return (
        <Shell tone="card" kicker={c.status === 'reached' ? 'Goal reached' : 'Goal progress'} icon="target" {...p}>
          <div className="rc-label">{name(c.exerciseId)} · by {goalDateLabel(c.date)}</div>
          <div className="rc-big" style={{ fontSize: 46, lineHeight: '52px' }}>{set(c.target)}</div>
          <div className="rc-sub">Today's best set {set(c.todayBest)}</div>
          <div className="rc-goalbar"><div style={{ width: Math.round(c.pct * 100) + '%' }} /></div>
          <div className="row tiny" style={{ justifyContent: 'space-between', fontWeight: 700, opacity: 0.75, marginTop: 6 }}><span>{Math.round(c.pct * 100)}% there</span><span>est. 1RM {lb(c.best, 0)} / {lb(c.targetE1rm, 0)} lb</span></div>
          <div className={'rc-status ' + (c.status === 'reached' || c.status === 'easy' || c.status === 'realistic' ? 'good' : 'stretch')}>
            {c.status === 'reached' ? 'You hit it — set the next one on the Goals tab.'
              : c.status === 'easy' || c.status === 'realistic' ? `On track · needs +${lb(c.need)} lb/week${c.pace > 0 ? `, you're at +${lb(c.pace)}` : ''}`
              : `Stretch · needs +${lb(c.need)} lb/week — adjust it on the Goals tab anytime`}
          </div>
        </Shell>
      );
    case 'exVolume':
      return (
        <Shell tone="c" kicker={c.allTime ? 'New record' : 'Best in a while'} icon="volume" {...p}>
          <div className="rc-label">Most volume {c.allTime ? 'ever' : `of your last ${c.window}`}</div>
          <div className="rc-name">{name(c.exerciseId)}</div>
          <div className="rc-big">{whole(c.volume)}<small> lb</small></div>
          <div className="rc-sub">{c.sets} sets today</div>
          <div className="rc-vs">
            <div><span>Best of last {c.window}</span><div className="bar"><div style={{ width: (c.previousBest / c.volume) * 100 + '%' }} /></div><b>{whole(c.previousBest)}</b></div>
            <div><span>Today</span><div className="bar"><div className="today" style={{ width: '100%' }} /></div><b>{whole(c.volume)}</b></div>
          </div>
        </Shell>
      );
    case 'workout':
      return (
        <Shell tone="c" kicker="Big session" icon="volume" {...p}>
          <div className="rc-label">{c.metric === 'volume' ? 'Most total volume' : 'Most sets'} of your last {c.window} workouts</div>
          <div className="rc-big">{c.metric === 'volume' ? whole(c.value) : c.value}<small>{c.metric === 'volume' ? ' lb' : ' sets'}</small></div>
          <div className="rc-sub">Previous best {c.metric === 'volume' ? `${whole(c.previousBest)} lb` : `${c.previousBest} sets`}</div>
        </Shell>
      );
    case 'consistency':
      return (
        <Shell tone="d" kicker="Consistency" icon="flame" {...p}>
          <div className="rc-big" style={{ marginTop: 18 }}>{c.workouts14}<small> workouts</small></div>
          <div className="rc-sub" style={{ fontWeight: 800 }}>in the last 14 days</div>
          <div className="rc-note" style={{ marginTop: 4 }}>{c.weekStreak >= 2 ? `${c.weekStreak} weeks in a row with 2+ workouts.` : 'A steady rhythm — keep it going.'}</div>
          <div className="rc-cal">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={'h' + i} className="h">{d}</span>)}
            {c.calendar.map((d, i) => <span key={i} className={'d ' + d} />)}
          </div>
        </Shell>
      );
    case 'nearMiss':
      return (
        <Shell tone="card dashed" kicker="So close" {...p}>
          <div className="rc-label">{name(c.exerciseId)} · est. 1RM</div>
          <div className="rc-big">{lb(c.value, 0)}<small> lb</small></div>
          <div className="rc-sub">{lb(Math.max(0.5, c.short), 0)} lb short of your best ({lb(c.best, 0)})</div>
          {c.suggestions.length > 0 && (
            <div className="rc-panel soft">
              <div className="tiny" style={{ fontWeight: 700, opacity: 0.75 }}>Beat it next time</div>
              <div style={{ fontSize: 22, fontWeight: 800 }}>{set(c.suggestions[0])}{c.suggestions[1] && <span style={{ fontSize: 14, opacity: 0.7 }}> or {set(c.suggestions[1])}</span>}</div>
            </div>
          )}
        </Shell>
      );
  }
}

function shareText(c: RecapCard | undefined, session: Parameters<typeof sessionTitle>[0]): string {
  if (!c) return pastSessionTitle(session, exerciseById);
  switch (c.kind) {
    case 'summary': return `${pastSessionTitle(session, exerciseById)} — ${c.sets} sets, ${whole(c.volume)} lb${c.records ? `, ${c.records} record${c.records === 1 ? '' : 's'}` : ''}`;
    case 'levelup': return `Level up on ${name(c.exerciseId)}: ${c.from} → ${c.to}`;
    case 'jump': return `${name(c.exerciseId)}: +${Math.round(c.toPct - c.fromPct)} percentile points in ${c.days} days`;
    case 'e1rm': return `New best ${name(c.exerciseId)} est. 1RM: ${lb(c.value, 0)} lb (from ${set(c.from)})`;
    case 'heaviest': return `Heaviest ${name(c.exerciseId)} ever: ${set(c.set)}`;
    case 'goal': return `${name(c.exerciseId)} goal ${set(c.target)}: ${Math.round(c.pct * 100)}% there`;
    case 'exVolume': return `Most ${name(c.exerciseId)} volume ${c.allTime ? 'ever' : `in my last ${c.window} sessions`}: ${whole(c.volume)} lb`;
    case 'workout': return `Biggest workout of my last ${c.window}: ${c.metric === 'volume' ? `${whole(c.value)} lb` : `${c.value} sets`}`;
    case 'consistency': return `${c.workouts14} workouts in the last 14 days`;
    case 'nearMiss': return `${name(c.exerciseId)} est. 1RM ${lb(c.value, 0)} lb — ${lb(c.short, 0)} lb from my best`;
  }
}

/** Record categories and total per finished workout, for History badges. */
export function useRecordSummaries() {
  const { state } = useWout();
  return useMemo(() => {
    const all = buildAppearances(state, exerciseById);
    return new Map<string, { total: number; categories: RecordCategories }>(state.history.map(s => {
      const cards = buildRecap(state, exerciseById, s.id, all);
      return [s.id, { total: cards[0]?.kind === 'summary' ? cards[0].records : 0, categories: recordCategories(cards) }];
    }));
  }, [state]);
}
