import { useSyncExternalStore } from 'react';
import { AI_MODELS, DEFAULT_AI_MODEL, isAiModel, type AiModelId } from '../../shared/ai-models.ts';

/**
 * Coach settings and saved chats, kept on this device (localStorage).
 *
 * Every chat keeps its own settings (model, history window, web search). New chats start from the
 * defaults, which are edited in Profile or with "Also use for new chats" inside a chat.
 * Chats are stored per account and capped so storage stays small; the oldest are dropped first.
 *
 * Migration: older versions kept one global {history, search} under `wout-coach-settings` and the
 * model under `wout-ai-model`. Both are read as the defaults; old chats without settings use the defaults.
 */
export type HistoryWindow = '2w' | '1m' | '3m' | '6m' | 'all';
export const HISTORY_WINDOWS: { id: HistoryWindow; label: string; short: string; days: number | null }[] = [
  { id: '2w', label: '2 weeks', short: '2 wk', days: 14 },
  { id: '1m', label: '1 month', short: '1 mo', days: 30 },
  { id: '3m', label: '3 months', short: '3 mo', days: 91 },
  { id: '6m', label: '6 months', short: '6 mo', days: 182 },
  { id: 'all', label: 'All', short: 'All', days: null },
];
export type CoachSettings = { model: AiModelId; history: HistoryWindow; search: boolean };
export const FACTORY_SETTINGS: CoachSettings = { model: DEFAULT_AI_MODEL, history: '1m', search: true };

export type Source = { url: string; title: string };
export type Turn = { role: 'user' | 'assistant'; content: string; model?: string; sources?: Source[]; searches?: number };
/** `settings` is missing on chats saved before per-chat settings existed: they use the defaults. */
export type Chat = { id: string; title: string; createdAt: number; updatedAt: number; turns: Turn[]; settings?: CoachSettings };

export const MAX_CHATS = 60;
const SETTINGS_KEY = 'wout-coach-settings';
const LEGACY_MODEL_KEY = 'wout-ai-model';
const chatsKey = (userId: string) => `wout-coach-chats:${userId}`;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

const isWindow = (x: unknown): x is HistoryWindow => HISTORY_WINDOWS.some(w => w.id === x);
/** Keep the valid fields of stored settings; anything missing or tampered falls back field by field. */
export function normalizeSettings(raw: unknown, fallback: CoachSettings = FACTORY_SETTINGS): CoachSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    model: isAiModel(r.model) ? r.model : fallback.model,
    history: isWindow(r.history) ? r.history : fallback.history,
    search: typeof r.search === 'boolean' ? r.search : fallback.search,
  };
}
export const sameSettings = (a: CoachSettings, b: CoachSettings) => a.model === b.model && a.history === b.history && a.search === b.search;

// ---- defaults for new chats
let defaultsCache: CoachSettings | null = null;
export function getCoachDefaults(): CoachSettings {
  if (defaultsCache) return defaultsCache;
  let raw: unknown = null;
  let legacyModel: string | null = null;
  try { raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null'); } catch { /* ignore */ }
  try { legacyModel = localStorage.getItem(LEGACY_MODEL_KEY); } catch { /* ignore */ }
  const fallback = { ...FACTORY_SETTINGS, model: isAiModel(legacyModel) ? legacyModel : FACTORY_SETTINGS.model };
  return (defaultsCache = normalizeSettings(raw, fallback));
}
export function setCoachDefaults(patch: Partial<CoachSettings>) {
  const current = getCoachDefaults();
  const next = normalizeSettings({ ...current, ...patch }, current);
  if (sameSettings(next, current)) return;
  defaultsCache = next;
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  emit();
}
/** Drop in-memory copies so the next read comes from storage (tests, or storage changed elsewhere). */
export function forgetCoachCache() { defaultsCache = null; chatsCache.clear(); }
export const useCoachDefaults = () => useSyncExternalStore(subscribe, getCoachDefaults, getCoachDefaults);
export const windowDays = (w: HistoryWindow) => HISTORY_WINDOWS.find(x => x.id === w)!.days;
export const windowLabel = (w: HistoryWindow) => HISTORY_WINDOWS.find(x => x.id === w)!.label;
export const windowShort = (w: HistoryWindow) => HISTORY_WINDOWS.find(x => x.id === w)!.short;
/** "Opus 5.5" from a model id. */
export const shortModelName = (id: string) => (AI_MODELS.find(m => m.id === id)?.name ?? id).replace(/^Claude /, '');
/** Compact summary, e.g. "Opus 5.5 · 1 mo · Web" (or "… · 1 month · Web" with long labels). */
export const settingsSummary = (s: CoachSettings, short = true) =>
  [shortModelName(s.model), short ? windowShort(s.history) : windowLabel(s.history), ...(s.search ? ['Web'] : [])].join(' · ');
/** The settings a chat runs with: its own, or the defaults for chats saved before per-chat settings. */
export const chatSettings = (chat: Pick<Chat, 'settings'> | null | undefined, defaults: CoachSettings = getCoachDefaults()) => chat?.settings ?? defaults;

// ---- chats
const validTurn = (t: any): t is Turn => t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string';
const validChat = (c: any): c is Chat => c && typeof c.id === 'string' && typeof c.title === 'string'
  && Number.isFinite(c.createdAt) && Number.isFinite(c.updatedAt) && Array.isArray(c.turns) && c.turns.every(validTurn);
/** Settings stored on a chat are checked field by field (junk falls back to the factory values); non-objects are dropped. */
function cleanChat(c: Chat): Chat {
  const { settings, ...rest } = c;
  return settings && typeof settings === 'object' ? { ...rest, settings: normalizeSettings(settings) } : rest;
}

const chatsCache = new Map<string, Chat[]>();
export function listChats(userId: string): Chat[] {
  const hit = chatsCache.get(userId);
  if (hit) return hit;
  let list: Chat[] = [];
  try { const raw = JSON.parse(localStorage.getItem(chatsKey(userId)) ?? '[]'); if (Array.isArray(raw)) list = raw.filter(validChat).map(cleanChat); } catch { /* ignore */ }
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
/** Change one saved chat's settings without moving it in the list. No-op if that chat isn't saved. */
export function setChatSettings(userId: string, id: string, settings: CoachSettings) {
  const list = listChats(userId);
  if (!list.some(c => c.id === id)) return;
  write(userId, list.map(c => (c.id === id ? { ...c, settings: normalizeSettings(settings) } : c)));
}
export function deleteChat(userId: string, id: string) { write(userId, listChats(userId).filter(c => c.id !== id)); }
export function clearChats(userId: string) { write(userId, []); }
export const useChats = (userId: string) => useSyncExternalStore(subscribe, () => listChats(userId), () => listChats(userId));
export const chatTitle = (question: string) => { const q = question.replace(/\s+/g, ' ').trim(); return q.length > 60 ? q.slice(0, 57).trimEnd() + '…' : q; };
