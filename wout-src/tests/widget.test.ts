import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { catalog } from '../shared/catalog.ts';
import { emptyState } from '../shared/workout.ts';
import { suggestRoutine } from '../shared/routine.ts';
import { widgetSummary, type WidgetSummary } from '../shared/widget-summary.ts';
import { sampleState } from './sample-state.ts';

const code = readFileSync(new URL('../widget/wout-widget.js', import.meta.url), 'utf8');
const loader = readFileSync(new URL('../widget/loader.js', import.meta.url), 'utf8');
const mod = new Function(code + '\n;return WoutWidget;')();
const DAY = 86_400_000;
const NOW = new Date(2026, 11, 30, 12).getTime(); // a Wednesday, local time

test('summary holds only what the widget shows', () => {
  const state = sampleState(NOW);
  state.bodyweights![0].weight = 171.3; state.profile = { sex: 'male', bodyweight: 171.3 };
  state.history.at(-1)!.note = 'SECRET NOTE';
  const s = widgetSummary(state, catalog, [], NOW), text = JSON.stringify(s);
  assert.deepEqual(Object.keys(s).sort(), ['groups', 'last', 'lifts', 'log', 'plan', 'sessions', 'v']);
  assert.ok(!/SECRET|bodyweight|171|s\d+e\d/.test(text), 'no note, bodyweight or ids');
  assert.ok(text.length < 20_000);
  assert.equal(s.groups.length, 5);
  assert.equal(s.groups[0].id, 'hamstrings');
  assert.equal(s.groups[0].tip, 'Romanian Deadlift');
  assert.ok(s.lifts.length > 0 && s.lifts.every(l => l.level >= 0 && l.level <= 5));
  assert.equal(s.last!.at, Math.max(...state.history.map(h => h.finishedAt!)));
});
test('sets, plan, recent workouts and next levels match the log', () => {
  const state = sampleState(NOW), s = widgetSummary(state, catalog, [], NOW);
  const byDate = [...state.history].sort((a, b) => b.finishedAt! - a.finishedAt!);
  assert.deepEqual(s.log.map(l => l.at), byDate.slice(0, 5).map(h => h.finishedAt));
  for (const [i, h] of byDate.slice(0, 5).entries()) assert.equal(s.log[i].sets, h.exercises.flatMap(e => e.sets).length);
  assert.ok(s.sessions.every(([at, , sets]) => sets === state.history.find(h => h.finishedAt === at)!.exercises.flatMap(e => e.sets).length));
  // Chest sets in the last 7 calendar days, counted by hand from the log
  const from = new Date(2026, 11, 24).getTime(), chest = new Set(['bench-press', 'incline-dumbbell-bench-press']);
  const byHand = state.history.flatMap(h => h.exercises).filter(e => chest.has(e.exerciseId)).flatMap(e => e.sets).filter(x => x.completedAt! >= from).length;
  assert.ok(byHand > 0);
  assert.equal(mod.facts(s, NOW).groups.find((g: any) => g.id === 'chest').sets7, byHand);
  const routine = suggestRoutine(state, catalog, NOW)!;
  assert.deepEqual(s.plan.map(p => [p.name, p.sets]), routine.items.map(i => [i.exercise.name, i.sets.length]));
  const rdl = state.history.flatMap(h => h.exercises).filter(e => e.exerciseId === 'romanian-deadlift').at(-1)!.sets[0];
  assert.equal(s.groups[0].top, `${rdl.weight} × ${rdl.reps}`);
  for (const l of s.lifts) if (l.next) assert.match(l.next, /^[1-9]\d* lb to (Beginner|Novice|Intermediate|Advanced|Elite)$/);
  assert.ok(s.lifts.some(l => l.next));
});
test('usual sets per week ignores this week and weeks before the first workout', () => {
  const at = (d: number) => NOW - d * DAY, base = { v: 1, groups: [], lifts: [], last: null };
  const f = mod.facts({ ...base, sessions: [[at(1), 0, 5], [at(7), 0, 20], [at(14), 0, 10]] }, NOW);
  assert.equal(f.weekSets, 5); assert.equal(f.usualSets, 15);
  assert.equal(mod.facts({ ...base, sessions: [[at(1), 0, 5]] }, NOW).usualSets, 0);
});
test('a very long log still fits the database limit', () => {
  const s = widgetSummary(sampleState(NOW, 260), catalog, [], NOW);
  assert.ok(JSON.stringify(s).length < 20_000);
  assert.ok(s.sessions.every(([at]) => at >= NOW - 182 * DAY));
});
test('featured lifts come first; empty account works', () => {
  assert.equal(widgetSummary(sampleState(NOW), catalog, ['squat'], NOW).lifts[0].name, 'Squat');
  const empty = widgetSummary(emptyState(), catalog, [], NOW);
  assert.equal(empty.last, null); assert.deepEqual(empty.sessions, []); assert.equal(empty.groups.length, 5);
});
test('day counts, week and streak come from timestamps', () => {
  const at = (d: number) => NOW - d * DAY;
  const base = { v: 1, groups: [], lifts: [], last: { at: at(1), title: 'x', sets: 1 } };
  // Mon 28 and Tue 29 Dec this week; two in each of the previous 2 weeks; one the week before that.
  const f = mod.facts({ ...base, sessions: [[at(1), 1], [at(2), 0], [at(5), 0], [at(7), 0], [at(12), 0], [at(14), 0], [at(20), 0]] }, NOW);
  assert.equal(f.thisWeek, 2); assert.equal(f.streak, 3); assert.equal(f.records, 1);
  // The same summary a week later, with no new data
  const later = mod.facts({ ...base, sessions: [[at(1), 1], [at(2), 0]] }, NOW + 7 * DAY);
  assert.equal(later.thisWeek, 0); assert.equal(later.streak, 1);
  assert.equal(mod.facts({ ...base, sessions: [[NOW + DAY, 0]] }, NOW).thisWeek, 0, 'future workouts are ignored');
});
test('look words work in any order and ignore junk', () => {
  assert.deepEqual(mod.parseLook('strength violet light', 'DARK, Calendar'), { style: 'calendar', theme: 'violet', mode: 'dark' });
  assert.deepEqual(mod.parseLook(null, 'banana'), { style: 'next', theme: 'glacier', mode: 'auto' });
});
test('text is readable in every theme, light and dark', () => {
  const lum = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [name, p] of Object.entries<any>(mod.PALETTES)) for (const m of [0, 1]) {
    for (const tone of ['ink', 'sub', 'meta', 'accent']) assert.ok(ratio(p[tone][m], p.bg[m]) >= 4.5, `${name} ${m} ${tone} ${ratio(p[tone][m], p.bg[m]).toFixed(2)}`);
    for (const [ink, on] of [['bg', 'fill'], ['ink', 'soft'], ['meta', 'track'], ['ink', 'tile'], ['meta', 'tile'], ['accent', 'tile']]) assert.ok(ratio(p[ink][m], p[on][m]) >= 4.5, `${name} ${m} ${ink} on ${on} ${ratio(p[ink][m], p[on][m]).toFixed(2)}`);
    p.levels.forEach((l: string[], i: number) => assert.ok(ratio(l[m * 2], l[m * 2 + 1]) >= 4.5, `${name} ${m} level ${i + 1} ${ratio(l[m * 2], l[m * 2 + 1]).toFixed(2)}`));
  }
});

