import { memo } from 'react';
import paths from '../../data/musclemap-paths.json';
import type { Muscle } from '../../shared/training-progress.ts';

// Geometry: MuscleMap by Melih Colpan (MIT) — see data/MUSCLEMAP-LICENSE.md.
type Side = { vb: string; p: Record<string, string[]> };
const maps = paths as unknown as Record<'male' | 'female', { front: Side; back: Side }>;
const BODY = new Set(['head', 'hair', 'neck', 'hands', 'knees', 'ankles', 'feet']);
const VIEWBOX = { male: '0 95 1445 1280', female: '0 0 1473 1450' };

export const heatLevel = (sets: number, scale: [number, number]) => (sets <= 0 ? 0 : sets < scale[0] ? 1 : sets < scale[1] ? 2 : 3);

/**
 * Front and back body map shaded by sets per muscle (workload only — no "due" colour; what to train
 * next lives in the Balance row). `due` is accepted for older callers and ignored.
 */
export const BodyMap = memo(function BodyMap({ sex, sets, scale, label }: {
  sex: 'male' | 'female'; sets: Partial<Record<Muscle, number>>; due?: Set<string>; scale: [number, number]; label: string;
}) {
  const map = maps[sex];
  const fill = (muscle: string) => (BODY.has(muscle) ? 'var(--body)' : `var(--heat-${heatLevel(sets[muscle as Muscle] ?? 0, scale)})`);
  return (
    <svg className="body-map" viewBox={VIEWBOX[sex]} role="img" aria-label={label}>
      {(['front', 'back'] as const).map(side => Object.entries(map[side].p).map(([muscle, list]) => list.map((d, i) => (
        <path key={`${side}-${muscle}-${i}`} d={d} fill={fill(muscle)} stroke="var(--pg-card, var(--bg))" strokeWidth="3" strokeLinejoin="round" />
      ))))}
    </svg>
  );
});
