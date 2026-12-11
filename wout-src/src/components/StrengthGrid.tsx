import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BIG_GROUPS, bigGroupOf, type BigGroupId } from '../../shared/big-groups.ts';
import { levels } from '../../shared/workout.ts';
import { isAddedWeight, isAssisted } from '../../shared/strength.ts';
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

const GROUP_LABEL: Record<BigGroupId, string> = { chest: 'Chest', 'vertical-back': 'Vertical back', 'horizontal-back': 'Horizontal back', hamstrings: 'Hamstrings', quads: 'Quads' };
/** Ranked lifts grouped by big muscle group (in the five-group order), then everything else. */
export function groupRanked(ranked: Ranked[]) {
  const groups: { id: BigGroupId | 'other'; label: string; lifts: Ranked[] }[] = [
    ...BIG_GROUPS.map(g => ({ id: g.id, label: GROUP_LABEL[g.id], lifts: [] as Ranked[] })),
    { id: 'other', label: 'Other', lifts: [] },
  ];
  for (const r of ranked) (groups.find(g => g.id === (bigGroupOf(r.exercise) ?? 'other')) ?? groups[groups.length - 1]).lifts.push(r);
  return groups.filter(g => g.lifts.length > 0);
}

const DENSITIES = ['roomy', 'compact', 'mini', 'micro'] as const;

/**
 * Grid of every ranked lift, boxed by big muscle group: est. 1RM, the set that achieved it, colored by
 * strength level, record age in the corner. Tiles shrink until the whole grid fits above the nav bar.
 */
export function StrengthGrid({ ranked, sexLabel }: { ranked: Ranked[]; sexLabel: string }) {
  const [detail, setDetail] = useState<Ranked | null>(null);
  const [density, setDensity] = useState(0);
  const [viewport, setViewport] = useState(() => (typeof window === 'undefined' ? 0 : window.innerHeight));
  const box = useRef<HTMLDivElement>(null);
  const now = Date.now();
  const groups = useMemo(() => groupRanked(ranked), [ranked]);

  useLayoutEffect(() => {
    // Re-fit from the roomiest size when the window changes or web fonts finish loading.
    const refit = () => { setDensity(0); setViewport(v => (v === window.innerHeight ? v + 0.001 : window.innerHeight)); };
    window.addEventListener('resize', refit);
    let live = true;
    document.fonts?.ready.then(() => { if (live) refit(); });
    return () => { live = false; window.removeEventListener('resize', refit); };
  }, []);
  useLayoutEffect(() => { setDensity(0); }, [ranked.length]);
  // Step down the density until the grid's bottom clears the floating nav (or we hit the smallest).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || density >= DENSITIES.length - 1) return;
    const dock = document.querySelector('.dock') as HTMLElement | null;
    const limit = (dock ? dock.getBoundingClientRect().top : window.innerHeight) - 2 + window.scrollY;
    const bottom = el.getBoundingClientRect().bottom + window.scrollY;
    if (bottom > limit) setDensity(d => d + 1);
  }, [density, viewport, ranked.length]);

  return (
    <>
      <div className="sg-legend" aria-label="Color by strength level">
        {levels.map((l, i) => <span key={l}><i className={'lvl-' + i} />{l === 'Intermediate' ? 'Intermed.' : l}</span>)}
      </div>
      <div ref={box} className={'sg-groups ' + DENSITIES[density]}>
        {groups.map(g => {
          const cols = Math.min(3, g.lifts.length);
          return (
            <section key={g.id} className="sg-group" aria-label={g.label} style={{ gridColumn: `span ${cols}`, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              <h3 className="sg-group-label">{g.label}</h3>
              {g.lifts.map(r => {
                const added = isAddedWeight(r.exercise);
                const perHand = equipmentKind(r.exercise) === 'dumbbell';
                const ago = daysAgoLabel(r.at, now);
                return (
                  <button key={r.exercise.id} className={'sg-tile lvl-' + levelBand(r)} onClick={() => setDetail(r)}
                    aria-label={`${r.exercise.name}: est. 1RM ${added ? signedLb(r.estimatedMax) : lb(r.estimatedMax, 0)} lb from ${lb(r.set.weight)}${isAssisted(r.exercise) ? ' lb assistance' : ''} by ${r.set.reps} on ${shortDate(r.at)}, ${r.percentile.level}${r.rankingKind === 'tier' ? '' : `, ${pct(r)} percentile`}. Record set ${ago === 'today' ? 'today' : ago + ' ago'}.`}>
                    <span className="sg-ago" title={`Record set ${shortDate(r.at)}`}>{ago}</span>
                    <span className="sg-name">{r.exercise.name}</span>
                    <span className="sg-max">{added ? signedLb(r.estimatedMax) : lb(r.estimatedMax, 0)}<small>{perHand ? ' /hand' : ' lb'}</small></span>
                    <span className="sg-set">{isAssisted(r.exercise) ? '−' : ''}{lb(r.set.weight)}{added && !isAssisted(r.exercise) ? '+' : ''}×{r.set.reps} · {r.rankingKind === 'tier' ? r.percentile.level.slice(0, 5) + '.' : pct(r) + '%'}{r.rankingKind === 'proxy' ? '*' : ''}</span>
                  </button>
                );
              })}
            </section>
          );
        })}
      </div>
      {ranked.some(r => r.rankingKind === 'proxy') && <div className="tiny muted" style={{ padding: '0 4px' }}>* estimated from a proxy lift</div>}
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
