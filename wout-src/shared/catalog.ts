import raw from '../data/exercise-catalog.runtime.json';
import type { Exercise } from './workout.ts';
import { toExercise, type CustomExercise } from './custom-exercises.ts';

/** Exact runtime catalog (already includes the CMU Chest Press enrichment). IDs are immutable. */
const base = raw as unknown as Exercise[];

/**
 * Live catalog = built-in exercises + the signed-in user's custom exercises. Both exports are
 * updated in place by setCustomExercises, so every importer sees the same list.
 */
export const catalog: Exercise[] = [...base];
export const exerciseById = new Map(catalog.map(e => [e.id, e]));
let current: CustomExercise[] | undefined;
export function setCustomExercises(list: CustomExercise[] | undefined) {
  if (list === current) return;
  current = list;
  catalog.length = 0;
  catalog.push(...base, ...(list ?? []).map(toExercise));
  exerciseById.clear();
  for (const e of catalog) exerciseById.set(e.id, e);
}
