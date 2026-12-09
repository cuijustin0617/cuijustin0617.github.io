import { useState } from 'react';
import { BIG_GROUP_CHOICES, BODYPARTS, CATEGORIES, newCustomId, toExercise, type CustomExercise } from '../../shared/custom-exercises.ts';
import { muscleNames, muscles, type Muscle } from '../../shared/training-progress.ts';
import { bigGroupOf, BIG_GROUPS } from '../../shared/big-groups.ts';
import { exerciseById } from '../../shared/catalog.ts';
import { useWout } from '../lib/store.tsx';
import { Sheet } from './Sheet.tsx';

const GROUP_LABEL: Record<string, string> = { auto: 'Auto', none: 'None (accessory)', ...Object.fromEntries(BIG_GROUPS.map(g => [g.id, g.name])) };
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
  return (
    <Sheet title={existing ? 'Edit exercise' : 'New exercise'} onClose={onClose}>
      <div className="field"><label htmlFor="cx-name">Name</label>
        <input id="cx-name" className="input on-surface" value={c.name} maxLength={80} autoFocus={!existing} placeholder="e.g. Cable Crossover (low)" onChange={e => setC({ ...c, name: e.target.value })} />
        {duplicate && <span className="error-text">“{duplicate.name}” already exists.</span>}
      </div>
      <div className="field"><span className="label">Equipment</span>
        <div className="chip-wrap">{CATEGORIES.map(k => <button key={k} className={'chip' + (c.category === k ? ' selected' : '')} aria-pressed={c.category === k} onClick={() => setC({ ...c, category: k })}>{k}</button>)}</div>
      </div>
      <div className="field"><label htmlFor="cx-part">Body part</label>
        <select id="cx-part" className="input on-surface" value={c.bodypart} onChange={e => { const bodypart = e.target.value as CustomExercise['bodypart']; setC({ ...c, bodypart, primary: existing ? c.primary : DEFAULT_PRIMARY[bodypart], secondary: existing ? c.secondary : [] }); }}>
          {BODYPARTS.map(b => <option key={b} value={b}>{b}</option>)}
        </select>
      </div>
      <div className="field"><span className="label">Primary muscles (1 set each · up to 3)</span>
        <div className="chip-wrap">{muscles.map(m => <button key={m} className={'chip' + (c.primary.includes(m) ? ' selected' : '')} aria-pressed={c.primary.includes(m)} onClick={() => toggle('primary', m)}>{muscleNames[m]}</button>)}</div>
      </div>
      <div className="field"><span className="label">Supporting muscles (½ set · optional)</span>
        <div className="chip-wrap">{muscles.filter(m => !c.primary.includes(m)).map(m => <button key={m} className={'chip outline' + (c.secondary.includes(m) ? ' selected' : '')} aria-pressed={c.secondary.includes(m)} onClick={() => toggle('secondary', m)}>{muscleNames[m]}</button>)}</div>
      </div>
      <div className="field"><label htmlFor="cx-group">Counts toward (balance)</label>
        <select id="cx-group" className="input on-surface" value={c.bigGroup} onChange={e => setC({ ...c, bigGroup: e.target.value as CustomExercise['bigGroup'] })}>
          {BIG_GROUP_CHOICES.map(g => <option key={g} value={g}>{g === 'auto' ? `Auto (${autoGroup ? GROUP_LABEL[autoGroup] : 'none'})` : GROUP_LABEL[g]}</option>)}
        </select>
      </div>
      <div className="tiny muted">Custom exercises track records, volume and muscles like any other. They have no community strength standards, so they aren’t ranked by percentile. Saved to your account.</div>
      <button className="btn primary lg block" onClick={save} disabled={!c.name.trim()}>{existing ? 'Save changes' : `Save ${preview.name}`}</button>
      {existing && <button className="btn ghost" style={{ color: used ? 'var(--ink-3)' : 'var(--error)' }} onClick={remove} disabled={!!used}>{used ? `Used in ${used} workout${used === 1 ? '' : 's'} — can’t delete (rename instead)` : 'Delete exercise'}</button>}
    </Sheet>
  );
}
