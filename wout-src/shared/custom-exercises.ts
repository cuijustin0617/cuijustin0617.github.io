import type { Exercise } from './workout.ts';
import { muscles, type Muscle } from './training-progress.ts';

/**
 * User-created exercises, stored in WorkoutState.customExercises (synced with the account).
 * IDs start with "custom-" so they can never collide with catalog IDs.
 */
export const CATEGORIES = ['Barbell', 'Dumbbell', 'Machine', 'Cable', 'Bodyweight'] as const;
export const BODYPARTS = ['Chest', 'Back', 'Shoulders', 'Legs', 'Biceps', 'Triceps', 'Forearms', 'Core', 'Whole Body'] as const;
export const BIG_GROUP_CHOICES = ['auto', 'chest', 'vertical-back', 'horizontal-back', 'hamstrings', 'quads', 'none'] as const;

export type CustomExercise = {
  id: string; name: string;
  category: (typeof CATEGORIES)[number];
  bodypart: (typeof BODYPARTS)[number];
  primary: Muscle[]; secondary: Muscle[];
  /** Which balance big group it counts toward ("auto" = infer from the name). */
  bigGroup: (typeof BIG_GROUP_CHOICES)[number];
};

const isMuscle = (m: unknown): m is Muscle => typeof m === 'string' && (muscles as string[]).includes(m);

export function validCustomExercises(x: unknown): boolean {
  if (x === undefined) return true;
  if (!Array.isArray(x) || x.length > 200) return false;
  const ids = new Set<string>();
  for (const c of x as any[]) {
    if (!c || typeof c.id !== 'string' || !/^custom-[\w-]{1,80}$/.test(c.id) || ids.has(c.id)) return false;
    ids.add(c.id);
    if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 80) return false;
    if (!(CATEGORIES as readonly string[]).includes(c.category) || !(BODYPARTS as readonly string[]).includes(c.bodypart)) return false;
    if (!Array.isArray(c.primary) || c.primary.length < 1 || c.primary.length > 3 || !c.primary.every(isMuscle)) return false;
    if (!Array.isArray(c.secondary) || c.secondary.length > 4 || !c.secondary.every(isMuscle)) return false;
    if (!(BIG_GROUP_CHOICES as readonly string[]).includes(c.bigGroup)) return false;
  }
  return true;
}

export function toExercise(c: CustomExercise): Exercise {
  return { id: c.id, name: c.name.trim(), aliases: [], category: c.category, bodypart: c.bodypart, type: 'Weight/Reps',
    custom: { primary: c.primary, secondary: c.secondary.filter(m => !c.primary.includes(m)), bigGroup: c.bigGroup } };
}

export const newCustomId = () => 'custom-' + crypto.randomUUID();
