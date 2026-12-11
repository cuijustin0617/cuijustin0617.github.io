import { useSyncExternalStore } from 'react';
import type { ChatMessage } from '../../shared/ai-context.ts';
import { DEFAULT_AI_MODEL, isAiModel, type AiModelId } from '../../shared/ai-models.ts';
import { ApiError, api } from './api.ts';

/**
 * In-app AI. The browser sends chat messages to an endpoint you host (the bundled Supabase Edge
 * Function `supabase/functions/ai`), which holds the Claude API key and calls Claude.
 * Configure in config.min.js:  ai: { endpoint: 'supabase' }  (or a full https URL of your own proxy).
 * With no endpoint configured the app falls back to "Copy for AI".
 */
type AiConfig = { endpoint?: string };
const raw: AiConfig = ((window as any).WOUT_CONFIG ?? {}).ai ?? {};
const supabaseUrl: string | undefined = ((window as any).WOUT_CONFIG ?? {}).supabaseUrl;

function endpointUrl(): string | null {
  if (!raw.endpoint) return null;
  if (raw.endpoint === 'supabase') return supabaseUrl ? `${supabaseUrl.replace(/\/$/, '')}/functions/v1/ai` : null;
  return /^https:\/\//.test(raw.endpoint) ? raw.endpoint : null;
}

export const aiEnabled = () => endpointUrl() !== null;

// ---- Model preference (per device)
const MODEL_KEY = 'wout-ai-model';
const listeners = new Set<() => void>();
export function getAiModel(): AiModelId {
  try { const v = localStorage.getItem(MODEL_KEY); return isAiModel(v) ? v : DEFAULT_AI_MODEL; } catch { return DEFAULT_AI_MODEL; }
}
export function setAiModel(id: AiModelId) {
  try { localStorage.setItem(MODEL_KEY, id); } catch { /* ignore */ }
  listeners.forEach(l => l());
}
export function useAiModel() {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb); }, getAiModel, getAiModel);
}

export type AiAnswer = { text: string; model: string; sources: { url: string; title: string }[]; searches: number };

async function post(body: unknown, signal?: AbortSignal) {
  const url = endpointUrl();
  if (!url) throw new ApiError('AI is not connected yet.', 503);
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(await api.authHeaders()) };
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError('Could not reach the AI service. Check your connection.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? (res.status === 413 ? 'Those photos are too large. Try fewer or smaller photos.' : `AI request failed (${res.status}).`), res.status);
  return data;
}

/** Message content for the import task: text plus photos (base64 JPEG/PNG/WebP). */
export type AiBlock = { type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } };
export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string | AiBlock[] };

/** Read workout notes: the server asks Claude for JSON in the import schema. Returns the raw JSON text. */
export async function askImport(messages: AiMessage[], signal?: AbortSignal, model: AiModelId = getAiModel()): Promise<{ text: string; model: string }> {
  let data;
  try {
    data = await post({ task: 'import', messages, model }, signal);
  } catch (e) {
    // The first version of the server function only took text and answered this exact message.
    if (e instanceof ApiError && e.status === 400 && e.message === 'Bad request.') {
      throw new ApiError('The AI function on Supabase is an older version that can\'t read photos or notes yet. Redeploy it (wout-src/README.md → AI assistant), then try again.', 426);
    }
    throw e;
  }
  const text: unknown = data?.text;
  if (typeof text !== 'string' || !text.trim()) throw new ApiError('The AI returned an empty answer.', 502);
  return { text, model: typeof data?.model === 'string' ? data.model : model };
}

export async function askAI(messages: ChatMessage[], signal?: AbortSignal, model: AiModelId = getAiModel(), search = false): Promise<AiAnswer> {
  const data = await post({ messages, model, search }, signal);
  // Our function returns { text, model }; a raw OpenAI-compatible response is accepted too.
  const text: unknown = data?.text ?? data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new ApiError('The AI returned an empty answer.', 502);
  // Sources: only well-formed https links, deduplicated, at most 8.
  const seen = new Set<string>();
  const sources = (Array.isArray(data?.sources) ? data.sources : [])
    .filter((x: any) => x && typeof x.url === 'string' && /^https:\/\//.test(x.url) && !seen.has(x.url) && seen.add(x.url))
    .slice(0, 8).map((x: any) => ({ url: x.url as string, title: typeof x.title === 'string' ? x.title.slice(0, 200) : '' }));
  return { text: text.trim(), model: typeof data?.model === 'string' ? data.model : model, sources, searches: Number.isFinite(data?.searches) ? Number(data.searches) : 0 };
}
