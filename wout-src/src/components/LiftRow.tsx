import type { ReactNode } from 'react';
import type { strengthLeaderboard } from '../../shared/strength.ts';
import { levels } from '../../shared/workout.ts';
import { isAddedWeight, isAssisted } from '../../shared/strength.ts';
import { equipmentKind } from '../../shared/equipment.ts';
import { fmtBw } from '../lib/units.ts';
import { lb, setText, shortDate } from '../lib/format.ts';
import { Sheet } from './Sheet.tsx';

export type Ranked = ReturnType<typeof strengthLeaderboard>['ranked'][number];

/* ---------- Text helpers shared by the list, grid, tiles and the exercise detail ---------- */

/** Rounded percentile as text ("<5", "54", ">95"). */
export const pctText = (r: Ranked) => (r.percentile.label === '<5%' ? '<5' : r.percentile.label === '>95%' ? '>95' : String(Math.round(r.percentile.value)));
/** Percentile and proxy lifts have a percentile; tier-only lifts only have a provisional tier. */
export const hasPct = (r: Ranked) => r.rankingKind !== 'tier';
const TIER_SHORT: Record<string, string> = { Beginner: 'Beg.', Novice: 'Novice', Intermediate: 'Inter.', Advanced: 'Adv.', Elite: 'Elite', 'World Class': 'World cl.', 'Below beginner': 'Below' };
export const tierShort = (level: string) => TIER_SHORT[level] ?? (level.length > 7 ? level.slice(0, 6) + '.' : level);
export const levelLabels = (r: Ranked) => (r.rankingKind === 'tier' ? r.exercise.benchmarkTier!.labels : levels);

/** Est. 1RM split into the number and its unit: "163" + "lb", "+45" + "lb added", "48" + "lb per hand". */
export function maxParts(r: Ranked): { num: string; unit: string } {
  if (isAddedWeight(r.exercise)) return r.estimatedMax >= 0 ? { num: '+' + lb(r.estimatedMax, 0), unit: 'lb added' } : { num: lb(-r.estimatedMax, 0), unit: 'lb assist' };
  return { num: lb(r.estimatedMax, 0), unit: equipmentKind(r.exercise) === 'dumbbell' ? 'lb per hand' : 'lb' };
}
export const maxText = (r: Ranked) => { const m = maxParts(r); return `${m.num} ${m.unit}`; };
/** The set that achieved the best estimate: "140 × 6", "+25 × 8", "BW × 8", "30 assist × 8". */
export function setLabel(r: Ranked) {
  const { exercise, set } = r;
  if (isAssisted(exercise)) return setText(set.weight, set.reps, 'assisted');
  if (isAddedWeight(exercise)) return set.weight ? setText(set.weight, set.reps, 'added') : `BW × ${set.reps}`;
  return setText(set.weight, set.reps);
}

/* ---------- Level track: five segments, threshold under each label, knob at your position ---------- */

/** A threshold under a level label: "+45" for added load, "−30" for assistance, else plain lb. */
const thresholdText = (v: number, added: boolean) => { const n = Math.round(v); return `${added && n > 0 ? '+' : n < 0 ? '−' : ''}${lb(Math.abs(n), 0)}`; };

/** Where `value` sits on an evenly split track whose i-th segment starts at standards[i] (0–1). */
export function trackPosition(standards: number[], value: number) {
  const n = standards.length;
  const i = standards.findLastIndex(s => value >= s);
  if (i < 0 || n < 2) return 0;
  const span = i < n - 1 ? standards[i + 1] - standards[i] : standards[n - 1] - standards[n - 2];
  const frac = span > 0 ? Math.min(1, (value - standards[i]) / span) : 0;
  return Math.min(1, (i + frac) / n);
}

