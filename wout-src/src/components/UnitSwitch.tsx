import { setBwUnit, useBwUnit } from '../lib/units.ts';

/** lb / kg switch for bodyweight displays (lifts stay in pounds). */
export function UnitSwitch() {
  const unit = useBwUnit();
  return (
    <div className="seg sm unit-switch" role="radiogroup" aria-label="Bodyweight unit">
      {(['lb', 'kg'] as const).map(u => <button key={u} role="radio" aria-checked={unit === u} aria-pressed={unit === u} onClick={() => setBwUnit(u)}>{u}</button>)}
    </div>
  );
}
