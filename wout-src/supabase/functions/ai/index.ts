// Wout AI: a Supabase Edge Function (Deno) that answers coach questions with Claude.
// The Claude API key stays here as a secret; the browser only sends the user's Supabase token.
//
// Setup (Supabase dashboard, no CLI needed):
//   1. Edge Functions → Deploy a new function → Via editor. Name it "ai", paste this file, Deploy.
//   2. Edge Functions → Secrets: add ANTHROPIC_API_KEY (from platform.claude.com → API keys).
//   3. In wout/config.min.js add:  ai: { endpoint: "supabase" },
// The app sends the model picked in Profile (only the models below are accepted) and whether the coach may
// search the web. Web search is on for Claude organizations unless an admin turned it off at
// platform.claude.com/settings/capabilities; it costs $10 per 1,000 searches plus tokens.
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

// Messages: text, or (for the user, in the import task) text and photo blocks.
type Media = 'image/jpeg' | 'image/png' | 'image/webp';
type Block = { type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: Media; data: string } };
type Msg = { role: 'system' | 'user' | 'assistant'; content: string | Block[] };
const MEDIA = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGES = 4, MAX_IMAGE_CHARS = 7_000_000; // base64 of a ~5 MB photo; the app sends ~0.3 MB
const validBlock = (b: any): b is Block => !!b && (
  (b.type === 'text' && typeof b.text === 'string')
  || (b.type === 'image' && b.source?.type === 'base64' && MEDIA.includes(b.source.media_type) && typeof b.source.data === 'string'
    && b.source.data.length <= MAX_IMAGE_CHARS && /^[A-Za-z0-9+/]+=*$/.test(b.source.data)));
const valid = (m: unknown): m is Msg => !!m && typeof m === 'object'
  && ['system', 'user', 'assistant'].includes((m as Msg).role)
  && (typeof (m as Msg).content === 'string'
    || ((m as Msg).role === 'user' && Array.isArray((m as Msg).content) && ((m as Msg).content as unknown[]).length > 0 && ((m as Msg).content as unknown[]).length <= 12 && ((m as Msg).content as unknown[]).every(validBlock)));
const textOf = (m: Msg) => (typeof m.content === 'string' ? m.content : m.content.map(b => (b.type === 'text' ? b.text : '')).join(''));
const imagesOf = (m: Msg) => (typeof m.content === 'string' ? 0 : m.content.filter(b => b.type === 'image').length);

// Reading workout notes: Claude replies with JSON in this shape (mirrors shared/log-import.ts).
const IMPORT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['status', 'questions', 'workouts', 'notes'],
  properties: {
    status: { type: 'string', enum: ['questions', 'proposal'] },
    questions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'question', 'options'],
      properties: { id: { type: 'string' }, question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } } } },
    workouts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['label', 'date', 'note', 'exercises'],
      properties: { label: { type: 'string' }, date: { type: 'string' }, note: { type: 'string' },
        exercises: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['exerciseId', 'written', 'sets'],
          properties: { exerciseId: { type: 'string' }, written: { type: 'string' },
            sets: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['weight', 'reps'],
              properties: { weight: { type: 'number' }, reps: { type: 'integer' } } } } } } } } } },
    notes: { type: 'array', items: { type: 'string' } },
  },
};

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
  if (!Array.isArray(messages) || !messages.length || messages.length > 60 || !messages.every(valid)) return json({ error: 'Unsupported message format.', version: 2 }, 400);
  if (messages.reduce((n, m) => n + textOf(m).length, 0) > 300_000) return json({ error: 'Too much context. Pick a shorter history window in coach settings.' }, 413);
  if (messages.reduce((n, m) => n + imagesOf(m), 0) > MAX_IMAGES) return json({ error: `Send at most ${MAX_IMAGES} photos.` }, 413);
  const task = body?.task === 'import' ? 'import' : 'chat';

  // The app sends OpenAI-style messages; Claude takes system text as a top-level field.
  const system = messages.filter(m => m.role === 'system').map(textOf).join('\n\n');
  const turns = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role as 'user' | 'assistant', content: m.content }));
  if (turns[0]?.role !== 'user') return json({ error: 'The conversation must start with a user message.', version: 2 }, 400);
  const model = typeof body?.model === 'string' && MODELS[body.model] ? body.model : DEFAULT_MODEL;
  const opts = MODELS[model];
  const search = task === 'chat' && body?.search === true;

  try {
    const convo: Anthropic.Beta.Messages.BetaMessageParam[] = turns;
    const parts: string[] = [];
    const sources = new Map<string, string>();
    let searches = 0;
    let served = model;
    // A search turn can pause (stop_reason "pause_turn"); resend the paused content unchanged to let it finish.
    for (let round = 0; round < 5; round++) {
      const response = await claude.beta.messages.create({
        model,
        max_tokens: 16000,
        output_config: { effort: opts.effort ?? EFFORT, ...(task === 'import' ? { format: { type: 'json_schema' as const, schema: IMPORT_SCHEMA } } : {}) },
        // If Claude declines on a safety classifier, retry on the API's default fallback model.
        ...(opts.fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        ...(system ? { system } : {}),
        ...(search ? { tools: [{ type: 'web_search_20260318' as const, name: 'web_search' as const, max_uses: 4 }] } : {}),
        messages: convo,
      });
      served = response.model;
      searches += response.usage.server_tool_use?.web_search_requests ?? 0;
      if (response.stop_reason === 'refusal') return json({ error: 'Claude declined to answer that. Try rephrasing.' }, 422);
      for (const block of response.content) {
        if (block.type !== 'text') continue;
        parts.push(block.text);
        for (const c of block.citations ?? []) {
          if (c.type === 'web_search_result_location' && /^https:\/\//.test(c.url) && !sources.has(c.url)) sources.set(c.url, c.title ?? '');
        }
      }
      if (response.stop_reason !== 'pause_turn') break;
      // The next response continues this same turn, so its text is appended to what we have.
      convo.push({ role: 'assistant', content: response.content });
    }
    // With citations, the answer arrives split across text blocks; join them as written.
    const text = parts.join('').trim();
    return text
      ? json({ text, model: served, searches, sources: [...sources].slice(0, 8).map(([url, title]) => ({ url, title })) })
      : json({ error: 'Empty answer.' }, 502);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'The Claude API key on the server is invalid.' }, 502);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'AI is busy. Try again in a minute.' }, 429);
    if (e instanceof Anthropic.NotFoundError || e instanceof Anthropic.PermissionDeniedError) return json({ error: `Your Claude account can't use ${model}. Pick another model in Profile.` }, 502);
    if (e instanceof Anthropic.BadRequestError && search && /web.?search|server.?tool|capabilit/i.test(e.message)) return json({ error: 'Web search is turned off for your Claude organization. Turn it off in coach settings, or enable it at platform.claude.com/settings/capabilities.' }, 502);
    if (e instanceof Anthropic.APIError) return json({ error: `Claude API error ${e.status ?? ''}`.trim() }, 502);
    return json({ error: 'Could not reach Claude.' }, 502);
  }
});
