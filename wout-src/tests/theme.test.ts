// Theme migration: new devices get Glacier, existing users keep their look.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveTheme } from '../src/lib/theme.ts';

const store = (entries: Record<string, string>) => {
  const keys = Object.keys(entries);
  return { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => entries[k] ?? null };
};

test('a brand-new device gets Glacier', () => {
  assert.equal(resolveTheme(store({})), 'glacier');
  assert.equal(resolveTheme(store({ 'unrelated-site-key': '1' })), 'glacier');
});

test('a saved theme always wins', () => {
  for (const t of ['glacier', 'violet', 'expressive'] as const)
    assert.equal(resolveTheme(store({ 'wout-theme': t, 'wout-style': 'bento', 'wout-rest': '90' })), t);
});

test('the old Bento switch maps to Violet, the old default to Expressive', () => {
  assert.equal(resolveTheme(store({ 'wout-style': 'bento' })), 'violet');
  assert.equal(resolveTheme(store({ 'wout-style': 'expressive' })), 'expressive');
});

test('anyone who already used the app keeps Expressive', () => {
  assert.equal(resolveTheme(store({ 'wout-rest': '90' })), 'expressive');
  assert.equal(resolveTheme(store({ 'set-pending-abc': '{}' })), 'expressive');
  assert.equal(resolveTheme(store({ 'sb-hjwbnrbhipfmzfpvdyhe-auth-token': '{}' })), 'expressive');
});

test('an invalid saved value is ignored', () => {
  assert.equal(resolveTheme(store({ 'wout-theme': 'clay' })), 'glacier');
  assert.equal(resolveTheme(store({ 'wout-theme': 'clay', 'wout-bw-unit': 'kg' })), 'expressive');
});