// ---------------------------------------------------------------- the pasted script, in a simulated Scriptable
type Net = { code?: string | null; status?: number; reply?: unknown };
function phone(files = new Map<string, string>()) {
  return {
    files,
    async run(net: Net, o: { family?: string | null; parameter?: string; pick?: number } = {}) {
      const log = { widget: null as any, texts: [] as string[], errors: [] as string[], shown: [] as string[], alert: null as any, sent: null as any, done: false };
      class Stack {
        backgroundColor: any; url?: string; refreshAfterDate?: Date;
        addText(t: string) { log.texts.push(t); return { centerAlignText() {} }; }
        addSpacer() { return {}; } addStack() { return new Stack(); }
        setPadding() {} layoutVertically() {} layoutHorizontally() {} topAlignContent() {} centerAlignContent() {} bottomAlignContent() {}
        async presentSmall() { log.shown.push('small'); } async presentMedium() { log.shown.push('medium'); } async presentLarge() { log.shown.push('large'); }
      }
      class Colour { constructor(public hex: string) {} static dynamic(a: Colour, b: Colour) { return { a, b }; } }
      const Request = class {
        response: any = {}; method = 'GET'; headers: any; body: any; timeoutInterval = 60;
        constructor(public url: string) {}
        async loadString() { if (net.code == null) throw new Error('offline'); this.response = { statusCode: net.status ?? 200 }; return net.code; }
        async loadJSON() { log.sent = { url: this.url, method: this.method, headers: this.headers, body: this.body }; if (net.reply === undefined) throw new Error('offline'); this.response = { statusCode: 200 }; return net.reply; }
      };
      const ctx = vm.createContext({
        ListWidget: Stack, Color: Colour, Size: class {}, Request, Date, console,
        Font: new Proxy({}, { get: (_t, k) => { assert.match(String(k), /^(medium|semibold|bold|heavy)(Rounded)?SystemFont$/); return () => ({}); } }),
        FileManager: { local: () => ({ documentsDirectory: () => '/d', joinPath: (a: string, b: string) => a + '/' + b, fileExists: (p: string) => files.has(p), readString: (p: string) => files.get(p), writeString: (p: string, v: string) => files.set(p, v), remove: (p: string) => files.delete(p) }) },
        Device: { isPad: () => false, screenSize: () => ({ width: 393, height: 852 }) },
        Alert: class { title = ''; message = ''; actions: string[] = []; addAction(a: string) { this.actions.push(a); } addCancelAction() {} async presentAlert() { log.alert = this; return o.pick ?? -1; } },
        Script: { setWidget: (w: any) => { log.widget = w; }, complete: () => { log.done = true; } },
        config: { runsInApp: o.family === null, widgetFamily: o.family ?? 'medium' }, args: { widgetParameter: o.parameter ?? null },
        logError: (e: any) => log.errors.push(String(e)),
      });
      const script = loader.replace('__WOUT__', JSON.stringify({ code: 'https://x/widget.min.js', api: 'https://db/rpc/wout_widget', key: 'pk', link: 'a'.repeat(64), url: 'https://x/#/workout' }));
      await vm.runInContext(`(async () => {${script}\n})()`, ctx);
      assert.ok(log.done, 'the script finishes');
      return log;
    },
  };
}
const summary: WidgetSummary = widgetSummary(sampleState(Date.now()), catalog, [], Date.now());
const reply = { look: 'next glacier auto', summary };
const families = ['small', 'medium', 'large', 'accessoryRectangular', 'accessoryCircular', 'accessoryInline'];

