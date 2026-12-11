import { useSyncExternalStore } from 'react';

/**
 * Coach settings and saved chats, kept on this device (localStorage), per account.
 * Chats are capped so storage stays small; the oldest are dropped first.
 */
export type HistoryWindow = '2w' | '1m' | '3m' | '6m' | 'all';
export const HISTORY_WINDOWS: { id: HistoryWindow; label: string; days: number | null }[] = [
  { id: '2w', label: '2 weeks', days: 14 },
  { id: '1m', label: '1 month', days: 30 },
  { id: '3m', label: '3 months', days: 91 },
  { id: '6m', label: '6 months', days: 182 },
  { id: 'all', label: 'All', days: null },
];
export type CoachSettings = { history: HistoryWindow; search: boolean };
const DEFAULTS: CoachSettings = { history: '1m', search: true };

export type Source = { url: string; title: string };
export type Turn = { role: 'user' | 'assistant'; content: string; model?: string; sources?: Source[]; searches?: number };
export type Chat = { id: string; title: string; createdAt: number; updatedAt: number; turns: Turn[] };

export const MAX_CHATS = 60;
const SETTINGS_KEY = 'wout-coach-settings';
const chatsKey = (userId: string) => `wout-coach-chats:${userId}`;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

// ---- settings
let settingsCache: CoachSettings | null = null;
export function getCoachSettings(): CoachSettings {
  if (settingsCache) return settingsCache;
  let s = DEFAULTS;
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    if (raw && typeof raw === 'object') s = {
      history: HISTORY_WINDOWS.some(w => w.id === raw.history) ? raw.history : DEFAULTS.history,
      search: typeof raw.search === 'boolean' ? raw.search : DEFAULTS.search,
    };
  } catch { /* ignore */ }
  return (settingsCache = s);
}
export function setCoachSettings(patch: Partial<CoachSettings>) {
  settingsCache = { ...getCoachSettings(), ...patch };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settingsCache)); } catch { /* ignore */ }
  emit();
}
export const useCoachSettings = () => useSyncExternalStore(subscribe, getCoachSettings, getCoachSettings);
export const windowDays = (w: HistoryWindow) => HISTORY_WINDOWS.find(x => x.id === w)!.days;

// ---- chats
const validTurn = (t: any): t is Turn => t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string';
const validChat = (c: any): c is Chat => c && typeof c.id === 'string' && typeof c.title === 'string'
  && Number.isFinite(c.createdAt) && Number.isFinite(c.updatedAt) && Array.isArray(c.turns) && c.turns.every(validTurn);

const chatsCache = new Map<string, Chat[]>();
export function listChats(userId: string): Chat[] {
  const hit = chatsCache.get(userId);
  if (hit) return hit;
  let list: Chat[] = [];
  try { const raw = JSON.parse(localStorage.getItem(chatsKey(userId)) ?? '[]'); if (Array.isArray(raw)) list = raw.filter(validChat); } catch { /* ignore */ }
  list.sort((a, b) => b.updatedAt - a.updatedAt);
  chatsCache.set(userId, list);
  return list;
}
function write(userId: string, list: Chat[]) {
  let keep = list.slice(0, MAX_CHATS);
  // If storage is full, drop the oldest chats until it fits.
  for (;;) {
    try { localStorage.setItem(chatsKey(userId), JSON.stringify(keep)); break; }
    catch { if (keep.length <= 1) break; keep = keep.slice(0, -1); }
  }
  chatsCache.set(userId, keep);
  emit();
}
export function saveChat(userId: string, chat: Chat) {
  write(userId, [chat, ...listChats(userId).filter(c => c.id !== chat.id)]);
}
export function deleteChat(userId: string, id: string) { write(userId, listChats(userId).filter(c => c.id !== id)); }
export function clearChats(userId: string) { write(userId, []); }
export const useChats = (userId: string) => useSyncExternalStore(subscribe, () => listChats(userId), () => listChats(userId));
export const chatTitle = (question: string) => { const q = question.replace(/\s+/g, ' ').trim(); return q.length > 60 ? q.slice(0, 57).trimEnd() + '…' : q; };
