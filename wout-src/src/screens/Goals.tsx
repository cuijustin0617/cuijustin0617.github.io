import { useMemo, useState } from 'react';
import { DEFAULT_SERIES, chartDay, goalTime, localDate, progressPoints, projectTrend, targetPoints, type GoalReps } from '../../shared/progress-goals.ts';
import { analyzeTarget, categorySeries, placeTarget, removeTarget, suggestBodyweight, suggestLift, suggestNewGoals, targetKey, targetsOf, upsertTarget, type Analysis, type Target } from '../../shared/goals.ts';
import { onTrack, type Realism } from '../../shared/goal-math.ts';
import { latestBodyweight } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { lb, shortDate } from '../lib/format.ts';
import { LineChart } from '../components/LineChart.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { NumberInput } from '../components/ExerciseCard.tsx';
import { ExercisePicker } from '../components/ExercisePicker.tsx';
import { bwFromDisplay, bwStep, bwToDisplay, fmtBw, getBwUnit, useBwUnit } from '../lib/units.ts';
import { Icon } from '../components/Icon.tsx';

const DAY = 86_400_000;
const dateLabel = (date: string) => shortDate(goalTime(date) + new Date().getTimezoneOffset() * 60_000);
const weeksLabel = (w: number) => (w < 1 ? 'this week' : `${Math.round(w)} week${Math.round(w) === 1 ? '' : 's'}`);
const targetText = (t: Target) => (t.kind === 'lift' ? `${lb(t.weight)} × ${t.reps}` : fmtBw(t.weight));
const CHIP: Record<Realism, { label: string; tone: string }> = {
  reached: { label: 'Reached', tone: 'reached' }, easy: { label: 'On track', tone: 'good' }, realistic: { label: 'On track', tone: 'good' },
  stretch: { label: 'Stretch', tone: 'stretch' }, unlikely: { label: 'Stretch', tone: 'stretch' },
};