test('every style, theme and size draws without an error', async () => {
  for (const family of families) for (const style of mod.STYLES) for (const theme of mod.THEMES) {
    const r = await phone().run({ code, reply }, { family, parameter: `${style} ${theme}` });
    assert.deepEqual(r.errors, []); assert.ok(r.widget && r.texts.length, `${family} ${style}`);
    assert.ok(!r.texts.some(t => /undefined|null|NaN/.test(t)), r.texts.join('|'));
  }
});
test('new accounts and accounts with no ranked lifts draw too', async () => {
  const empty = widgetSummary(emptyState(), catalog, [], Date.now());
  const unranked = widgetSummary({ ...sampleState(Date.now()), bodyweights: [], profile: { sex: 'male', bodyweight: null } }, catalog, [], Date.now());
  assert.equal(unranked.lifts.length, 0);
  for (const s of [empty, unranked]) for (const family of families) for (const style of mod.STYLES) {
    const r = await phone().run({ code, reply: { look: '', summary: s } }, { family, parameter: style });
    assert.deepEqual(r.errors, []); assert.ok(!r.texts.some(t => /undefined|null|NaN/.test(t)), r.texts.join('|'));
  }
});
test('a summary saved by the previous app version still draws', async () => {
  const old = JSON.parse(JSON.stringify(summary));
  delete old.log; delete old.plan; old.lifts.length = 6;
  old.sessions = old.sessions.map((x: number[]) => x.slice(0, 2));
  for (const g of old.groups) { delete g.top; delete g.recent; }
  for (const l of old.lifts) { delete l.short; delete l.next; }
  for (const family of families) for (const style of mod.STYLES) {
    const r = await phone().run({ code, reply: { look: '', summary: old } }, { family, parameter: style });
    assert.deepEqual(r.errors, []); assert.ok(!r.texts.some(t => /undefined|null|NaN/.test(t)), r.texts.join('|'));
  }
});
test('sends only the link and public key, opens Wout, and asks for a refresh within 30 minutes', async () => {
  const r = await phone().run({ code, reply });
  assert.equal(r.sent.method, 'POST'); assert.deepEqual(JSON.parse(r.sent.body), { p_token: 'a'.repeat(64) }); assert.equal(r.sent.headers.apikey, 'pk');
  assert.equal(r.widget.url, 'https://x/#/workout');
  const wait = r.widget.refreshAfterDate - Date.now(); assert.ok(wait > 0 && wait <= 30 * 60_000);
});
test('style comes from Wout, and the Parameter box wins', async () => {
  assert.ok((await phone().run({ code, reply: { look: 'calendar', summary } }, { family: 'small' })).texts.includes('Last 4 weeks'));
  assert.ok((await phone().run({ code, reply: { look: 'calendar', summary } }, { family: 'small', parameter: 'next' })).texts.includes('Next up'));
});
test('offline: keeps the last design and data', async () => {
  const p = phone();
  await p.run({ code, reply });
  const r = await p.run({ code: null });
  assert.ok(r.texts.includes('Next up'));
});
test('a broken update falls back to the last design that worked', async () => {
  const p = phone();
  await p.run({ code, reply });
  for (const bad of ['const WoutWidget = (() => { throw new Error("oops") })();', 'syntax error WoutWidget (']) assert.ok((await p.run({ code: bad, reply })).texts.includes('Next up'));
  assert.ok((await p.run({ code: '<html>404 WoutWidget</html>', status: 404, reply })).texts.includes('Next up'));
  assert.equal([...p.files.values()].filter(v => v === code).length, 1, 'the good copy is kept');
});
test('turned off in Wout: says so and forgets the saved data', async () => {
  const p = phone();
  await p.run({ code, reply });
  const r = await p.run({ code, reply: null });
  assert.match(r.texts.join(), /widget is off/);
  assert.ok(![...p.files.keys()].some(k => k.endsWith('.json')));
});
test('first run with no connection says so', async () => {
  assert.match((await phone().run({ code: null })).texts.join(), /Can't reach Wout/);
  assert.match((await phone().run({ code })).texts.join(), /Can’t reach Wout/);
});
test('running it in Scriptable confirms setup and previews', async () => {
  const r = await phone().run({ code, reply }, { family: null, pick: 1 });
  assert.equal(r.alert.title, 'Wout widget is ready'); assert.deepEqual(r.shown, ['medium']); assert.equal(r.widget, null);
});