export function LevelTrack({ standards, value, labels = levels, showLabels = false, est = false, added = false, label }: {
  standards: number[]; value: number | null; labels?: string[]; showLabels?: boolean; est?: boolean; added?: boolean; label?: string;
}) {
  const at = value === null ? -1 : standards.findLastIndex(s => value >= s);
  const pos = value === null ? null : trackPosition(standards, value);
  return (
    <span className={'lt' + (est ? ' est' : '') + (showLabels ? ' labeled' : '')} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className="lt-bar">
        {standards.map((_, i) => <span key={i} className={i < at ? 'on' : i === at ? 'cur' : ''} />)}
        {pos !== null && <i className="lt-knob" style={{ left: `clamp(6px, ${(pos * 100).toFixed(1)}%, calc(100% - 6px))` }} />}
      </span>
      {showLabels && (
        <span className="lt-labels">
          {standards.map((v, i) => (
            <span key={i} className={i === at ? 'on' : ''}>
              {tierShort(labels[i] ?? '')}
              <span>{thresholdText(v, added)}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

/** The level track for one ranked lift. */
export function RankedTrack({ r, showLabels = false }: { r: Ranked; showLabels?: boolean }) {
  const tier = r.rankingKind === 'tier';
  return (
    <LevelTrack standards={r.standards} value={r.estimatedMax} labels={levelLabels(r)} showLabels={showLabels}
      est={r.rankingKind !== 'percentile'} added={isAddedWeight(r.exercise)}
      label={showLabels ? `${r.exercise.name}: ${tier ? `${r.percentile.level} tier (provisional)` : `${pctText(r)} percentile, ${r.percentile.level}`}${r.rankingKind === 'proxy' ? ' (estimate)' : ''}` : undefined} />
  );
}

/** Progress ring with the percentile (or a short tier name) in the middle. */
export function StrengthRing({ value, text, size = 76, label }: { value: number; text: string; size?: number; label: string }) {
  const stroke = 8, r = (size - stroke) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(100, value)) / 100;
  return (
    <svg className="pg-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
      <circle className="pg-ring-track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
      {f > 0 && (
        <circle className="pg-ring-arc" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(c * f).toFixed(1)} ${c.toFixed(1)}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      )}
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" style={{ fontSize: text.length > 4 ? 13 : size > 72 ? 19 : 18 }}>{text}</text>
    </svg>
  );
}
export const ringText = (r: Ranked) => (hasPct(r) ? `${pctText(r)}%` : tierShort(r.percentile.level));
export const ringLabel = (r: Ranked) => (hasPct(r) ? `${pctText(r)} percentile` : `${r.percentile.level} tier`);

/* ---------- Rows ---------- */

/** One row of the "All lifts" list: name, est. 1RM · set, mini level track, percentile. */
export function LiftRow({ r, onOpen }: { r: Ranked; onOpen: () => void }) {
  const estimate = r.rankingKind === 'proxy';
  const tier = r.rankingKind === 'tier';
  const perHand = equipmentKind(r.exercise) === 'dumbbell';
  const m = maxParts(r);
  return (
    <button className="lift pg-lift-row" onClick={onOpen}>
      <span className="grow">
        <span className="pg-row-t ellipsis">{r.exercise.name}</span>
        <span className="pg-row-s ellipsis">
          {m.num} {perHand ? 'lb' : m.unit} · {setLabel(r)}{perHand ? ' per hand' : ''}
          {estimate && <span className="pg-est"> · estimate</span>}
          {tier && ` · ${r.percentile.level}`}
        </span>
      </span>
      <span className="pg-row-track"><RankedTrack r={r} /></span>
      <span className="pg-row-pct" title={r.percentile.level}>{hasPct(r) ? `${pctText(r)}%` : tierShort(r.percentile.level)}</span>
    </button>
  );
}

const short = (label: string) => (label === 'Intermediate' ? 'Intermed.' : label === 'World Class' ? 'World cl.' : label);

/** Level track with thresholds, then source / estimate notes for one ranked lift. */
export function LiftDetails({ r, sexLabel }: { r: Ranked; sexLabel: string }) {
  const { exercise, rankingKind } = r;
  const tier = rankingKind === 'tier';
  const estimate = rankingKind === 'proxy';
  const added = isAddedWeight(exercise);
  const perHand = equipmentKind(exercise) === 'dumbbell';
  return (
    <>
      <RankedTrack r={r} showLabels />
      <div className="lift-notes">
        <div>
          {tier ? 'Tier' : '1RM'} thresholds in lb{perHand ? ' per hand' : ''}{added ? ' of added load' : ''} for {sexLabel.toLowerCase()} at {fmtBw(r.referenceBodyweight, 0)} bodyweight
          {' '}({levelLabels(r).map(short).join(' · ')}).
          {r.clamped && ' Your bodyweight is outside the published table, so the nearest row is used.'}
          {added && r.trainingBodyweight !== null && (isAssisted(exercise) ? ` Estimated from ${fmtBw(r.trainingBodyweight, 0)} bodyweight − ${lb(r.set.weight)} lb assistance × ${r.set.reps} on ${shortDate(r.at)}. Negative thresholds mean that much assistance.` : ` Estimated from ${lb(r.set.weight)} lb added + ${fmtBw(r.trainingBodyweight, 0)} bodyweight on ${shortDate(r.at)}.`)}
          {!added && ` Best set logged ${shortDate(r.at)}.`}
        </div>
        {exercise.benchmarkProxy?.note && <div>{exercise.benchmarkProxy.note}</div>}
        {exercise.benchmarkTier?.note && <div>{exercise.benchmarkTier.note} Source: {exercise.benchmarkTier.sourceName}.</div>}
        {exercise.loadNote && <div>{exercise.loadNote}</div>}
        {!tier && !estimate && <div>Community data{exercise.benchmarkEvidence ? ` (${exercise.benchmarkEvidence.communityLifts.toLocaleString()} lifts)` : ''} from {exercise.source ? <a href={exercise.source} target="_blank" rel="noreferrer">Strength Level</a> : 'Strength Level'}. No age adjustment; machines vary by setup.</div>}
      </div>
    </>
  );
}

/** Detail sheet for one ranked lift (list rows, tiles and grid tiles). */
export function LiftSheet({ r, sexLabel, onClose, children }: { r: Ranked; sexLabel: string; onClose: () => void; children?: ReactNode }) {
  const m = maxParts(r);
  return (
    <Sheet title={r.exercise.name} onClose={onClose}>
      <section className="pg-hero pg-hero-sheet">
        <div className="pg-hero-head">
          <div className="grow">
            <div className="pg-kicker">Est. 1RM{r.rankingKind === 'proxy' && <span className="pg-est"> · estimate</span>}</div>
            <div className="pg-big">{m.num}<span> {m.unit}</span></div>
            <div className="pg-hero-sub">Best est. 1RM from {setLabel(r)} on {shortDate(r.at)} · {hasPct(r) ? `${pctText(r)}% · ` : ''}{r.percentile.level}{r.rankingKind === 'tier' ? ' (provisional)' : ''}</div>
          </div>
          <StrengthRing value={r.percentile.value} text={ringText(r)} label={ringLabel(r)} size={70} />
        </div>
      </section>
      <LiftDetails r={r} sexLabel={sexLabel} />
      {children}
    </Sheet>
  );
}