/* ---------- Goal history (device-local; the export only holds current goals) ---------- */
type HistoryEntry = { key: string; title: string; target: string; date: string; outcome: 'reached' | 'ended'; detail: string };
const historyKey = (userId: string) => 'wout-goal-history-' + userId;
function readHistory(userId: string): HistoryEntry[] { try { const v = JSON.parse(localStorage.getItem(historyKey(userId)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function pushHistory(userId: string, e: HistoryEntry) { try { localStorage.setItem(historyKey(userId), JSON.stringify([e, ...readHistory(userId).filter(x => x.key !== e.key)].slice(0, 50))); } catch { /* private mode */ } }

export function GoalsTab() {
  const { state, update, user, toast } = useWout();
  useBwUnit();
  const { byId, name } = useCatalog();
  const [adjusting, setAdjusting] = useState<{ target: Target; original?: Target } | null>(null);
  const [picking, setPicking] = useState(false);
  const [seriesOpen, setSeriesOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showAllEnded, setShowAllEnded] = useState(false);
  const [history, setHistory] = useState(() => readHistory(user.id));
  const now = Date.now();
  const targets = useMemo(() => targetsOf(state).map(t => ({ t, a: analyzeTarget(state, byId, t, now) })), [state, byId]);
  const active = targets.filter(x => !x.a.ended);
  const ended = targets.filter(x => x.a.ended);
  // One card per category (a lift or bodyweight) holding all of its active targets, soonest first.
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; title: string; exerciseId: string | null; items: { t: Target; a: Analysis }[] }>();
    for (const x of active) {
      const key = x.t.kind === 'lift' ? x.t.exerciseId : 'bodyweight';
      const g = map.get(key) ?? { key, title: x.t.kind === 'lift' ? name(x.t.exerciseId) : 'Bodyweight', exerciseId: x.t.kind === 'lift' ? x.t.exerciseId : null, items: [] };
      g.items.push(x); map.set(key, g);
    }
    for (const g of map.values()) g.items.sort((a, b) => a.t.date.localeCompare(b.t.date));
    return [...map.values()].sort((a, b) => (a.exerciseId === null ? -1 : b.exerciseId === null ? 1 : a.items[0].t.date.localeCompare(b.items[0].t.date)));
  }, [targets]);
  const suggestions = useMemo(() => suggestNewGoals(state, byId, now, 2), [state, byId]);
  const title = (t: Target) => (t.kind === 'lift' ? name(t.exerciseId) : 'Bodyweight');

  const apply = (fn: (s: typeof state) => typeof state, message?: string) => update(s => fn(s), message);
  const archive = (t: Target, a: Analysis) => {
    const entry: HistoryEntry = { key: targetKey(t) + ':' + Date.now(), title: title(t), target: targetText(t), date: t.date,
      outcome: a.reachedByEnd || a.category === 'reached' ? 'reached' : 'ended',
      detail: t.kind === 'lift' && a.endValue !== null && a.targetValue ? `Best ${lb(a.endValue, 0)} of ${lb(a.targetValue, 0)} lb est. 1RM` : a.endValue !== null ? `${fmtBw(a.endValue)} at the end` : '' };
    if (apply(s => removeTarget(s, t))) { pushHistory(user.id, entry); setHistory(readHistory(user.id)); }
  };
  const replace = (from: Target, a: Analysis, to: Target) => {
    const entry: HistoryEntry = { key: targetKey(from) + ':' + Date.now(), title: title(from), target: targetText(from), date: from.date,
      outcome: a.reachedByEnd || a.category === 'reached' ? 'reached' : 'ended', detail: '' };
    try {
      const placed = placeTarget(state, byId, to, from);
      const next = placed.state;
      if (update(() => next, placed.target.date === to.date ? 'New goal set' : `New goal set for ${dateLabel(placed.target.date)} (your 3 goal dates are in use)`)) { if (a.ended || a.category === 'reached') { pushHistory(user.id, entry); setHistory(readHistory(user.id)); } }
    } catch (e) { toast((e as Error).message); }
  };
  const nudge = (t: Target, delta: number) => {
    const next: Target = { ...t, weight: Math.max(t.kind === 'lift' ? 0 : 50, t.weight + delta) } as Target;
    try { const s2 = upsertTarget(state, next, t); update(() => s2); } catch (e) { toast((e as Error).message); }
  };
  const add = (t: Target) => { try { const placed = placeTarget(state, byId, t); update(() => placed.state, placed.target.date === t.date ? 'Goal added' : `Goal added for ${dateLabel(placed.target.date)} (your 3 goal dates are in use)`); } catch (e) { toast((e as Error).message); } };

  return (
    <>
      {ended.length > 1 && (
        <div className="section-label">{ended.length} goals ended <button className="btn sm ghost" style={{ height: 28 }} onClick={() => {
          const entries = ended.map(({ t, a }) => ({ key: targetKey(t) + ':' + Date.now(), title: title(t), target: targetText(t), date: t.date, outcome: (a.reachedByEnd ? 'reached' : 'ended') as 'reached' | 'ended', detail: t.kind === 'lift' && a.endValue !== null && a.targetValue ? `Best ${lb(a.endValue, 0)} of ${lb(a.targetValue, 0)} lb est. 1RM` : '' }));
          if (update(s0 => ended.reduce((acc, { t }) => removeTarget(acc, t), s0), 'Ended goals moved to history')) { entries.forEach(e => pushHistory(user.id, e)); setHistory(readHistory(user.id)); }
        }}>Dismiss all</button></div>
      )}
      {(showAllEnded ? ended : ended.slice(0, 2)).map(({ t, a }) => (
        <section key={targetKey(t)} className={'goal-recap ' + (a.reachedByEnd ? 'reached' : '')}>
          <div className="tiny" style={{ fontWeight: 800, color: 'var(--rc-accent)' }}>{a.reachedByEnd ? 'Goal reached' : 'Goal period ended'} · {dateLabel(t.date)}</div>
          <div className="goal-recap-title">
            {a.reachedByEnd ? `${title(t)} ${targetText(t)} — done`
              : t.kind === 'lift' && a.change8w !== null && a.change8w > 0 ? `You moved ${title(t)} up ${lb(a.change8w, 0)} lb`
              : t.kind === 'bodyweight' && a.change8w ? `Bodyweight ${a.change8w > 0 ? '+' : '−'}${fmtBw(Math.abs(a.change8w))}` : `${title(t)} ${targetText(t)}`}
          </div>
          <div className="small muted">
            {t.kind === 'lift' && a.endValue !== null && a.targetValue
              ? `Best by ${dateLabel(t.date)}: ${lb(a.endValue, 0)} lb est. 1RM — ${Math.round(Math.min(1, a.endValue / a.targetValue) * 100)}% of ${lb(a.targetValue, 0)}${a.change8w !== null ? ` · ${a.change8w >= 0 ? '+' : '−'}${lb(Math.abs(a.change8w), 0)} lb in the 8 weeks before` : ''}.`
              : t.kind === 'bodyweight' && a.endValue !== null ? `${fmtBw(a.endValue)} on ${dateLabel(t.date)} · target ${targetText(t)}.` : 'No logs before the end date.'}
          </div>
          {a.suggestion && (
            <div className="goal-suggest">
              <div className="tiny muted" style={{ fontWeight: 700 }}>{a.reachedByEnd ? 'Next step' : 'Keep the momentum'} — suggested goal</div>
              <div className="goal-suggest-big">{targetText(a.suggestion)} by {dateLabel(a.suggestion.date)}</div>
              <div className="row" style={{ gap: 8, marginTop: 10 }}>
                <button className="btn primary grow" onClick={() => replace(t, a, a.suggestion!)}>Set this goal</button>
                <button className="btn tonal" onClick={() => setAdjusting({ target: a.suggestion!, original: t })}>Adjust</button>
              </div>
            </div>
          )}
          <button className="btn sm ghost" style={{ alignSelf: 'center', marginTop: 6 }} onClick={() => archive(t, a)}>Dismiss · move to goal history</button>
        </section>
      ))}

      {!showAllEnded && ended.length > 2 && <button className="btn sm ghost" style={{ alignSelf: 'center' }} onClick={() => setShowAllEnded(true)}>Show {ended.length - 2} more ended goal{ended.length - 2 === 1 ? '' : 's'}</button>}
      {ended.length > 0 && active.length > 0 && <div className="section-label">Active goals</div>}
      {active.length === 0 && ended.length === 0 && (
        <div className="card empty"><strong>No goals yet</strong>Pick a suggestion below or set your own. Targets stay realistic as you train.</div>
      )}
      {groups.map(g => (
        <GoalGroupCard key={g.key} title={g.title} exerciseId={g.exerciseId} items={g.items}
          onNudge={nudge} onAdjust={(t) => setAdjusting({ target: t, original: t })}
          onSwitch={(from, to) => { try { const s2 = upsertTarget(state, to, from); update(() => s2, 'Goal adjusted'); } catch (e) { toast((e as Error).message); } }}
          onNext={(t, a) => (a.suggestion ? replace(t, a, a.suggestion) : archive(t, a))}
          onAddTarget={() => {
            const date = localDate(now + 84 * DAY);
            const last = g.items.at(-1)!.t;
            const s0 = g.exerciseId ? suggestLift(state, byId, g.exerciseId, (last as { reps: GoalReps }).reps ?? 5, date, now) : suggestBodyweight(state, g.items[0].a.direction, date, now);
            setAdjusting({ target: s0 ?? { ...last, date } as Target });
          }} />
      ))}

      <div className="row" style={{ gap: 6 }}>
        <button className="btn tonal" onClick={() => setPicking(true)}><Icon name="plus" size={16} stroke={2.6} />Lift goal</button>
        <button className="btn tonal" onClick={() => {
          const s = latestBodyweight(state) !== null ? suggestBodyweight(state, -1, localDate(now + 56 * DAY), now) : null;
          setAdjusting({ target: s ?? { kind: 'bodyweight', date: localDate(now + 56 * DAY), weight: 170 } });
        }}><Icon name="plus" size={16} stroke={2.6} />Bodyweight goal</button>
      </div>

      {suggestions.length > 0 && (
        <>
          <div className="section-label">Suggested from your trend</div>
          {suggestions.map((s, i) => s.kind === 'lift' && (
            <section key={targetKey(s)} className={'goal-idea ' + (i ? 'c' : 'b')}>
              <div className="grow">
                <div style={{ fontWeight: 800 }}>{name(s.exerciseId)} {targetText(s)} by {dateLabel(s.date)}</div>
                <div className="tiny muted">Best now {analyzeTarget(state, byId, s, now).currentLabel} · realistic at your recent pace</div>
              </div>
              <button className="btn sm" style={{ background: 'var(--rc-card)' }} onClick={() => add(s)}>+ Add</button>
            </section>
          ))}
        </>
      )}

      <GoalCharts skip={new Set(groups.map(g => g.exerciseId ?? 'bodyweight'))} />

      {history.length > 0 && (
        <section className="card">
          <button className="row" style={{ width: '100%', justifyContent: 'space-between', minHeight: 36 }} onClick={() => setHistoryOpen(o => !o)} aria-expanded={historyOpen}>
            <span style={{ fontWeight: 700 }}>Goal history</span>
            <span className="small muted">{history.length} past goal{history.length === 1 ? '' : 's'} <Icon name={historyOpen ? 'chevronDown' : 'chevronRight'} size={14} /></span>
          </button>
          {historyOpen && history.map(h => (
            <div key={h.key} className="row small" style={{ justifyContent: 'space-between', padding: '6px 0', borderTop: '1px solid var(--outline-2)' }}>
              <span>{h.outcome === 'reached' ? '✓ ' : ''}{h.title} {h.target} · {dateLabel(h.date)}</span>
              <span className="muted">{h.detail}</span>
            </div>
          ))}
        </section>
      )}

      {picking && <ExercisePicker title="Goal lift" onClose={() => setPicking(false)} onPick={id => {
        setPicking(false);
        const date = localDate(now + 56 * DAY);
        setAdjusting({ target: suggestLift(state, byId, id, 5, date, now) ?? { kind: 'lift', date, exerciseId: id, weight: 0, reps: 5 } });
      }} />}
      {adjusting && <AdjustSheet initial={adjusting.target} original={adjusting.original} onClose={() => setAdjusting(null)} />}
      {seriesOpen && <SeriesEditor onClose={() => setSeriesOpen(false)} />}
    </>
  );
}

/** Adjust a goal: target, reps, date, with a live realism meter and "Suggest for me". */
function AdjustSheet({ initial, original, onClose }: { initial: Target; original?: Target; onClose: () => void }) {
  const { state, update, toast } = useWout();
  const unit = useBwUnit();
  const { byId, name } = useCatalog();
  const now = Date.now();
  const [t, setT] = useState<Target>(initial);
  const a = analyzeTarget(state, byId, t, now);
  const isLift = t.kind === 'lift';
  const weeksFromNow = (w: number) => localDate(now + w * 7 * DAY);
  const choice = [4, 8, 12].find(w => weeksFromNow(w) === t.date);
  const suggest = () => {
    const s = isLift ? suggestLift(state, byId, (t as { exerciseId: string }).exerciseId, (t as { reps: GoalReps }).reps, t.date, now) : suggestBodyweight(state, a.direction, t.date, now);
    if (s) setT(s); else toast('Log this lift a couple of times first.');
  };
  const save = () => {
    try { const next = upsertTarget(state, t, original); if (update(() => next, original ? 'Goal updated' : 'Goal added')) onClose(); }
    catch (e) { toast((e as Error).message); }
  };
  const position = { reached: 4, easy: 20, realistic: 42, stretch: 68, unlikely: 90 }[a.category];
  const realismText = { reached: 'Already there', easy: 'Easy', realistic: 'Realistic', stretch: 'Stretch', unlikely: 'Unlikely' }[a.category];
  return (
    <Sheet title={`${isLift ? name((t as { exerciseId: string }).exerciseId) : 'Bodyweight'} goal`} onClose={onClose}
      actions={<button className="btn sm tonal" onClick={suggest}>Suggest for me</button>}>
      <div className="card hi">
        <div className="tiny muted" style={{ fontWeight: 700 }}>Target</div>
        <div className="row" style={{ gap: 10, marginTop: 6 }}>
          <button className="goal-step lg" aria-label="Lower target" onClick={() => setT({ ...t, weight: Math.max(0, t.weight - (isLift ? 5 : bwStep())) } as Target)}><Icon name="minus" size={20} stroke={2.6} /></button>
          <div className="grow" style={{ textAlign: 'center' }}>
            <NumberInput key={unit} className="goal-input" value={isLift ? t.weight : Math.round(bwToDisplay(t.weight) * 10) / 10} onCommit={w => setT({ ...t, weight: isLift ? w : bwFromDisplay(w) } as Target)} label={isLift ? 'Target weight in pounds' : `Target bodyweight in ${unit}`} max={isLift ? 3000 : 1500} />
            <div className="tiny muted" style={{ fontWeight: 700 }}>{isLift ? 'lb' : `${unit} bodyweight`}</div>
          </div>
          <button className="goal-step lg" aria-label="Raise target" onClick={() => setT({ ...t, weight: t.weight + (isLift ? 5 : bwStep()) } as Target)}><Icon name="plus" size={20} stroke={2.6} /></button>
        </div>
        {isLift && (
          <div className="seg sm" style={{ marginTop: 12 }}>
            {([1, 5, 8] as GoalReps[]).map(r => <button key={r} aria-pressed={(t as { reps: number }).reps === r} onClick={() => setT({ ...t, reps: r } as Target)}>× {r}</button>)}
          </div>
        )}
      </div>
      <div className="card hi">
        <div className="tiny muted" style={{ fontWeight: 700 }}>By</div>
        <div className="seg sm" style={{ marginTop: 8 }}>
          {[4, 8, 12].map(w => <button key={w} aria-pressed={choice === w} onClick={() => setT({ ...t, date: weeksFromNow(w) })}>{w} wk</button>)}
        </div>
        <input type="date" className="input on-surface" style={{ marginTop: 8, height: 40 }} min={localDate(now + DAY)} value={t.date} onChange={e => e.target.value && setT({ ...t, date: e.target.value })} aria-label="Goal date" />
      </div>
      <div className={'goal-meter ' + CHIP[a.category].tone}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <strong>{realismText}</strong>
          <span className="tiny" style={{ fontWeight: 700 }}>
            {a.category === 'reached' ? `best now ${a.currentLabel}` : isLift ? `needs +${lb(a.need)} lb/wk · you: ${a.pace >= 0 ? '+' : '−'}${lb(Math.abs(a.pace))}` : `needs ${a.direction > 0 ? '+' : '−'}${fmtBw(a.need)}/wk · you: ${a.pace >= 0 ? '+' : '−'}${fmtBw(Math.abs(a.pace))}`}
          </span>
        </div>
        <div className="goal-scale"><div className="knob" style={{ left: position + '%' }} /></div>
        <div className="row tiny" style={{ justifyContent: 'space-between', fontWeight: 700, opacity: 0.8 }}><span>Easy</span><span>Realistic</span><span>Stretch</span><span>Unlikely</span></div>
      </div>
      <button className="btn primary lg block" onClick={save} disabled={!t.weight}>Save goal</button>
      {original && <button className="btn ghost" style={{ color: 'var(--error)' }} onClick={() => { update(s => removeTarget(s, original), 'Goal removed'); onClose(); }}>Remove goal</button>}
    </Sheet>
  );
}

/** Trend charts. Targets from ended goals are not drawn. */
function GoalCharts({ skip }: { skip: Set<string> }) {
  const { state } = useWout();
  const { byId } = useCatalog();
  const [seriesOpen, setSeriesOpen] = useState(false);
  const now = Date.now();
  const today = chartDay(now);
  const activeGoals = useMemo(() => (state.progressGoals ?? []).filter(g => g.date >= localDate(now)), [state.progressGoals]);
  const series = state.progressSeries ?? DEFAULT_SERIES;
  const futureGoal = activeGoals.map(g => goalTime(g.date)).filter(t => t > today).at(-1);
  const end = futureGoal ?? today + 90 * DAY;
  const charts = useMemo(() => series.filter(id => !skip.has(id)).map(id => {
    const exercise = id === 'bodyweight' ? undefined : byId.get(id);
    if (id !== 'bodyweight' && !exercise) return null;
    const points = progressPoints(state, exercise, now);
    if (!points.length) return null;
    return { id, title: exercise?.name ?? 'Bodyweight', points, targets: targetPoints(activeGoals, exercise, state), projection: projectTrend(points, today, end, 0) };
  }).filter(Boolean) as { id: string; title: string; points: any[]; targets: any[]; projection: any[] }[], [series, state, activeGoals, end, skip]);
  return (
    <>
      <div className="section-label">{charts.length ? 'Other trends' : 'Trends'} <button className="btn sm ghost" style={{ height: 28 }} onClick={() => setSeriesOpen(true)}>Choose charts</button></div>
      {charts.map(c => (
        <section key={c.id} className="card hi">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2 className="card-title ellipsis">{c.title}</h2>
            <div className="small muted" style={{ flexShrink: 0 }}><strong style={{ color: 'var(--ink)' }}>{lb(c.points.at(-1).value, 0)} lb</strong>{c.id === 'bodyweight' ? '' : ' est. 1RM'}</div>
          </div>
          <LineChart points={c.points} targets={c.targets} projection={c.projection} label={`${c.title} history and projection`} />
        </section>
      ))}
      {seriesOpen && <SeriesEditor onClose={() => setSeriesOpen(false)} />}
    </>
  );
}

function SeriesEditor({ onClose }: { onClose: () => void }) {
  const { state, update } = useWout();
  const { name } = useCatalog();
  const series = state.progressSeries ?? DEFAULT_SERIES;
  const logged = new Set<string>();
  for (const s of state.history) for (const e of s.exercises) logged.add(e.exerciseId);
  const options = [...new Set(['bodyweight', ...series, ...logged])];
  const toggle = (id: string) => update(s => {
    const cur = s.progressSeries ?? DEFAULT_SERIES;
    return { ...s, progressSeries: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] };
  });
  return (
    <Sheet title="Charts" onClose={onClose}>
      <div className="group">
        {options.map(id => (
          <label key={id} className="list-row" style={{ minHeight: 46, cursor: 'pointer' }}>
            <span className="grow t">{id === 'bodyweight' ? 'Bodyweight' : name(id)}</span>
            <input type="checkbox" checked={series.includes(id)} onChange={() => toggle(id)} style={{ width: 20, height: 20, accentColor: 'var(--primary)' }} />
          </label>
        ))}
      </div>
    </Sheet>
  );
}

