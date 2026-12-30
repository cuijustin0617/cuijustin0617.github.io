// Minimal Supabase stand-in (auth + user_state + save_wout_state RPC) that also serves the Pages build at /wout/.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// The real edge function's request validators, evaluated from its source so the mock rejects what Supabase would.
const fnSrc = readFileSync(fileURLToPath(new URL('../../supabase/functions/ai/index.ts', import.meta.url)), 'utf8');
const pick = re => (fnSrc.match(re) ?? [])[0] ?? (() => { throw new Error('validator not found: ' + re); })();
const strip = code => code.replace(/\(b: any\): b is Block/, '(b)').replace(/\(m: unknown\): m is Msg/, '(m)').replace(/ as (Msg|unknown\[\])/g, '');
const serverValid = new Function(`const MEDIA = ['image/jpeg','image/png','image/webp'];\n${strip(pick(/const MAX_IMAGES[^\n]*\n/))}${strip(pick(/const validBlock[\s\S]*?\)\)\);\n/))}${strip(pick(/const valid = [\s\S]*?every\(validBlock\)\)\);\n/))}return valid;`)();
const [dist, port = '9000', confirm = 'auto'] = process.argv.slice(2);
const users = new Map(), tokens = new Map(), rows = new Map();
const aiLog = [];
const widgets = new Map(); // user id -> { token, look, summary } (rules are tested for real in tests/sql)
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = sub => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, aud: 'authenticated' })}.sig`;
const session = u => { const t = jwt(u.id); tokens.set(t, u.id); return { access_token: t, refresh_token: randomUUID(), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: pub(u) }; };
const pub = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, user_metadata: u.meta, identities: [{ id: u.id }], created_at: new Date().toISOString() });
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = ''; for await (const c of req) body += c;
  const json = body ? JSON.parse(body) : {};
  const uid = tokens.get((req.headers.authorization ?? '').replace('Bearer ', ''));
  const p = url.pathname;
  if (p === '/sb/auth/v1/signup') {
    if ([...users.values()].some(u => u.email === json.email)) return send(res, 200, { id: randomUUID(), email: json.email, identities: [] });
    const u = { id: randomUUID(), email: json.email, password: json.password, meta: json.data ?? {} };
    users.set(u.id, u);
    return send(res, 200, confirm === 'email' ? pub(u) : session(u));
  }
  if (p === '/sb/auth/v1/token') {
    const u = [...users.values()].find(u => u.email === json.email && u.password === json.password);
    return u ? send(res, 200, session(u)) : send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' });
  }
  if (p === '/sb/auth/v1/user') return uid ? send(res, 200, pub(users.get(uid))) : send(res, 401, { msg: 'invalid JWT' });
  if (p === '/sb/auth/v1/logout') return send(res, 204, '');
  if (p === '/sb/rest/v1/user_state') {
    if (!uid) return send(res, 401, { code: 'PGRST301', message: 'JWT expired' });
    const r = rows.get(uid);
    return send(res, 200, r ? [{ data: r.data, revision: r.revision }] : []);
  }
  if (p === '/sb/rest/v1/rpc/save_wout_state') {
    if (!uid) return send(res, 401, { code: 'PGRST301', message: 'JWT expired' });
    const r = rows.get(uid);
    if (json.p_revision === 0 && !r) { rows.set(uid, { data: json.p_data, revision: 1 }); return send(res, 200, { revision: 1, conflict: false }); }
    if (r && r.revision === json.p_revision) { r.data = json.p_data; r.revision++; return send(res, 200, { revision: r.revision, conflict: false }); }
    return send(res, 200, { revision: json.p_revision, conflict: true });
  }
  if (p === '/sb/rest/v1/wout_widgets') {
    if (process.env.NO_WIDGETS) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.wout_widgets' in the schema cache" });
    if (!uid) return send(res, 401, { code: 'PGRST301', message: 'JWT expired' });
    const one = (req.headers.accept ?? '').includes('vnd.pgrst.object'), w = widgets.get(uid);
    if (req.method === 'GET') return send(res, 200, one ? w : w ? [{ token: w.token, look: w.look }] : []);
    if (req.method === 'POST') {
      if (w) return send(res, 409, { code: '23505', message: 'duplicate key' });
      const made = { token: (randomUUID() + randomUUID()).replaceAll('-', ''), look: json.look, summary: json.summary };
      widgets.set(uid, made); return send(res, 201, { token: made.token, look: made.look });
    }
    if (req.method === 'PATCH') { if (w) Object.assign(w, json); return send(res, 204, ''); }
    if (req.method === 'DELETE') { widgets.delete(uid); return send(res, 204, ''); }
  }
  if (p === '/sb/rest/v1/rpc/wout_widget') {
    const w = [...widgets.values()].find(w => w.token === json.p_token);
    return send(res, 200, w ? { look: w.look, summary: w.summary } : 'null');
  }
  // Stand-in for the Claude edge function (MOCK_AI=1): echoes the model and returns Markdown.
  if (p === '/sb/functions/v1/ai') {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (!uid) return send(res, 401, { error: 'Sign in to use AI.' });
    const msgs = json?.messages ?? [];
    if (!Array.isArray(msgs) || !msgs.length || msgs.length > 60 || !msgs.every(serverValid)) return send(res, 400, { error: 'Unsupported message format.' });
    if (json?.task === 'import') {
      const users = msgs.filter(m => m.role === 'user');
      const first = users[0]?.content;
      const images = Array.isArray(first) ? first.filter(b => b.type === 'image').length : 0;
      const ctx = Array.isArray(first) ? first.filter(b => b.type === 'text').map(b => b.text).join('') : String(first ?? '');
      aiLog.push({ task: 'import', model: json?.model, users: users.length, images, imageBytes: Array.isArray(first) ? first.filter(b => b.type === 'image').map(b => b.source.data.length) : [], system: msgs[0]?.content ?? '', context: ctx, last: users.at(-1)?.content });
      if (/fail/i.test(ctx)) return send(res, 502, { error: 'Claude API error 529' });
      const reply = users.length === 1
        ? { status: 'questions', workouts: [], notes: [], questions: [
            { id: 'band', question: 'How much does your pull-up band assist?', options: ['About 25 lb', 'About 40 lb', 'About 60 lb'] },
            { id: 'bench', question: '"bench press 15s": 15 lb dumbbells?', options: ['Dumbbells', 'Barbell'] }] }
        : { status: 'proposal', questions: [], notes: ['Assumed 15s are 15 lb dumbbells per hand.', 'Band assistance 40 lb as you said.'], workouts: [
            { label: 'Arms push', date: '', note: 'Shoulder press: can go up soon', exercises: [
              { exerciseId: 'dumbbell-bench-press', written: 'bench press 15s x6x3', sets: [{ weight: 15, reps: 6 }, { weight: 15, reps: 6 }, { weight: 15, reps: 6 }, { weight: 12.5, reps: 6 }] },
              { exerciseId: 'dumbbell-shoulder-press', written: 'shoulder 15x10x3', sets: [{ weight: 15, reps: 10 }, { weight: 15, reps: 10 }, { weight: 15, reps: 10 }] },
              { exerciseId: 'single-arm-guy', written: 'single arm guy 5', sets: [{ weight: 5, reps: 10 }] },
              { exerciseId: 'dumbbell-bench-press', written: '', sets: [{ weight: 15, reps: 0 }, { weight: -1e9, reps: 5 }] }] },
            { label: 'Arms pull', date: '2099-01-01', note: '', exercises: [
              { exerciseId: 'assisted-pull-ups', written: 'pull ups 1 band 5x, 3', sets: [{ weight: -40, reps: 5 }, { weight: 40, reps: 5 }, { weight: 40, reps: 5.4 }] },
              { exerciseId: 'romanian-deadlift', written: 'rdl 10kg each side', sets: [{ weight: 89, reps: 6 }, { weight: 89, reps: 6 }, { weight: 89, reps: 6 }] }] }] };
      return send(res, 200, { text: JSON.stringify(reply), model: json?.model ?? 'claude-opus-5-5' });
    }
    aiLog.push({ model: json?.model, search: json?.search === true, count: msgs.length, system: msgs[0]?.content ?? '', first: msgs[1]?.content ?? '' });
    const q = msgs.at(-1)?.content ?? '';
    if (/fail/i.test(q)) return send(res, 502, { error: 'Claude API error 529' });
    const text = `**Short answer:** yes.\n\n## Plan\n1. Squat 3×5 at \`185 lb\`\n2. Row 3×8\n   - pause 1s\n\n| Lift | Sets |\n|:--|--:|\n| Squat | 3 |\n| Row | 3 |\n\n> Turn ${msgs.filter(m => m.role === 'user').length}`;
    const web = json?.search === true;
    return send(res, 200, { text, model: json?.model ?? 'claude-opus-5-5', searches: web ? 2 : 0,
      sources: web ? [{ url: 'https://example.org/squat-guide', title: 'Squat programming guide' }, { url: 'javascript:alert(1)', title: 'bad' }, { url: 'https://example.org/squat-guide', title: 'dupe' }] : [] });
  }
  if (p === '/__ai') return send(res, 200, aiLog);
  if (p === '/__rows') return send(res, 200, [...rows.values()]);
  if (p === '/__bump') { for (const r of rows.values()) r.revision += 1; return send(res, 200, { ok: true }); }
  if (p.startsWith('/wout/')) {
    let file = join(dist, p.slice(6) || 'index.html');
    if (p === '/wout/config.min.js') return send(res, 200, `window.WOUT_CONFIG={backend:"supabase",supabaseUrl:location.origin+"/sb",supabaseAnonKey:"test-anon"${process.env.MOCK_AI ? ',ai:{endpoint:"supabase"}' : ''}};`, 'text/javascript');
    if (!existsSync(file)) return send(res, 404, 'nf', 'text/plain');
    return send(res, 200, readFileSync(file), types[extname(file)] ?? 'application/octet-stream');
  }
  send(res, 404, { message: 'not found ' + p });
}).listen(Number(port), () => console.log('mock on', port));
