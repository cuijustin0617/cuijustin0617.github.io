import { useMemo, useState } from 'react';
import { latestBodyweight } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { dayLabel, shortDate, timeOfDay } from '../lib/format.ts';
import { LineChart } from '../components/LineChart.tsx';
import { Icon } from '../components/Icon.tsx';
import { UnitSwitch } from '../components/UnitSwitch.tsx';
import { WeightLogSheet, type BwEntry } from '../components/WeightLogSheet.tsx';
import { bwToDisplay, fmtBw, useBwUnit } from '../lib/units.ts';

const DAY = 86_400_000;
const RANGES = [[30, '1M', 'last 30 days'], [90, '3M', 'last 3 months'], [365, '1Y', 'last year'], [0, 'All', 'all time']] as const;
/** Display-unit number with one decimal ("139.5"). */
const one = (lbs: number) => bwToDisplay(lbs).toFixed(1);
const signed = (lbs: number) => (lbs > 0.049 ? '+' : lbs < -0.049 ? '−' : '') + bwToDisplay(Math.abs(lbs)).toFixed(1);

export function WeightTab() {
  const { state, update } = useWout();
  const unit = useBwUnit();
  const entries = useMemo(() => [...(state.bodyweights ?? [])].sort((a, b) => b.recordedAt - a.recordedAt), [state.bodyweights]);
  const latest = latestBodyweight(state);
  const [range, setRange] = useState<number>(90);
  const [showAll, setShowAll] = useState(false);
  const [sheet, setSheet] = useState<{ entry?: BwEntry } | null>(null);

  const now = Date.now();
  const inRange = entries.filter(e => !range || e.recordedAt >= now - range * DAY);
  const points = inRange.map(e => ({ at: e.recordedAt, value: bwToDisplay(e.weight), note: '' })).reverse();
  const monthAgo = entries.find(e => e.recordedAt <= now - 30 * DAY);
  const change = latest !== null && monthAgo ? latest - monthAgo.weight : null;
  const rangeLabel = RANGES.find(([d]) => d === range)?.[2] ?? '';
  const lowest = inRange.length ? inRange.reduce((a, b) => (b.weight < a.weight ? b : a)) : null;
  const first = inRange.at(-1);

  const remove = (id: string) => update(s => {
    const bodyweights = (s.bodyweights ?? []).filter(e => e.id !== id);
    const next = { ...s, bodyweights };
    return { ...next, profile: { ...s.profile, bodyweight: latestBodyweight(next) } };
  }, 'Entry deleted');

  return (
    <>
      <section className="card wt-hero" aria-label="Bodyweight">
        <div className="wt-hero-top">
          <div className="wt-k">Bodyweight</div>
          <button className="btn sm tonal" onClick={() => setSheet({})}><Icon name="plus" size={16} stroke={2.6} />Log weight</button>
        </div>
        <div className="wt-hero-num">
          <div className="wt-big">{latest !== null ? one(latest) : '–'}<small> {unit}</small></div>
          {change !== null && <span className="wt-change">{signed(change)} {unit} · 30 days</span>}
        </div>
        {points.length ? <LineChart points={points} unit={unit} label="Bodyweight over time" /> : <div className="empty small">{entries.length ? 'No entries in this range.' : 'Log your weight to start a trend.'}</div>}
        <div className="wt-hero-foot">
          <div className="wt-range" role="radiogroup" aria-label="Range">
            {RANGES.map(([d, label]) => <button key={label} role="radio" aria-checked={range === d} onClick={() => setRange(d)}>{label}</button>)}
          </div>
          <UnitSwitch />
        </div>
      </section>

      {inRange.length > 1 && lowest && first && (
        <div className="wt-tiles">
          <div className="wt-tile a"><div className="k">Lowest</div><div className="v">{one(lowest.weight)}</div><div className="k">{shortDate(lowest.recordedAt)}</div></div>
          <div className="wt-tile b"><div className="k">Average</div><div className="v">{one(inRange.reduce((n, e) => n + e.weight, 0) / inRange.length)}</div><div className="k">{rangeLabel}</div></div>
          <div className="wt-tile c"><div className="k">Change</div><div className="v">{signed(inRange[0].weight - first.weight)}</div><div className="k">since {shortDate(first.recordedAt)}</div></div>
        </div>
      )}

      {entries.length > 0 && (
        <section className="wt-entries">
          <h2 className="section-label">Entries {entries.length > 6 && <button className="wt-more" onClick={() => setShowAll(v => !v)}>{showAll ? 'Show fewer' : `See all ${entries.length}`}</button>}</h2>
          <div className="group hist-group">
            {(showAll ? entries : entries.slice(0, 6)).map(e => {
              const i = entries.indexOf(e), prev = entries[i + 1];
              const delta = prev ? e.weight - prev.weight : null;
              return (
                <button key={e.id} className="list-row wt-entry" onClick={() => setSheet({ entry: e })} aria-label={`${fmtBw(e.weight)}, ${dayLabel(e.recordedAt)} ${timeOfDay(e.recordedAt)}. Edit or delete`}>
                  <span className="grow">
                    <span className="t">{fmtBw(e.weight)}</span>
                    <span className="s">{dayLabel(e.recordedAt)} · {timeOfDay(e.recordedAt)}</span>
                  </span>
                  {delta !== null && <span className={'wt-delta' + (delta > 0.049 ? ' up' : '')}>{signed(delta)}</span>}
                  <Icon name="chevronRight" size={18} />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {sheet && <WeightLogSheet entry={sheet.entry} onClose={() => setSheet(null)} onDelete={sheet.entry ? () => { const id = sheet.entry!.id; setSheet(null); remove(id); } : undefined} />}
    </>
  );
}
