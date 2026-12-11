import { useState } from 'react';
import { BIG_GROUP_CHOICES, BODYPARTS, CATEGORIES, newCustomId, toExercise, type CustomExercise } from '../../shared/custom-exercises.ts';
import { muscleNames, muscles, type Muscle } from '../../shared/training-progress.ts';
import { bigGroupOf, BIG_GROUPS } from '../../shared/big-groups.ts';
import { exerciseById } from '../../shared/catalog.ts';
import { useWout } from '../lib/store.tsx';
import { Sheet } from './Sheet.tsx';
import { Icon } from './Icon.tsx';

const GROUP_LABEL: Record<string, string> = { auto: 'Auto', none: 'None', ...Object.fromEntries(BIG_GROUPS.map(g => [g.id, g.name])) };
// Sensible default muscles for a body part.
const DEFAULT_PRIMARY: Record<string, Muscle[]> = { Chest: ['chest'], Back: ['upper-back'], Shoulders: ['deltoids'], Legs: ['quadriceps'], Biceps: ['biceps'], Triceps: ['triceps'], Forearms: ['forearm'], Core: ['abs'], 'Whole Body': ['quadriceps', 'gluteal'] };

/** Create or edit a custom exercise. Saved into the synced state; returns the id via onSaved. */
export function CustomExerciseSheet({ initialName = '', existing, onSaved, onClose }: {
  initialName?: string; existing?: CustomExercise; onSaved?: (id: string) => void; onClose: () => void;
}) {
  const { state, update, toast } = useWout();
  const [c, setC] = useState<CustomExercise>(existing ?? { id: newCustomId(), name: initialName, category: 'Machine', bodypart: 'Chest', primary: ['chest'], secondary: [], bigGroup: 'auto' });
  const used = existing ? [...state.history, ...(state.active ? [state.active] : [])].filter(s => s.exercises.some(e => e.exerciseId === existing.id)).length : 0;
  const autoGroup = bigGroupOf({ name: c.name || ' ' });
  const duplicate = [...exerciseById.values()].find(e => e.id !== c.id && e.name.trim().toLowerCase() === c.name.trim().toLowerCase());
  const toggle = (list: 'primary' | 'secondary', m: Muscle) => setC(x => {
    const cur = x[list];
    const next = cur.includes(m) ? cur.filter(y => y !== m) : [...cur, m];
    const max = list === 'primary' ? 3 : 4;
    if (next.length > max) return x;
    return { ...x, [list]: next, ...(list === 'primary' ? { secondary: x.secondary.filter(y => !next.includes(y)) } : { primary: x.primary.filter(y => !next.includes(y)) }) };
  });
  const save = () => {
    if (!c.name.trim()) return toast('Give the exercise a name.');
    if (duplicate) return toast(`"${duplicate.name}" already exists — pick it instead.`);
    if (!c.primary.length) return toast('Pick at least one primary muscle.');
    const clean = { ...c, name: c.name.trim().slice(0, 80) };
    if (update(s => ({ ...s, customExercises: [...(s.customExercises ?? []).filter(x => x.id !== clean.id), clean] }), existing ? undefined : undefined)) {
      toast(existing ? 'Exercise updated' : `${clean.name} saved to your exercises`);
      onSaved?.(clean.id); onClose();
    }
  };
  const remove = () => {
    if (!existing || used) return;
    update(s => { const list = (s.customExercises ?? []).filter(x => x.id !== existing.id); const { customExercises: _drop, ...rest } = s; return list.length ? { ...s, customExercises: list } : rest; }, 'Exercise deleted');
    onClose();
  };
  const preview = toExercise({ ...c, name: c.name || 'New exercise' });
  const chip = (on: boolean, label: string, onClick: () => void, check = false) => (
    <button key={label} className="wk-chip" aria-pressed={on} onClick={onClick}>{check && on && <Icon name="check" size={14} stroke={2.6} />}{label}</button>
  );
  return (
    <Sheet title={existing ? 'Edit exercise' : 'New exercise'} onClose={onClose}>
      <div className="field cx-field"><label htmlFor="cx-name">Name</label>
        <input id="cx-name" className="input on-surface" value={c.name} maxLength={80} autoFocus={!existing} placeholder="e.g. Cable Crossover (low)" onChange={e => setC({ ...c, name: e.target.value })} />
        {duplicate && <span className="error-text">“{duplicate.name}” already exists.</span>}
      </div>
      <div className="cx-group" role="group" aria-labelledby="cx-equip"><div className="xp-label" id="cx-equip">Equipment</div>
        <div className="chip-wrap">{CATEGORIES.map(k => chip(c.category === k, k, () => setC({ ...c, category: k })))}</div>
      </div>
      <div className="cx-group" role="group" aria-labelledby="cx-part"><div className="xp-label" id="cx-part">Body part</div>
        <div className="chip-wrap">{BODYPARTS.map(b => chip(c.bodypart === b, b, () => setC({ ...c, bodypart: b, primary: existing ? c.primary : DEFAULT_PRIMARY[b], secondary: existing ? c.secondary : [] })))}</div>
      </div>
      <div className="cx-group" role="group" aria-labelledby="cx-group"><div className="xp-label" id="cx-group">Counts toward <span>balance</span></div>
        <div className="chip-wrap">{BIG_GROUP_CHOICES.map(g => chip(c.bigGroup === g, g === 'auto' ? `Auto (${autoGroup ? GROUP_LABEL[autoGroup] : 'none'})` : GROUP_LABEL[g], () => setC({ ...c, bigGroup: g })))}</div>
      </div>
      <div className="cx-group" role="group" aria-labelledby="cx-primary"><div className="xp-label" id="cx-primary">Muscles worked <span>1 set each · up to 3</span></div>
        <div className="chip-wrap">{muscles.map(m => chip(c.primary.includes(m), muscleNames[m], () => toggle('primary', m), true))}</div>
      </div>
      <div className="cx-group" role="group" aria-labelledby="cx-secondary"><div className="xp-label" id="cx-secondary">Also works <span>½ set each · optional</span></div>
        <div className="chip-wrap">{muscles.filter(m => !c.primary.includes(m)).map(m => chip(c.secondary.includes(m), muscleNames[m], () => toggle('secondary', m), true))}</div>
      </div>
      <p className="cx-note">Custom exercises aren’t ranked on strength standards, but count toward volume, records and balance. Saved to your account.</p>
      <div className="cx-actions">
        {existing && <button className="btn ghost cx-delete" onClick={remove} disabled={!!used}>{used ? `Used in ${used} workout${used === 1 ? '' : 's'} — can’t delete (rename instead)` : 'Delete exercise'}</button>}
        <button className="btn cta" onClick={save} disabled={!c.name.trim()}>{existing ? 'Save changes' : `Save ${preview.name}`}</button>
      </div>
    </Sheet>
  );
}
