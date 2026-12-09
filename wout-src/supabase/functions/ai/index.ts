// Wout AI proxy: a Supabase Edge Function (Deno) that forwards chat requests to OpenRouter.
// The OpenRouter key stays here as a secret; the browser only sends the user's Supabase token.
//
// Deploy (from wout-src/):
//   supabase functions deploy ai --project-ref <your-project-ref>
//   supabase secrets set OPENROUTER_API_KEY=... OPENROUTER_MODEL=<model id from openrouter.ai/models>
// Optional: ALLOWED_ORIGIN (default https://cuijustin0617.github.io), AI_MAX_TOKENS (default 700).
// Then in wout/config.min.js add:  ai: { endpoint: 'supabase' }
import { createClient } from 'npm:@supabase/supabase-js@2';

const ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? 'https://cuijustin0617.github.io';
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

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  // Signed-in users only.
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in to use AI.' }, 401);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
  const { data: auth, error } = await sb.auth.getUser(token);
  if (error || !auth?.user) return json({ error: 'Your session expired. Sign in again.' }, 401);

  const key = Deno.env.get('OPENROUTER_API_KEY'), model = Deno.env.get('OPENROUTER_MODEL');
  if (!key || !model) return json({ error: 'AI is not configured on the server yet.' }, 503);

  const body = await req.json().catch(() => null);
  const messages: unknown = body?.messages;
  if (!Array.isArray(messages) || !messages.length || messages.length > 20 || !messages.every(valid)) return json({ error: 'Bad request.' }, 400);
  if (messages.reduce((n, m) => n + m.content.length, 0) > 24_000) return json({ error: 'Too much context.' }, 413);

  const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'HTTP-Referer': ORIGIN, 'X-Title': 'Wout' },
    body: JSON.stringify({ model, messages, max_tokens: Number(Deno.env.get("AI_MAX_TOKENS") ?? 700) }),
  });
  const data = await upstream.json().catch(() => null);
  if (!upstream.ok) return json({ error: data?.error?.message ?? `OpenRouter error ${upstream.status}` }, 502);
  const text = data?.choices?.[0]?.message?.content;
  return typeof text === 'string' ? json({ text }) : json({ error: 'Empty answer.' }, 502);
});
