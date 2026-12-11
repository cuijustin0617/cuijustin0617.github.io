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

  const [reviewOpen, setReviewOpen] = useState(false);
  // Lead with the kindest story: a reached goal, then a lift that moved up, else the first.
  const first = ended.find(x => x.a.reachedByEnd) ?? ended.find(x => x.t.kind === 'lift' && (x.a.change8w ?? 0) > 0) ?? ended[0];
  const endedSummary = (() => {
    if (!first) return '';
    const { t, a } = first;
    if (a.reachedByEnd) return `${title(t)} ${targetText(t)} reached`;
    const share = t.kind === 'lift' && a.endValue !== null && a.targetValue ? ` · ${Math.round(Math.min(1, a.endValue / a.targetValue) * 100)}% of the way` : '';
    if (t.kind === 'lift' && a.change8w !== null && a.change8w > 0) return `${title(t)} moved up ${lb(a.change8w, 0)} lb${share}`;
    if (t.kind === 'bodyweight' && a.change8w) return `Bodyweight ${a.change8w > 0 ? '+' : '−'}${fmtBw(Math.abs(a.change8w))} · target ${targetText(t)}`;
    return `${title(t)} ${targetText(t)}${share}`;
  })();

  return (
    <>
      {ended.length > 0 && (
        <section className="goal-ended" aria-label="Ended goals">
          <span className="goal-ended-icon"><Icon name={ended.some(x => x.a.reachedByEnd) ? 'trophy' : 'flag'} size={20} /></span>
          <div className="grow">
            <div className="goal-ended-title">{ended.length === 1 ? 'Goal wrapped up' : `${ended.length} goals wrapped up`}</div>
            <div className="pg-meta ellipsis">{endedSummary}</div>
          </div>
          <button className="btn sm tonal" onClick={() => setReviewOpen(o => !o)} aria-expanded={reviewOpen}>{reviewOpen ? 'Hide' : 'Review'}</button>
        </section>
      )}
      {reviewOpen && ended.length > 1 && (
        <div className="goal-review-bar">
          <span className="pg-meta">Set a next goal or move them to history</span>
          <button className="pg-link" onClick={() => {
            const entries = ended.map(({ t, a }) => ({ key: targetKey(t) + ':' + Date.now(), title: title(t), target: targetText(t), date: t.date, outcome: (a.reachedByEnd ? 'reached' : 'ended') as 'reached' | 'ended', detail: t.kind === 'lift' && a.endValue !== null && a.targetValue ? `Best ${lb(a.endValue, 0)} of ${lb(a.targetValue, 0)} lb est. 1RM` : '' }));
            if (update(s0 => ended.reduce((acc, { t }) => removeTarget(acc, t), s0), 'Ended goals moved to history')) { entries.forEach(e => pushHistory(user.id, e)); setHistory(readHistory(user.id)); setReviewOpen(false); }
          }}>Dismiss all</button>
        </div>
      )}
      {reviewOpen && (showAllEnded ? ended : ended.slice(0, 2)).map(({ t, a }) => (
        <section key={targetKey(t)} className={'goal-recap' + (a.reachedByEnd ? ' reached' : '')}>
          <div className="goal-recap-kicker">{a.reachedByEnd ? 'Goal reached' : 'Goal period ended'} · {dateLabel(t.date)}</div>
          <div className="goal-recap-title">
            {a.reachedByEnd ? `${title(t)} ${targetText(t)} — done`
              : t.kind === 'lift' && a.change8w !== null && a.change8w > 0 ? `You moved ${title(t)} up ${lb(a.change8w, 0)} lb`
              : t.kind === 'bodyweight' && a.change8w ? `Bodyweight ${a.change8w > 0 ? '+' : '−'}${fmtBw(Math.abs(a.change8w))}` : `${title(t)} ${targetText(t)}`}
          </div>
          <div className="pg-meta">
            {t.kind === 'lift' && a.endValue !== null && a.targetValue
              ? `Best by ${dateLabel(t.date)}: ${lb(a.endValue, 0)} lb est. 1RM — ${Math.round(Math.min(1, a.endValue / a.targetValue) * 100)}% of ${lb(a.targetValue, 0)}${a.change8w !== null ? ` · ${a.change8w >= 0 ? '+' : '−'}${lb(Math.abs(a.change8w), 0)} lb in the 8 weeks before` : ''}.`
              : t.kind === 'bodyweight' && a.endValue !== null ? `${fmtBw(a.endValue)} on ${dateLabel(t.date)} · target ${targetText(t)}.` : 'No logs before the end date.'}
          </div>
          {a.suggestion && (
            <div className="goal-suggest">
              <div className="pg-meta">{a.reachedByEnd ? 'Next step' : 'Keep the momentum'} · suggested goal</div>
              <div className="goal-suggest-big">{targetText(a.suggestion)} by {dateLabel(a.suggestion.date)}</div>
              <div className="goal-suggest-actions">
                <button className="btn tonal sm" onClick={() => setAdjusting({ target: a.suggestion!, original: t })}>Adjust</button>
                <button className="btn primary sm" onClick={() => replace(t, a, a.suggestion!)}>Set this goal</button>
              </div>
            </div>
          )}
          <button className="pg-link goal-recap-dismiss" onClick={() => archive(t, a)}>Dismiss · move to goal history</button>
        </section>
      ))}
      {reviewOpen && !showAllEnded && ended.length > 2 && <button className="pg-link" style={{ alignSelf: 'center' }} onClick={() => setShowAllEnded(true)}>Show {ended.length - 2} more ended goal{ended.length - 2 === 1 ? '' : 's'}</button>}

      {active.length === 0 && ended.length === 0 && (
        <div className="pg-card empty"><strong>No goals yet</strong>Pick a suggestion below or set your own. Targets stay realistic as you train.</div>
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

      <div className="goal-new">
        <button className="btn sm tonal" onClick={() => setPicking(true)}><Icon name="plus" size={15} stroke={2.6} />Lift goal</button>
        <button className="btn sm tonal" onClick={() => {
          const s = latestBodyweight(state) !== null ? suggestBodyweight(state, -1, localDate(now + 56 * DAY), now) : null;
          setAdjusting({ target: s ?? { kind: 'bodyweight', date: localDate(now + 56 * DAY), weight: 170 } });
        }}><Icon name="plus" size={15} stroke={2.6} />Bodyweight goal</button>
      </div>

      {suggestions.length > 0 && (
        <>
          <div className="section-label pg-head"><h2>Suggested from your trend</h2></div>
          {suggestions.map((s, i) => s.kind === 'lift' && (
            <section key={targetKey(s)} className={'goal-idea ' + (i ? 'c' : 'b')}>
              <div className="grow">
                <div className="goal-idea-title">{name(s.exerciseId)} {targetText(s)} by {dateLabel(s.date)}</div>
                <div className="goal-idea-sub">Best now {analyzeTarget(state, byId, s, now).currentLabel} · realistic at your pace</div>
              </div>
              <button className="goal-idea-add" onClick={() => add(s)} aria-label={`Add goal: ${name(s.exerciseId)} ${targetText(s)} by ${dateLabel(s.date)}`}>Add</button>
            </section>
          ))}
        </>
      )}

      <GoalCharts skip={new Set(groups.map(g => g.exerciseId ?? 'bodyweight'))} />

      {history.length > 0 && (
        <section className="pg-list">
          <button className="pg-row" onClick={() => setHistoryOpen(o => !o)} aria-expanded={historyOpen}>
            <span className="grow pg-row-t">Goal history</span>
            <span className="pg-meta">{history.length} past goal{history.length === 1 ? '' : 's'}</span>
            <Icon name={historyOpen ? 'chevronDown' : 'chevronRight'} size={16} />
          </button>
          {historyOpen && history.map(h => (
            <div key={h.key} className="pg-row goal-history-row">
              <span className="grow"><span className="pg-row-t">{h.outcome === 'reached' ? '✓ ' : ''}{h.title} {h.target}</span><span className="pg-row-s">{dateLabel(h.date)}{h.detail ? ' · ' + h.detail : ''}</span></span>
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

const WEEK_CHOICES = [4, 8, 12];
const REALISM_POS: Record<Realism, number> = { reached: 4, easy: 12.5, realistic: 37.5, stretch: 62.5, unlikely: 87.5 };
const REALISM_STEPS = [['easy', 'Easy'], ['realistic', 'Realistic'], ['stretch', 'Stretch'], ['unlikely', 'Unlikely']] as const;

/** Adjust a goal: target stepper, reps, date chips, a live realism meter, Suggest and Save. */
function AdjustSheet({ initial, original, onClose }: { initial: Target; original?: Target; onClose: () => void }) {
  const { state, update, toast } = useWout();
  const unit = useBwUnit();
  const { byId, name } = useCatalog();
  const now = Date.now();
  const [t, setT] = useState<Target>(initial);
  const a = analyzeTarget(state, byId, t, now);
  const isLift = t.kind === 'lift';
  const weeksFromNow = (w: number) => localDate(now + w * 7 * DAY);
  const choice = WEEK_CHOICES.find(w => weeksFromNow(w) === t.date);
  const [pickDate, setPickDate] = useState(choice === undefined);
  const suggest = () => {
    const s = isLift ? suggestLift(state, byId, (t as { exerciseId: string }).exerciseId, (t as { reps: GoalReps }).reps, t.date, now) : suggestBodyweight(state, a.direction, t.date, now);
    if (s) setT(s); else toast('Log this lift a couple of times first.');
  };
  const save = () => {
    try { const next = upsertTarget(state, t, original); if (update(() => next, original ? 'Goal updated' : 'Goal added')) onClose(); }
    catch (e) { toast((e as Error).message); }
  };
  const step = isLift ? 5 : bwStep();
  const subject = isLift ? name((t as { exerciseId: string }).exerciseId) : 'Bodyweight';
  const fmtRate = (v: number) => (isLift ? `${lb(v)} lb` : fmtBw(v));
  const needText = a.category === 'reached' ? null
    : isLift ? `Needs +${fmtRate(a.need)}/week · you’ve averaged ${a.pace >= 0 ? '+' : '−'}${lb(Math.abs(a.pace))}`
    : `Needs ${a.direction > 0 ? '+' : '−'}${fmtRate(a.need)}/week · you’ve averaged ${a.pace >= 0 ? '+' : '−'}${fmtBw(Math.abs(a.pace))}`;
  return (
    <Sheet title={original ? 'Adjust goal' : 'New goal'} onClose={onClose}>
      <div className="pg-meta goal-sheet-sub">{subject} · best now {a.currentLabel}{isLift && a.current !== null ? ` (${lb(a.current, 0)} est. 1RM)` : ''}</div>

      <div className="goal-field-label">Target</div>
      <div className="goal-stepper">
        <button className="goal-step-btn" aria-label="Lower target" onClick={() => setT({ ...t, weight: Math.max(0, t.weight - step) } as Target)}><Icon name="minus" size={20} stroke={2.6} /></button>
        <div className="goal-stepper-value">
          <NumberInput key={unit} className="goal-input" value={isLift ? t.weight : Math.round(bwToDisplay(t.weight) * 10) / 10} onCommit={w => setT({ ...t, weight: isLift ? w : bwFromDisplay(w) } as Target)} label={isLift ? 'Target weight in pounds' : `Target bodyweight in ${unit}`} max={isLift ? 3000 : 1500} />
          <span>{isLift ? `lb × ${(t as { reps: number }).reps}` : unit}</span>
        </div>
        <button className="goal-step-btn" aria-label="Raise target" onClick={() => setT({ ...t, weight: t.weight + step } as Target)}><Icon name="plus" size={20} stroke={2.6} /></button>
      </div>
      {isLift && (
        <div className="pg-seg" role="group" aria-label="Reps">
          {([1, 5, 8] as GoalReps[]).map(r => <button key={r} aria-pressed={(t as { reps: number }).reps === r} onClick={() => setT({ ...t, reps: r } as Target)}>{r} rep{r === 1 ? '' : 's'}</button>)}
        </div>
      )}

      <div className="goal-field-label">By</div>
      <div className="goal-date-chips">
        {WEEK_CHOICES.map(w => (
          <button key={w} className="pg-chip" aria-pressed={choice === w} onClick={() => { setPickDate(false); setT({ ...t, date: weeksFromNow(w) }); }}>
            {w} wk{choice === w ? ` · ${dateLabel(t.date)}` : ''}
          </button>
        ))}
        <button className="pg-chip" aria-pressed={choice === undefined} onClick={() => setPickDate(true)}>
          <Icon name="calendar" size={15} stroke={2.2} />{choice === undefined ? dateLabel(t.date) : 'Pick date'}
        </button>
      </div>
      {pickDate && <input type="date" className="input goal-date-input" min={localDate(now + DAY)} value={t.date} onChange={e => e.target.value && setT({ ...t, date: e.target.value })} aria-label="Goal date" />}

      <div className="goal-field-label">How realistic</div>
      <div className={'goal-meter ' + CHIP[a.category].tone}>
        <div className="goal-meter-bar">
          <span className="easy" /><span className="realistic" /><span className="stretch" /><span className="unlikely" />
          <i className="goal-meter-knob" style={{ left: `calc(${REALISM_POS[a.category]}% - 7px)` }} />
        </div>
        <div className="goal-meter-labels">
          {REALISM_STEPS.map(([id, label]) => (a.category === id ? <strong key={id}>{label}</strong> : <span key={id}>{label}</span>))}
        </div>
        <div className="goal-meter-need">{a.category === 'reached' ? <><strong>Already there</strong> · best now {a.currentLabel}</> : needText}</div>
      </div>

      <div className="goal-sheet-actions">
        {original ? <button className="goal-remove" onClick={() => { update(s => removeTarget(s, original), 'Goal removed'); onClose(); }}>Remove goal</button> : <span />}
        <div className="goal-sheet-buttons">
          <button className="btn tonal lg" onClick={suggest} aria-label="Suggest for me"><Icon name="sparkle" size={17} />Suggest</button>
          <button className="btn primary lg" onClick={save} disabled={!t.weight} aria-label="Save goal">Save</button>
        </div>
      </div>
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
      <div className="section-label pg-head">
        <h2>{charts.length ? 'Other trends' : 'Trends'}</h2>
        <button className="pg-link" onClick={() => setSeriesOpen(true)}>Choose charts</button>
      </div>
      {charts.map(c => (
        <section key={c.id} className="pg-card pg-chart">
          <div className="pg-card-head">
            <h2 className="pg-card-kicker ellipsis">{c.title}</h2>
            <div className="pg-meta" style={{ flexShrink: 0 }}><strong className="pg-strong">{lb(c.points.at(-1).value, 0)} lb</strong>{c.id === 'bodyweight' ? '' : ' est. 1RM'}</div>
          </div>
          <LineChart points={c.points} targets={c.targets} projection={c.projection} label={`${c.title} history and projection`} height={130} />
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
      <div className="pg-list">
        {options.map(id => (
          <label key={id} className="pg-row" style={{ cursor: 'pointer' }}>
            <span className="grow pg-row-t">{id === 'bodyweight' ? 'Bodyweight' : name(id)}</span>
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
  const [lead] = items;
  const fmtRate = (v: number) => (lift ? `${lb(v)} lb` : fmtBw(v));
  const leadChip = lead.a.current === null ? null : CHIP[lead.a.category];
  return (
    <section className="goal-group" aria-label={`${title} goal`}>
      <div className="goal-head">
        <div className="grow">
          <h2>{title}</h2>
          <div className="pg-meta">
            {series.current === null ? 'No logs yet' : lift ? `Best ${lb(series.current, 0)} lb est. 1RM` : `Now ${fmtBw(series.current)}`}
            {series.rate !== null && series.current !== null ? ` · ${rate >= 0 ? '+' : '−'}${fmtRate(Math.abs(rate))}/wk` : ''}
          </div>
        </div>
        {leadChip && <span className={'goal-chip ' + leadChip.tone}>{leadChip.label}</span>}
      </div>
      <div className="goal-big"><b>{targetText(lead.t)}</b><span>by {dateLabel(lead.t.date)}</span></div>
      {lift && lead.a.current !== null && (
        <>
          <div className="pg-bar lg" role="img" aria-label={`${Math.round(lead.a.pct * 100)}% of the way`}><i style={{ width: `${Math.round(lead.a.pct * 100)}%` }} /></div>
          <div className="goal-progress-meta">
            <span>{Math.round(lead.a.pct * 100)}% there</span>
            <span>{lead.a.category === 'reached' ? 'reached' : `needs +${fmtRate(lead.a.need)}/wk`}</span>
          </div>
        </>
      )}
      {!lift && lead.a.current !== null && (
        <div className="goal-progress-meta">
          <span>{lead.a.category === 'reached' ? 'reached' : `${fmtBw(Math.abs(lead.t.weight - lead.a.current))} to go`}</span>
          {lead.a.category !== 'reached' && <span>needs {lead.a.direction < 0 ? '−' : '+'}{fmtBw(lead.a.need)}/wk</span>}
        </div>
      )}
      <div className="pg-chart">
        {series.points.length > 0 || targets.length > 0 ? (
          <LineChart points={series.points.map(p => ({ ...p, value: conv(p.value), note: '' }))} targets={targets} projection={projection} label={`${title} goals over time`}
            labelTargets today={today} since={today - 90 * DAY} unit={lift ? 'lb est. 1RM' : getBwUnit()} height={120} />
        ) : <div className="empty small">Log {title} to see your trend.</div>}
      </div>
      <div className="goal-rows" role="list" aria-label={`${title} targets`}>
        {items.map(({ t, a }) => {
          const chip = a.current === null ? null : CHIP[a.category];
          return (
            <div key={targetKey(t)} className="goal-row" role="listitem">
              <div className="goal-stepbar">
                <button className="goal-step-btn sm" aria-label={`Lower ${title} target for ${dateLabel(t.date)}`} onClick={() => onNudge(t, lift ? -5 : -bwStep())}><Icon name="minus" size={16} stroke={2.6} /></button>
                <button className="goal-row-target" onClick={() => onAdjust(t)} aria-label={`Adjust ${title} target for ${dateLabel(t.date)}${chip ? ` (${chip.label})` : ''}`}>
                  <b>{targetText(t)}</b>
                  {items.length > 1 && <span><i className={'goal-dot ' + (chip?.tone ?? 'none')} />{a.current === null ? 'not started' : a.category === 'reached' ? 'reached' : lift ? `${Math.round(a.pct * 100)}% · +${lb(a.need)}/wk` : `${a.direction < 0 ? '−' : '+'}${fmtBw(a.need)}/wk`}</span>}
                </button>
                <button className="goal-step-btn sm" aria-label={`Raise ${title} target for ${dateLabel(t.date)}`} onClick={() => onNudge(t, lift ? 5 : bwStep())}><Icon name="plus" size={16} stroke={2.6} /></button>
                <span className="goal-stepbar-div" aria-hidden="true" />
                <button className="goal-row-date" onClick={() => onAdjust(t)} aria-label={`Target date, ${dateLabel(t.date)} (${weeksLabel(a.weeks)}). Change`}>
                  <b>{dateLabel(t.date)}</b><Icon name="chevronDown" size={14} stroke={2.4} />
                </button>
              </div>
              {a.current !== null && !onTrack(a.category) && a.suggestion && (
                <button className="goal-row-fix" onClick={() => onSwitch(t, a.suggestion!)}>Make it {targetText(a.suggestion)}{a.suggestion.date !== t.date ? ` by ${dateLabel(a.suggestion.date)}` : ''} — realistic at your pace</button>
              )}
              {a.category === 'reached' && (
                <button className="goal-row-fix good" onClick={() => onNext(t, a)}>{a.suggestion ? `Reached — next: ${targetText(a.suggestion)} by ${dateLabel(a.suggestion.date)}` : 'Reached — move to history'}</button>
              )}
            </div>
          );
        })}
      </div>
      <button className="pg-link goal-add-target" onClick={onAddTarget}><Icon name="plus" size={15} stroke={2.6} />Add a {title === 'Bodyweight' ? 'bodyweight' : title} target</button>
    </section>
  );
}
