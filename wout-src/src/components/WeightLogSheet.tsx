import { useState } from 'react';
import { latestBodyweight, logBodyweight } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { dateTimeInput, dayLabel, lb, timeOfDay } from '../lib/format.ts';
import { bwFromDisplay, bwToDisplay, useBwUnit } from '../lib/units.ts';
import { Sheet } from './Sheet.tsx';
import { Icon } from './Icon.tsx';
import { UnitSwitch } from './UnitSwitch.tsx';

export type BwEntry = { id: string; weight: number; recordedAt: number };
const STEPS = [-1, -0.5, 0.5, 1];
const fmtStep = (d: number) => (d > 0 ? '+' : '−') + Math.abs(d);

/** Log (or edit) one bodyweight measurement: value with ±0.5 steps, unit, and when it was measured. */
export function WeightLogSheet({ entry, onClose, onDelete }: { entry?: BwEntry; onClose: () => void; onDelete?: () => void }) {
  const { state, update } = useWout();
  const unit = useBwUnit();
  const last = [...(state.bodyweights ?? [])].sort((a, b) => b.recordedAt - a.recordedAt)[0];
  const [lbs, setLbs] = useState(() => entry?.weight ?? latestBodyweight(state) ?? 150);
  const [at, setAt] = useState(() => entry?.recordedAt ?? Date.now());
  const [draft, setDraft] = useState<string | null>(null);

  const shown = Math.round(bwToDisplay(lbs) * 10) / 10;
  const setShown = (n: number) => setLbs(bwFromDisplay(Math.max(0, Math.round(n * 10) / 10)));
  const commitDraft = () => {
    if (draft === null) return;
    const n = Number(draft.replace(',', '.'));
    if (draft.trim() && Number.isFinite(n) && n > 0 && n <= (unit === 'kg' ? 680 : 1500)) setShown(n);
    setDraft(null);
  };
  const save = () => { if (update(s => (entry ? logBodyweight(s, lbs, at, entry.id as ReturnType<typeof crypto.randomUUID>) : logBodyweight(s, lbs, at)))) onClose(); };
  const lastText = !entry && last ? ` · last ${lb(bwToDisplay(last.weight))} ${/^(Today|Yesterday)$/.test(dayLabel(last.recordedAt)) ? dayLabel(last.recordedAt).toLowerCase() : 'on ' + dayLabel(last.recordedAt)}` : '';

  return (
    <Sheet title={entry ? 'Edit entry' : 'Log weight'} onClose={onClose}>
      <div className="wt-sheet">
        <UnitSwitch />
        <div className="wt-dial">
          <button className="wt-step" aria-label="Minus 0.5" onClick={() => setShown(shown - 0.5)}><Icon name="minus" size={22} stroke={2.6} /></button>
          <div className="wt-value">
            <input className="wt-input" aria-label={`Bodyweight in ${unit === 'kg' ? 'kilograms' : 'pounds'}`} inputMode="decimal" type="text"
              value={draft ?? shown.toFixed(1)}
              onFocus={e => { setDraft(shown.toFixed(1)); const el = e.target; requestAnimationFrame(() => el.select()); }}
              onChange={e => setDraft(e.target.value.replace(/[^\d.,]/g, ''))}
              onBlur={commitDraft} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
            <div className="wt-value-sub">{unit}{lastText}</div>
          </div>
          <button className="wt-step" aria-label="Plus 0.5" onClick={() => setShown(shown + 0.5)}><Icon name="plus" size={22} stroke={2.6} /></button>
        </div>
        <div className="wt-chips">
          {STEPS.map(d => <button key={d} className="wt-chip" aria-label={`${d > 0 ? 'Add' : 'Subtract'} ${Math.abs(d)} ${unit}`} onClick={() => setShown(shown + d)}>{fmtStep(d)}</button>)}
        </div>
        <label className="wt-when">
          <Icon name="calendar" size={18} />
          <span className="grow">{dayLabel(at)}, {timeOfDay(at)}</span>
          <Icon name="chevronRight" size={18} />
          <input type="datetime-local" aria-label="Measured at" value={dateTimeInput(at)} max={dateTimeInput(Date.now())}
            onClick={e => { try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* not supported */ } }}
            onChange={e => { const t = new Date(e.target.value).getTime(); if (e.target.value && Number.isFinite(t)) setAt(t); }} />
        </label>
        <div className="wt-sheet-actions">
          {onDelete && <button className="btn lg hdet-delete" onClick={onDelete}><Icon name="trash" size={17} />Delete</button>}
          <button className="btn lg primary" onClick={save} disabled={!(lbs > 0)}>Save</button>
        </div>
      </div>
    </Sheet>
  );
}
