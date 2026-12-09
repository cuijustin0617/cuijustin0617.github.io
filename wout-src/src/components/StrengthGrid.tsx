import { useState } from 'react';
import { levels } from '../../shared/workout.ts';
import { isAddedWeight } from '../../shared/strength.ts';
import { equipmentKind } from '../../shared/equipment.ts';
import { lb, signedLb, shortDate } from '../lib/format.ts';
import { LiftDetails, type Ranked } from './LiftRow.tsx';
import { Sheet } from './Sheet.tsx';

const DAY = 86_400_000;
const startOfDay = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const daysAgoLabel = (at: number, now = Date.now()) => {
  const d = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  return d <= 0 ? 'today' : d === 1 ? '1d' : d < 60 ? `${d}d` : `${Math.round(d / 30)}mo`;
};
/** 0–4 color band from the strength level (tier lifts use their own tier index). */
export function levelBand(r: Ranked) {
  const labels = r.rankingKind === 'tier' ? r.exercise.benchmarkTier!.labels : levels;
  return Math.max(0, labels.indexOf(r.percentile.level));
}
const pct = (r: Ranked) => (r.percentile.label === '<5%' ? '<5' : r.percentile.label === '>95%' ? '>95' : String(Math.round(r.percentile.value)));

/** Grid of every ranked lift: est. 1RM, the set that achieved it, colored by strength level, record age in the corner. */
export function StrengthGrid({ ranked, sexLabel }: { ranked: Ranked[]; sexLabel: string }) {
  const [detail, setDetail] = useState<Ranked | null>(null);
  const now = Date.now();
  return (
    <>
      <div className="sg-legend" aria-label="Color by strength level">
        {levels.map((l, i) => <span key={l}><i className={'lvl-' + i} />{l === 'Intermediate' ? 'Intermed.' : l}</span>)}
      </div>
      <div className="sg-grid">
        {ranked.map(r => {
          const added = isAddedWeight(r.exercise);
          const perHand = equipmentKind(r.exercise) === 'dumbbell';
          const ago = daysAgoLabel(r.at, now);
          return (
            <button key={r.exercise.id} className={'sg-tile lvl-' + levelBand(r)} onClick={() => setDetail(r)}
              aria-label={`${r.exercise.name}: est. 1RM ${added ? signedLb(r.estimatedMax) : lb(r.estimatedMax, 0)} lb from ${lb(r.set.weight)} by ${r.set.reps} on ${shortDate(r.at)}, ${r.percentile.level}${r.rankingKind === 'tier' ? '' : `, ${pct(r)} percentile`}. Record set ${ago === 'today' ? 'today' : ago + ' ago'}.`}>
              <span className="sg-ago" title={`Record set ${shortDate(r.at)}`}>{ago}</span>
              <span className="sg-name">{r.exercise.name}</span>
              <span className="sg-max">{added ? signedLb(r.estimatedMax) : lb(r.estimatedMax, 0)}<small> lb{perHand ? '/hand' : ''}</small></span>
              <span className="sg-set">{lb(r.set.weight)}{added ? ' added' : ''} × {r.set.reps}</span>
              <span className="sg-level">{r.rankingKind === 'tier' ? `${r.percentile.level} · prov.` : `${pct(r)}% · ${r.percentile.level}${r.rankingKind === 'proxy' ? ' · est.' : ''}`}</span>
            </button>
          );
        })}
      </div>
      {detail && (
        <Sheet title={detail.exercise.name} onClose={() => setDetail(null)}>
          <div className="small muted">Best est. 1RM from {lb(detail.set.weight)} × {detail.set.reps} on {shortDate(detail.at)} · {detail.percentile.level}</div>
          <LiftDetails r={detail} sexLabel={sexLabel} />
        </Sheet>
      )}
    </>
  );
}

const VIEW_KEY = 'wout-strength-view';
export function useStrengthView() {
  const [view, setView] = useState<'list' | 'grid'>(() => { try { return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; } });
  const set = (v: 'list' | 'grid') => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } };
  return [view, set] as const;
}

export function ViewToggle({ view, onChange }: { view: 'list' | 'grid'; onChange: (v: 'list' | 'grid') => void }) {
  return (
    <div className="seg sm view-toggle" role="radiogroup" aria-label="Strength view">
      <button role="radio" aria-checked={view === 'list'} aria-pressed={view === 'list'} onClick={() => onChange('list')}>List</button>
      <button role="radio" aria-checked={view === 'grid'} aria-pressed={view === 'grid'} onClick={() => onChange('grid')}>Grid</button>
    </div>
  );
}
