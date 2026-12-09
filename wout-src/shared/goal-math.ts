/**
 * Shared math for goal realism and suggestions. Rates are per week. "Best-to-date" series are
 * running maxima, so a weak day never lowers the baseline.
 */
export type Realism = 'reached' | 'easy' | 'realistic' | 'stretch' | 'unlikely';
export type Point = { at: number; value: number };

const DAY = 86_400_000, WEEK = 7 * DAY;

/** Weighted least-squares slope (per week) over the last 90 days up to `now` (35-day half-life). */
export function weeklyRate(points: Point[], now: number): number | null {
  const recent = points.filter(p => p.at <= now && now - p.at <= 90 * DAY).sort((a, b) => a.at - b.at);
  if (recent.length < 2 || recent.at(-1)!.at - recent[0].at < 7 * DAY) return null;
  const last = recent.at(-1)!.at;
  const s = recent.map(p => ({ x: (p.at - last) / WEEK, y: p.value, w: Math.pow(0.5, (last - p.at) / DAY / 35) }));
  const W = s.reduce((n, p) => n + p.w, 0);
  const mx = s.reduce((n, p) => n + p.w * p.x, 0) / W, my = s.reduce((n, p) => n + p.w * p.y, 0) / W;
  const varX = s.reduce((n, p) => n + p.w * (p.x - mx) ** 2, 0);
  if (varX <= 0) return null;
  return s.reduce((n, p) => n + p.w * (p.x - mx) * (p.y - my), 0) / varX;
}

/** Running maximum of a series (values at or before each point's time). */
export function bestToDate(points: Point[]): Point[] {
  let best = -Infinity;
  return [...points].sort((a, b) => a.at - b.at).map(p => ({ at: p.at, value: (best = Math.max(best, p.value)) }));
}

export type RealismScale = { minPace: number; flatRealistic: number; flatStretch: number };
export const LIFT_SCALE: RealismScale = { minPace: 0.25, flatRealistic: 1, flatStretch: 2.5 };
export const BODYWEIGHT_SCALE: RealismScale = { minPace: 0.05, flatRealistic: 0.5, flatStretch: 1 };

/**
 * How achievable `target` is from `current` in `weeks`, given the recent weekly rate.
 * `direction` is +1 when the goal is to go up (lifts, bulking) and −1 to go down.
 */
export function realism(current: number, target: number, weeks: number, rate: number | null, direction: 1 | -1, scale: RealismScale) {
  const gap = (target - current) * direction;
  const pace = (rate ?? 0) * direction;
  if (gap <= 0) return { category: 'reached' as Realism, need: 0, pace };
  const need = gap / Math.max(weeks, 0.5);
  let category: Realism;
  if (pace > scale.minPace) {
    const r = need / pace;
    category = r <= 0.7 ? 'easy' : r <= 1.2 ? 'realistic' : r <= 2 ? 'stretch' : 'unlikely';
  } else {
    category = need <= scale.flatRealistic ? 'realistic' : need <= scale.flatStretch ? 'stretch' : 'unlikely';
  }
  return { category, need, pace };
}

export const onTrack = (c: Realism) => c === 'reached' || c === 'easy' || c === 'realistic';
export const weeksUntil = (date: number, now: number) => Math.max(0, (date - now) / WEEK);
export const floorTo = (n: number, step: number) => Math.floor(n / step + 1e-9) * step;
export const ceilTo = (n: number, step: number) => Math.ceil(n / step - 1e-9) * step;
