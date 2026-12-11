// Wout AI: a Supabase Edge Function (Deno) that answers coach questions with Claude.
// The Claude API key stays here as a secret; the browser only sends the user's Supabase token.
//
// Setup (Supabase dashboard, no CLI needed):
//   1. Edge Functions → Deploy a new function → Via editor. Name it "ai", paste this file, Deploy.
//   2. Edge Functions → Secrets: add ANTHROPIC_API_KEY (from platform.claude.com → API keys).
//   3. In wout/config.min.js add:  ai: { endpoint: "supabase" },
// The app sends the model picked in Profile; only the models below are accepted.
// Optional secrets: CLAUDE_MODEL (default when the app sends none, default claude-opus-5-5),
// AI_EFFORT (low | medium | high, default medium), ALLOWED_ORIGIN (default https://cuijustin0617.github.io).
import Anthropic from 'npm:@anthropic-ai/sdk@1';
import { createClient } from 'npm:@supabase/supabase-js@2';

const ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? 'https://cuijustin0617.github.io';
const EFFORT = (Deno.env.get('AI_EFFORT') ?? 'medium') as 'low' | 'medium' | 'high';
// Allowed models. `fallback`: retry on the API's default fallback model if a safety classifier declines
// (not offered for Haiku). Fable is tuned to start at high effort.
const MODELS: Record<string, { fallback: boolean; effort?: 'low' | 'medium' | 'high' }> = {
  'claude-opus-5-5': { fallback: true },
  'claude-sonnet-5-5': { fallback: true },
  'claude-haiku-5-5': { fallback: false },
  'claude-fable-5-2': { fallback: true, effort: 'high' },
};
const DEFAULT_MODEL = MODELS[Deno.env.get('CLAUDE_MODEL') ?? ''] ? Deno.env.get('CLAUDE_MODEL')! : 'claude-opus-5-5';
const cors = {
  'access-control-allow-origin': ORIGIN,
  'access-control-allow-headers': 'authorization, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  vary: 'origin',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };
const valid = (m: unknown): m is Msg => !!m && typeof m === 'object'
  && ['system', 'user', 'assistant'].includes((m as Msg).role) && typeof (m as Msg).content === 'string';

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const claude = apiKey ? new Anthropic({ apiKey }) : null;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  // Signed-in users only.
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in to use AI.' }, 401);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
  const { data: auth, error } = await sb.auth.getUser(token);
  if (error || !auth?.user) return json({ error: 'Your session expired. Sign in again.' }, 401);
  if (!claude) return json({ error: 'AI is not configured on the server yet (missing ANTHROPIC_API_KEY).' }, 503);

  const body = await req.json().catch(() => null);
  const messages: unknown = body?.messages;
  if (!Array.isArray(messages) || !messages.length || messages.length > 20 || !messages.every(valid)) return json({ error: 'Bad request.' }, 400);
  if (messages.reduce((n, m) => n + m.content.length, 0) > 24_000) return json({ error: 'Too much context.' }, 413);

  // The app sends OpenAI-style messages; Claude takes system text as a top-level field.
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const turns = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role as 'user' | 'assistant', content: m.content }));
  if (turns[0]?.role !== 'user') return json({ error: 'Bad request.' }, 400);
  const model = typeof body?.model === 'string' && MODELS[body.model] ? body.model : DEFAULT_MODEL;
  const opts = MODELS[model];

  try {
    const response = await claude.beta.messages.create({
      model,
      max_tokens: 16000,
      output_config: { effort: opts.effort ?? EFFORT },
      // If Claude declines on a safety classifier, retry on the API's default fallback model.
      ...(opts.fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      ...(system ? { system } : {}),
      messages: turns,
    });
    if (response.stop_reason === 'refusal') return json({ error: 'Claude declined to answer that. Try rephrasing.' }, 422);
    const text = response.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
    return text ? json({ text, model: response.model }) : json({ error: 'Empty answer.' }, 502);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'The Claude API key on the server is invalid.' }, 502);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'AI is busy. Try again in a minute.' }, 429);
    if (e instanceof Anthropic.NotFoundError || e instanceof Anthropic.PermissionDeniedError) return json({ error: `Your Claude account can't use ${model}. Pick another model in Profile.` }, 502);
    if (e instanceof Anthropic.APIError) return json({ error: `Claude API error ${e.status ?? ''}`.trim() }, 502);
    return json({ error: 'Could not reach Claude.' }, 502);
  }
});
