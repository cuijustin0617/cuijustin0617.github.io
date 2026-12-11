import raw from '../data/exercise-catalog.runtime.json';
import type { Exercise } from './workout.ts';
import { toExercise, type CustomExercise } from './custom-exercises.ts';

/** Exact runtime catalog (already includes the CMU Chest Press enrichment). IDs are immutable. */
const builtIn = raw as unknown as Exercise[];

/**
 * Assisted variants of bodyweight lifts. The logged weight is the assistance in lb (machine
 * counterweight or band). Ranked as bodyweight minus assistance against the regular standards,
 * which already extend below bodyweight (negative added weight).
 */
const ASSISTED: { id: string; from: string; name: string; aliases: string[] }[] = [
  { id: 'assisted-pull-ups', from: 'pull-ups', name: 'Assisted Pull Ups', aliases: ['Assisted Pull Up Machine', 'Band Assisted Pull Ups', 'Banded Pull Ups', 'Assisted Pullup'] },
  { id: 'assisted-dips', from: 'dips', name: 'Assisted Dips', aliases: ['Assisted Dip Machine', 'Band Assisted Dips', 'Kneeling Assisted Chest Dip'] },
];
const assisted: Exercise[] = ASSISTED.flatMap(a => {
  const from = builtIn.find(e => e.id === a.from);
  return from ? [{ ...from, id: a.id, name: a.name, aliases: a.aliases, benchmarkLoad: 'assistance' as const,
    loadNote: `Weight = assistance in lb (machine counterweight or band). Ranked as bodyweight minus assistance on the ${from.name} standards.` }] : [];
});
const assistedAliases = new Set(ASSISTED.flatMap(a => a.aliases.map(x => x.toLowerCase())));
const base = [...builtIn.map(e => (e.aliases.some(x => assistedAliases.has(x.toLowerCase())) ? { ...e, aliases: e.aliases.filter(x => !assistedAliases.has(x.toLowerCase())) } : e)), ...assisted];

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
