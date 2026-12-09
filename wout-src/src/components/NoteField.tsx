import { useEffect, useState } from 'react';

/** Optional workout note: saves on blur; clearing it removes the note. */
export function NoteField({ value, onSave, label = 'Workout notes' }: { value: string | undefined; onSave: (note: string | undefined) => void; label?: string }) {
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => { setDraft(value ?? ''); }, [value]);
  const commit = () => { const v = draft.trim(); if ((v || undefined) !== (value || undefined)) onSave(v ? v.slice(0, 2000) : undefined); };
  return (
    <label className="note-field">
      <span className="tiny muted" style={{ fontWeight: 700 }}>{label} <span style={{ fontWeight: 500 }}>(optional)</span></span>
      <textarea className="input on-surface note-input" rows={3} maxLength={2000} value={draft} placeholder="How it felt, setup, pain, anything to remember…"
        onChange={e => setDraft(e.target.value)} onBlur={commit} />
    </label>
  );
}
