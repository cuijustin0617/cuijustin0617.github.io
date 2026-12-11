// Coach history window, defaults + per-chat settings, saved chats, and the strength grid's muscle-group boxes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../shared/catalog.ts';
import { coachMessages, trainingBrief } from '../shared/ai-context.ts';
import { emptyState, type Session, type WorkoutState } from '../shared/workout.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9, 18);
const session = (id: string, daysAgo: number, ex = 'squat', w = 135): Session => ({
  id, name: 'x', startedAt: NOW - daysAgo * DAY, finishedAt: NOW - daysAgo * DAY + 3_600_000,
  exercises: [{ id: id + 'e', exerciseId: ex, sets: [{ id: id + 's', weight: w, reps: 5, done: true }] }],
});
const state = (days: number[]): WorkoutState => ({ ...emptyState(), profile: { ...emptyState().profile, bodyweight: 180 }, history: days.map((d, i) => session('w' + i, d, 'squat', 100 + i * 5)) });

// In-memory localStorage with an optional size limit, so quota handling can be tested.
class MemStorage { m = new Map<string, string>(); limit = Infinity;
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { if (v.length > this.limit) throw new Error('QuotaExceededError'); this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); } clear() { this.m.clear(); } }
const mem = new MemStorage();
(globalThis as any).localStorage = mem;
(globalThis as any).window = globalThis;
const store = await import('../src/lib/coach-store.ts');

test('history window: only workouts inside it, newest first, with counts', () => {
  const s = state([1, 5, 13, 20, 40, 100, 300]);
  const two = trainingBrief(s, catalog, NOW, { days: 14 });
  assert.match(two, /last 14 days.*: 3 total.*4 older workouts outside the window/);
  assert.equal((two.match(/^- \d/gm) ?? []).length, 3);
  const month = trainingBrief(s, catalog, NOW, { days: 30 });
  assert.match(month, /: 4 total/);
  const all = trainingBrief(s, catalog, NOW, { days: null });
  assert.match(all, /all history.*: 7 total\./);
  assert.doesNotMatch(all, /outside the window/);
  // Newest first
  const dates = [...all.matchAll(/^- (\d{4}-\d\d-\d\d)/gm)].map(m => m[1]);
  assert.equal(dates.length, 7);
  assert.deepEqual(dates, [...dates].sort().reverse(), 'newest first');
  assert.ok(all.indexOf('100×5') < all.indexOf('130×5'), 'newest workout listed first');
});

test('history window: empty window says so; future workouts never sent', () => {
  const s = state([40, -3]);
  const t = trainingBrief(s, catalog, NOW, { days: 14 });
  assert.match(t, /no workouts in this window/);
  assert.doesNotMatch(trainingBrief(s, catalog, NOW, { days: null }), /105×5/, 'future-dated workout leaked');
});

test('history window: oldest workouts dropped to fit the budget, with a note', () => {
  const s = state(Array.from({ length: 400 }, (_, i) => i + 1));
  const t = trainingBrief(s, catalog, NOW, { days: null, maxChars: 4000 });
  assert.ok(t.length <= 4000 + 400, 'stays near the budget: ' + t.length);
  const m = t.match(/400 total, (\d+) oldest left out to fit/);
  assert.ok(m && Number(m[1]) > 200, 'notes how many were left out');
  assert.equal((t.match(/^- \d{4}/gm) ?? []).length, 400 - Number(m![1]), 'kept + left out = total');
  assert.match(t, /^- 2026-12-08/m, 'keeps the newest');
});