/**
 * All active targets for one lift (or bodyweight): a time-axis graph of best-to-date, a dashed
 * projection at your recent pace, a "today" marker and each target as a labelled diamond — then
 * the targets themselves (scrollable when there are more than three).
 */
function GoalGroupCard({ title, exerciseId, items, onNudge, onAdjust, onSwitch, onNext, onAddTarget }: {
  title: string; exerciseId: string | null; items: { t: Target; a: Analysis }[];
  onNudge: (t: Target, delta: number) => void; onAdjust: (t: Target) => void; onSwitch: (from: Target, to: Target) => void;
  onNext: (t: Target, a: Analysis) => void; onAddTarget: () => void;
}) {
  const { state } = useWout();
  useBwUnit();
  const { byId } = useCatalog();
  const now = Date.now();
  const series = useMemo(() => categorySeries(state, byId, exerciseId, now), [state, byId, exerciseId]);
  // Plot on local calendar days (noon) so axis labels show the goal's own date in every time zone.
  const localDay = (date: string) => new Date(date + 'T12:00:00').getTime();
  const today = now;
  const lastDate = localDay(items.at(-1)!.t.date);
  const lift = exerciseId !== null;
  const rate = lift ? Math.max(0, series.rate ?? 0) : series.rate ?? 0;
  const conv = (v: number) => (lift ? v : bwToDisplay(v));
  const projection = series.current !== null && lastDate > today
    ? [{ at: today, value: conv(series.current), note: '' }, { at: lastDate, value: conv(series.current + rate * ((lastDate - today) / (7 * DAY))), note: '' }] : [];
  const targets = items.filter(x => x.a.targetValue !== null).map(x => ({ at: localDay(x.t.date), value: conv(x.a.targetValue!), note: targetText(x.t).replace(' × ', '×') }));
  return (
    <section className="goal-group">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 className="card-title">{title}</h2>
        <span className="tiny muted" style={{ fontWeight: 700 }}>
          {series.current === null ? 'No logs yet' : lift ? `best ${lb(series.current, 0)} lb est. 1RM` : `now ${fmtBw(series.current)}`}
          {series.rate !== null && series.current !== null ? ` · ${rate >= 0 ? '+' : '−'}${lift ? `${lb(Math.abs(rate))} lb` : fmtBw(Math.abs(rate))}/wk` : ''}
        </span>
      </div>
      {series.points.length > 0 || targets.length > 0 ? (
        <LineChart points={series.points.map(p => ({ ...p, value: conv(p.value), note: "" }))} targets={targets} projection={projection} label={`${title} goals over time`}
          labelTargets today={today} since={today - 90 * DAY} unit={lift ? 'lb est. 1RM' : getBwUnit()} />
      ) : <div className="empty small">Log {title} to see your trend.</div>}
      <div className="goal-rows" role="list" aria-label={`${title} targets`}>
        {items.map(({ t, a }) => (
          <div key={targetKey(t)} className="goal-row" role="listitem">
            <div className="goal-row-date"><b>{dateLabel(t.date)}</b><span>{weeksLabel(a.weeks)}</span></div>
            <button className="goal-step sm" aria-label={`Lower ${title} target for ${dateLabel(t.date)}`} onClick={() => onNudge(t, lift ? -5 : -bwStep())}><Icon name="minus" size={16} stroke={2.6} /></button>
            <button className="goal-row-target grow" onClick={() => onAdjust(t)} aria-label={`Adjust ${title} target for ${dateLabel(t.date)}`}>
              <b>{targetText(t)}</b>
              <span>{a.current === null ? 'not started' : a.category === 'reached' ? 'reached' : lift ? `${Math.round(a.pct * 100)}% · needs +${lb(a.need)}/wk` : `needs ${a.direction < 0 ? '−' : '+'}${fmtBw(a.need)}/wk`}</span>
            </button>
            <button className="goal-step sm" aria-label={`Raise ${title} target for ${dateLabel(t.date)}`} onClick={() => onNudge(t, lift ? 5 : bwStep())}><Icon name="plus" size={16} stroke={2.6} /></button>
            {a.current === null ? <span className="goal-chip" style={{ background: 'var(--surface-hi)' }}>—</span> : <span className={'goal-chip ' + CHIP[a.category].tone}>{CHIP[a.category].label}</span>}
            {a.current !== null && !onTrack(a.category) && a.suggestion && (
              <button className="goal-row-fix" onClick={() => onSwitch(t, a.suggestion!)}>Make it {targetText(a.suggestion)}{a.suggestion.date !== t.date ? ` by ${dateLabel(a.suggestion.date)}` : ''} — realistic at your pace</button>
            )}
            {a.category === 'reached' && (
              <button className="goal-row-fix good" onClick={() => onNext(t, a)}>{a.suggestion ? `Reached — next: ${targetText(a.suggestion)} by ${dateLabel(a.suggestion.date)}` : 'Reached — move to history'}</button>
            )}
          </div>
        ))}
      </div>
      <button className="btn sm ghost" style={{ alignSelf: 'flex-start', paddingLeft: 2 }} onClick={onAddTarget}><Icon name="plus" size={14} stroke={2.6} />Add a {title === 'Bodyweight' ? 'bodyweight' : title} target</button>
    </section>
  );
}
