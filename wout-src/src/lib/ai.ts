import type { ChatMessage } from '../../shared/ai-context.ts';
import { ApiError, api } from './api.ts';

/**
 * In-app AI, speaking the OpenAI-compatible chat format that OpenRouter uses.
 *
 * The browser never holds the OpenRouter key: requests go to an endpoint you host (the bundled
 * Supabase Edge Function `supabase/functions/ai`), which adds the key and forwards to OpenRouter.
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

export async function askAI(messages: ChatMessage[], signal?: AbortSignal): Promise<string> {
  const url = endpointUrl();
  if (!url) throw new ApiError('AI is not connected yet.', 503);
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(await api.authHeaders()) };
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ messages }), signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError('You appear to be offline.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? `AI request failed (${res.status}).`, res.status);
  // Our function returns { text }; a raw OpenAI-compatible response is accepted too.
  const text: unknown = data?.text ?? data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new ApiError('The AI returned an empty answer.', 502);
  return text.trim();
}
