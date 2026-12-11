import { useSyncExternalStore } from 'react';
import type { Draft } from '../../shared/log-import.ts';

/**
 * Workouts read from notes, waiting for the lifter to review them one by one in the workout editor.
 * Kept on this device per account, so closing the app doesn't lose them.
 */
const key = (userId: string) => `wout-import-queue:${userId}`;
const listeners = new Set<() => void>();
const cache = new Map<string, Draft[]>();
const validSet = (s: any) => s && Number.isFinite(s.weight) && s.weight >= 0 && s.weight <= 3000 && Number.isInteger(s.reps) && s.reps >= 1 && s.reps <= 999;
const validDraft = (d: any): d is Draft => d && typeof d.id === 'string' && typeof d.label === 'string' && typeof d.date === 'string' && typeof d.note === 'string'
  && Array.isArray(d.exercises) && d.exercises.every((e: any) => e && typeof e.exerciseId === 'string' && typeof e.written === 'string' && Array.isArray(e.sets) && e.sets.every(validSet))
  && Array.isArray(d.unmatched) && d.unmatched.every((u: any) => u && typeof u.written === 'string' && Array.isArray(u.sets) && u.sets.every(validSet));

export function getQueue(userId: string): Draft[] {
  const hit = cache.get(userId);
  if (hit) return hit;
  let list: Draft[] = [];
  try { const raw = JSON.parse(localStorage.getItem(key(userId)) ?? '[]'); if (Array.isArray(raw)) list = raw.filter(validDraft).slice(0, 20); } catch { /* ignore */ }
  cache.set(userId, list);
  return list;
}
export function setQueue(userId: string, list: Draft[]) {
  const next = list.slice(0, 20);
  try { if (next.length) localStorage.setItem(key(userId), JSON.stringify(next)); else localStorage.removeItem(key(userId)); } catch { /* storage full: keep in memory */ }
  cache.set(userId, next);
  listeners.forEach(l => l());
}
export const useImportQueue = (userId: string) => useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => getQueue(userId), () => getQueue(userId));
