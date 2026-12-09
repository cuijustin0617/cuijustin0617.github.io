import { useSyncExternalStore } from 'react';
import { lb as fmt } from './format.ts';

/**
 * Display unit for BODYWEIGHT only (lifts stay in pounds). Data is always stored in pounds;
 * this converts for display and input. Device-local preference.
 */
export type BwUnit = 'lb' | 'kg';
export const KG_PER_LB = 0.45359237;
const KEY = 'wout-bw-unit';
let unit: BwUnit = (() => { try { return localStorage.getItem(KEY) === 'kg' ? 'kg' : 'lb'; } catch { return 'lb'; } })();
const listeners = new Set<() => void>();

export function getBwUnit() { return unit; }
export function setBwUnit(next: BwUnit) {
  unit = next;
  try { localStorage.setItem(KEY, next); } catch { /* private mode */ }
  listeners.forEach(l => l());
}
/** Pounds → display number. */
export const bwToDisplay = (lbs: number) => (unit === 'kg' ? lbs * KG_PER_LB : lbs);
/** Display number → pounds (rounded to 0.01 lb so kg entries round-trip cleanly). */
export const bwFromDisplay = (n: number) => Math.round((unit === 'kg' ? n / KG_PER_LB : n) * 100) / 100;
/** "64.5 kg" / "142 lb" */
export const fmtBw = (lbs: number | null | undefined, digits = 1) => (lbs === null || lbs === undefined ? '–' : `${fmt(bwToDisplay(lbs), digits)} ${unit}`);
/** One stepper click in pounds: 1 lb, or 0.5 kg. */
export const bwStep = () => (unit === 'kg' ? 0.5 / KG_PER_LB : 1);

export function useBwUnit() {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb); }, () => unit, () => unit);
}
