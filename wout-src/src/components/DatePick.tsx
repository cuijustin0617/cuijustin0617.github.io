import type { ReactNode } from 'react';
import { dateInputValue } from '../../shared/workout.ts';

/**
 * A button-looking label over a transparent native date input, so one tap opens the phone's
 * calendar (iOS and Android open their own picker for <input type="date">). Future dates are blocked.
 */
export function DatePick({ value, onChange, label, className = 'date-chip', children }: { value: number | null; onChange: (date: string) => void; label: string; className?: string; children: ReactNode }) {
  return (
    <label className={className + ' date-pick'}>
      {children}
      <input type="date" aria-label={label} value={value === null ? '' : dateInputValue(value)} max={dateInputValue(Date.now())}
        onChange={e => { if (e.target.value && e.target.value <= dateInputValue(Date.now())) onChange(e.target.value); }} />
    </label>
  );
}