test('coachMessages: data once, then the conversation; search note only with search', () => {
  const s = state([1, 2]);
  const turns = [{ role: 'user' as const, content: 'Q1' }, { role: 'assistant' as const, content: 'A1' }, { role: 'user' as const, content: 'Q2' }];
  const m = coachMessages(s, catalog, turns, { now: NOW, days: 30, search: true });
  assert.deepEqual(m.map(x => x.role), ['system', 'user', 'assistant', 'user']);
  assert.match(m[0].content, /search the web/);
  assert.match(m[1].content, /Workouts \(last 30 days/); assert.match(m[1].content, /Question: Q1$/);
  assert.equal(m[2].content, 'A1'); assert.equal(m[3].content, 'Q2');
  assert.doesNotMatch(coachMessages(s, catalog, turns, { now: NOW, days: 30, search: false })[0].content, /search the web/);
  assert.equal(m.filter(x => /Workouts \(/.test(x.content)).length, 1, 'workout data sent once');
});

test('coach defaults: factory values, persistence, junk ignored', () => {
  mem.clear(); store.forgetCoachCache();
  assert.deepEqual(store.getCoachDefaults(), { model: 'claude-opus-5-5', history: '1m', search: true });
  store.setCoachDefaults({ history: 'all' });
  store.setCoachDefaults({ search: false, model: 'claude-haiku-5-5' });
  assert.deepEqual(store.getCoachDefaults(), { model: 'claude-haiku-5-5', history: 'all', search: false });
  store.forgetCoachCache();
  assert.deepEqual(store.getCoachDefaults(), { model: 'claude-haiku-5-5', history: 'all', search: false }, 'read back from storage');
  store.setCoachDefaults({ model: 'gpt-9' as any, history: 'forever' as any });
  assert.deepEqual(store.getCoachDefaults(), { model: 'claude-haiku-5-5', history: 'all', search: false }, 'invalid values ignored');
  mem.setItem('wout-coach-settings', '{broken'); store.forgetCoachCache();
  assert.deepEqual(store.getCoachDefaults(), store.FACTORY_SETTINGS);
  assert.equal(store.windowDays('all'), null); assert.equal(store.windowDays('2w'), 14);
  assert.equal(store.settingsSummary({ model: 'claude-fable-5-2', history: 'all', search: true }), 'Fable 5.2 · All · Web');
  assert.equal(store.settingsSummary({ model: 'claude-opus-5-5', history: '1m', search: false }, false), 'Opus 5.5 · 1 month');
});

test('coach defaults: migrate the old global settings and model preference', () => {
  mem.clear(); store.forgetCoachCache();
  mem.setItem('wout-coach-settings', JSON.stringify({ history: '3m', search: false }));
  mem.setItem('wout-ai-model', 'claude-sonnet-5-5');
  assert.deepEqual(store.getCoachDefaults(), { model: 'claude-sonnet-5-5', history: '3m', search: false }, 'old settings + old model become the defaults');
  store.setCoachDefaults({ history: '6m' });
  assert.deepEqual(JSON.parse(mem.getItem('wout-coach-settings')!), { model: 'claude-sonnet-5-5', history: '6m', search: false }, 'saved in the new shape');
  store.setCoachDefaults({ model: 'claude-opus-5-5' }); store.forgetCoachCache();
  assert.equal(store.getCoachDefaults().model, 'claude-opus-5-5', 'new model wins over the legacy key');
  mem.clear(); store.forgetCoachCache();
  mem.setItem('wout-ai-model', 'not-a-model');
  assert.deepEqual(store.getCoachDefaults(), store.FACTORY_SETTINGS, 'bad legacy model ignored');
});

test('per-chat settings: saved with the chat, old chats use defaults, junk cleaned, edits stay in place', () => {
  mem.clear(); store.forgetCoachCache();
  const turns = [{ role: 'user' as const, content: 'q' }];
  mem.setItem('wout-coach-chats:p', JSON.stringify([
    { id: 'old', title: 'old', createdAt: 1, updatedAt: 3, turns },
    { id: 'own', title: 'own', createdAt: 1, updatedAt: 2, turns, settings: { model: 'claude-fable-5-2', history: 'all', search: false } },
    { id: 'junk', title: 'junk', createdAt: 1, updatedAt: 1, turns, settings: { model: 'evil', history: 7, search: 'yes' } },
    { id: 'str', title: 'str', createdAt: 1, updatedAt: 0, turns, settings: 'x' },
  ]));
  const list = store.listChats('p');
  assert.deepEqual(list.map(c => c.id), ['old', 'own', 'junk', 'str'], 'chats with bad settings are kept');
  const defaults = { model: 'claude-sonnet-5-5' as const, history: '2w' as const, search: true };
  assert.equal(list[0].settings, undefined);
  assert.deepEqual(store.chatSettings(list[0], defaults), defaults, 'old chat without settings uses the defaults');
  assert.deepEqual(store.chatSettings(list[1], defaults), { model: 'claude-fable-5-2', history: 'all', search: false }, 'chat keeps its own settings');
  assert.deepEqual(list[2].settings, store.FACTORY_SETTINGS, 'tampered fields fall back');
  assert.equal(list[3].settings, undefined, 'non-object settings dropped');

  // Changing one chat's settings doesn't touch the defaults or the order.
  store.setCoachDefaults(defaults);
  store.setChatSettings('p', 'junk', { model: 'claude-haiku-5-5', history: '6m', search: true });
  assert.deepEqual(store.listChats('p').map(c => c.id), ['old', 'own', 'junk', 'str']);
  assert.deepEqual(store.listChats('p')[2].settings, { model: 'claude-haiku-5-5', history: '6m', search: true });
  assert.deepEqual(store.getCoachDefaults(), defaults);
  store.forgetCoachCache();
  assert.equal(store.listChats('p')[2].settings!.model, 'claude-haiku-5-5', 'persisted');
  store.setChatSettings('p', 'missing', defaults);
  assert.equal(store.listChats('p').length, 4, 'unknown chat: no-op');

  // Saving a chat with settings round-trips; changing the defaults later doesn't change it.
  store.saveChat('p', { id: 'new', title: 'n', createdAt: 9, updatedAt: 9, turns, settings: { model: 'claude-opus-5-5', history: '1m', search: true } });
  store.setCoachDefaults({ model: 'claude-fable-5-2' }); store.forgetCoachCache();
  assert.deepEqual(store.chatSettings(store.listChats('p')[0]), { model: 'claude-opus-5-5', history: '1m', search: true });
  assert.equal(store.chatSettings(store.listChats('p')[1]).model, 'claude-fable-5-2', 'old chat follows the new default');
  assert.ok(store.sameSettings(store.FACTORY_SETTINGS, { ...store.FACTORY_SETTINGS }));
  assert.ok(!store.sameSettings(store.FACTORY_SETTINGS, { ...store.FACTORY_SETTINGS, search: false }));
});

test('chats: corrupted or tampered storage is ignored, valid chats kept', () => {
  mem.setItem('wout-coach-chats:junk', JSON.stringify([{ id: 1 }, null, 'x', { id: 'ok', title: 't', createdAt: 1, updatedAt: 1, turns: [{ role: 'user', content: 'q' }] }, { id: 'bad', title: 't', createdAt: 1, updatedAt: 1, turns: [{ role: 'system', content: 'evil' }] }]));
  assert.deepEqual(store.listChats('junk').map(c => c.id), ['ok']);
  mem.setItem('wout-coach-chats:broken', '{not json');
  assert.deepEqual(store.listChats('broken'), []);
});

test('chats: save, update in place, newest first, per account, delete, clear', () => {
  mem.clear(); store.forgetCoachCache();
  const chat = (id: string, at: number, q = 'How is my squat?') => ({ id, title: store.chatTitle(q), createdAt: at, updatedAt: at, turns: [{ role: 'user' as const, content: q }] });
  store.saveChat('u1', chat('a', 1)); store.saveChat('u1', chat('b', 2)); store.saveChat('u2', chat('c', 3));
  assert.deepEqual(store.listChats('u1').map(c => c.id), ['b', 'a']);
  assert.deepEqual(store.listChats('u2').map(c => c.id), ['c'], 'other account sees only its chats');
  store.saveChat('u1', { ...chat('a', 1), updatedAt: 5, turns: [{ role: 'user', content: 'x' }, { role: 'assistant', content: 'y', sources: [{ url: 'https://a.b', title: 't' }], searches: 1 }] });
  assert.deepEqual(store.listChats('u1').map(c => c.id), ['a', 'b'], 'updated chat moves to the top, no duplicate');
  assert.equal(store.listChats('u1')[0].turns[1].sources![0].url, 'https://a.b');
  store.deleteChat('u1', 'a'); assert.deepEqual(store.listChats('u1').map(c => c.id), ['b']);
  store.clearChats('u1'); assert.deepEqual(store.listChats('u1'), []); assert.equal(store.listChats('u2').length, 1);
  assert.equal(store.chatTitle('a'.repeat(100)).length, 58); assert.equal(store.chatTitle('  hi \n there '), 'hi there');
});

test('chats: capped at MAX_CHATS and survive a full storage quota', () => {
  mem.clear(); store.forgetCoachCache();
  for (let i = 0; i < store.MAX_CHATS + 15; i++) store.saveChat('cap', { id: 'k' + i, title: 't', createdAt: i, updatedAt: i, turns: [{ role: 'user', content: 'q'.repeat(50) }] });
  const list = store.listChats('cap');
  assert.equal(list.length, store.MAX_CHATS); assert.equal(list[0].id, 'k' + (store.MAX_CHATS + 14), 'newest kept');
  mem.limit = 2000; // storage nearly full: oldest chats are dropped so the new one still saves
  store.saveChat('cap', { id: 'new', title: 't', createdAt: 999, updatedAt: 999, turns: [{ role: 'user', content: 'fresh' }] });
  const after = JSON.parse(mem.getItem('wout-coach-chats:cap')!);
  assert.equal(after[0].id, 'new'); assert.ok(JSON.stringify(after).length <= 2000);
  mem.limit = Infinity;
});
