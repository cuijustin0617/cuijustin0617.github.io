import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BIG_GROUPS, bigGroupOf, type BigGroupId } from '../../shared/big-groups.ts';
import { levels } from '../../shared/workout.ts';
import { isAddedWeight, isAssisted } from '../../shared/strength.ts';
import { equipmentKind } from '../../shared/equipment.ts';
import { shortExerciseName } from '../../shared/session-title.ts';
import { lb, signedLb, shortDate } from '../lib/format.ts';
import { LiftSheet, pctText, type Ranked } from './LiftRow.tsx';
import { Icon } from './Icon.tsx';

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

type GroupId = BigGroupId | 'arms' | 'other';
const ARMS = new Set(['Shoulders', 'Biceps', 'Triceps', 'Forearms']);
/** Ranked lifts grouped by big muscle group (in the five-group order), then shoulders & arms, then everything else. */
export function groupRanked(ranked: Ranked[]) {
  const groups: { id: GroupId; label: string; lifts: Ranked[] }[] = [
    ...BIG_GROUPS.map(g => ({ id: g.id as GroupId, label: g.name, lifts: [] as Ranked[] })),
    { id: 'arms', label: 'Shoulders & arms', lifts: [] },
    { id: 'other', label: 'Other', lifts: [] },
  ];
  for (const r of ranked) {
    const id: GroupId = bigGroupOf(r.exercise) ?? (ARMS.has(r.exercise.bodypart) ? 'arms' : 'other');
    groups.find(g => g.id === id)!.lifts.push(r);
  }
  return groups.filter(g => g.lifts.length > 0);
}

const DENSITIES = ['roomy', 'compact', 'mini', 'micro'] as const;

/**
 * Grid of every ranked lift, boxed by big muscle group: short name, est. 1RM, the set that achieved it,
 * colored by strength level, days since the record in the corner. Tiles shrink until the whole grid
 * fits above the nav bar.
 */
export function StrengthGrid({ ranked, sexLabel }: { ranked: Ranked[]; sexLabel: string }) {
  const [detail, setDetail] = useState<Ranked | null>(null);
  const [density, setDensity] = useState(0);
  const [viewport, setViewport] = useState(() => (typeof window === 'undefined' ? { h: 0, w: 390 } : { h: window.innerHeight, w: window.innerWidth }));
  const box = useRef<HTMLDivElement>(null);
  const now = Date.now();
  const groups = useMemo(() => groupRanked(ranked), [ranked]);
  // Four tile columns on a phone; three on very narrow screens so numbers still fit.
  const cols = viewport.w < 360 ? 3 : 4;

  useLayoutEffect(() => {
    // Re-fit from the roomiest size when the window changes or web fonts finish loading.
    const refit = () => { setDensity(0); setViewport(v => ({ w: window.innerWidth, h: v.h === window.innerHeight ? v.h + 0.001 : window.innerHeight })); };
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
      <div className="pg-legend" aria-label="Color by strength level">
        {levels.map((l, i) => <span key={l}><i className={'lvl-' + i} />{cols < 4 && l === 'Intermediate' ? 'Intermed.' : l}</span>)}
      </div>
      <div ref={box} className={'pg-grid ' + DENSITIES[density]} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {groups.map(g => {
          const span = Math.min(cols, g.lifts.length);
          return (
            <section key={g.id} className="sg-group" aria-label={g.label} style={{ gridColumn: `span ${span}` }}>
              <h3 className="sg-group-label">{g.label}</h3>
              <div className="sg-tiles" style={{ gridTemplateColumns: `repeat(${span}, minmax(0, 1fr))` }}>
                {g.lifts.map(r => {
                  const added = isAddedWeight(r.exercise);
                  const assisted = isAssisted(r.exercise);
                  const perHand = equipmentKind(r.exercise) === 'dumbbell';
                  const ago = daysAgoLabel(r.at, now);
                  const bw = added && Math.abs(r.estimatedMax) < 0.5;
                  return (
                    <button key={r.exercise.id} className={'sg-tile lvl-' + levelBand(r)} onClick={() => setDetail(r)} data-lift={r.exercise.name}
                      aria-label={`${r.exercise.name}: est. 1RM ${added ? signedLb(r.estimatedMax) : lb(r.estimatedMax, 0)} lb from ${lb(r.set.weight)}${assisted ? ' lb assistance' : ''} by ${r.set.reps} on ${shortDate(r.at)}, ${r.percentile.level}${r.rankingKind === 'tier' ? '' : `, ${pctText(r)} percentile`}${r.rankingKind === 'proxy' ? ' (estimate)' : ''}. Record set ${ago === 'today' ? 'today' : ago + ' ago'}.`}>
                      <span className="sg-name">{shortExerciseName(r.exercise)}</span>
                      <span className="sg-max">{bw ? 'BW' : added ? signedLb(r.estimatedMax) : lb(r.estimatedMax, 0)}<small>{bw ? '' : perHand ? ' lb/hand' : ' lb'}</small></span>
                      <span className="sg-foot">
                        <span className="sg-set">{assisted ? '−' : added && r.set.weight ? '+' : ''}{added && !r.set.weight ? '' : lb(r.set.weight)}×{r.set.reps}{r.rankingKind === 'proxy' ? '*' : ''}</span>
                        <span className="sg-ago" title={`Record set ${shortDate(r.at)}`}>{ago}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <div className="pg-grid-note">Tile = best est. 1RM · set that hit it · days since that record{ranked.some(r => r.rankingKind === 'proxy') ? ' · * estimate' : ''}</div>
      {detail && <LiftSheet r={detail} sexLabel={sexLabel} onClose={() => setDetail(null)} />}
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
    <div className="pg-seg pill view-toggle" role="radiogroup" aria-label="Strength view">
      <button role="radio" aria-checked={view === 'list'} onClick={() => onChange('list')}><Icon name="list" size={15} stroke={2.4} />List</button>
      <button role="radio" aria-checked={view === 'grid'} onClick={() => onChange('grid')}><Icon name="grid" size={15} stroke={2.4} />Grid</button>
    </div>
  );
}
