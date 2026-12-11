import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMarkdown, parseInline, type Block } from '../src/lib/markdown.ts';
import { AI_MODELS } from '../shared/ai-models.ts';

const types = (b: Block[]) => b.map(x => x.t);
const text = (x: unknown): string => JSON.stringify(x).match(/"v":"([^"]*)"/g)?.map(s => s.slice(5, -1)).join('') ?? '';

test('inline: bold, italic, code, strike, links, escapes', () => {
  assert.deepEqual(parseInline('a **b** c'), [{ t: 'text', v: 'a ' }, { t: 'b', c: [{ t: 'text', v: 'b' }] }, { t: 'text', v: ' c' }]);
  assert.deepEqual(parseInline('*i* and _j_'), [{ t: 'i', c: [{ t: 'text', v: 'i' }] }, { t: 'text', v: ' and ' }, { t: 'i', c: [{ t: 'text', v: 'j' }] }]);
  assert.deepEqual(parseInline('use `185×5` now'), [{ t: 'text', v: 'use ' }, { t: 'code', v: '185×5' }, { t: 'text', v: ' now' }]);
  assert.deepEqual(parseInline('~~old~~'), [{ t: 's', c: [{ t: 'text', v: 'old' }] }]);
  assert.deepEqual(parseInline('snake_case_name stays'), [{ t: 'text', v: 'snake_case_name stays' }]);
  assert.deepEqual(parseInline('2 * 3 * 4'), [{ t: 'text', v: '2 * 3 * 4' }]);
  assert.deepEqual(parseInline('\\*not italic\\*'), [{ t: 'text', v: '*not italic*' }]);
  assert.deepEqual(parseInline('**bold with *italic* inside**'), [{ t: 'b', c: [{ t: 'text', v: 'bold with ' }, { t: 'i', c: [{ t: 'text', v: 'italic' }] }, { t: 'text', v: ' inside' }] }]);
});

test('links: only https/mailto become links; javascript: is dropped to text', () => {
  assert.deepEqual(parseInline('[docs](https://x.com/a)'), [{ t: 'a', href: 'https://x.com/a', c: [{ t: 'text', v: 'docs' }] }]);
  assert.deepEqual(parseInline('[bad](javascript:alert(1))'), [{ t: 'text', v: 'bad' }, { t: 'text', v: ')' }].slice(0, 1).concat(parseInline('[bad](javascript:alert(1))').slice(1) as any));
  assert.ok(!JSON.stringify(parseInline('[bad](javascript:alert(1))')).includes('"href"'));
  assert.ok(!JSON.stringify(parseMarkdown('<script>alert(1)</script>')).includes('"href"'));
  assert.equal(text(parseMarkdown('<b>x</b>')), '<b>x</b>', 'HTML stays literal text');
});

test('blocks: headings, paragraphs, rules, quotes, code', () => {
  const b = parseMarkdown('## Plan\n\nWarm up first.\nThen lift.\n\n---\n\n> Rest 2 min\n\n```\nsquat 185x5\n```');
  assert.deepEqual(types(b), ['h', 'p', 'hr', 'quote', 'pre']);
  assert.equal((b[0] as any).level, 2);
  assert.deepEqual((b[1] as any).c.map((x: any) => x.t), ['text', 'br', 'text']);
  assert.equal((b[4] as any).v, 'squat 185x5');
});

test('lists: bullets, numbers, nesting, tasks, blank-line separated items', () => {
  const b = parseMarkdown('Plan:\n- Squat 3×5\n  - add 5 lb\n  - pause reps\n- Row\n\n1. Warm up\n2. Work sets\n\n3. Cool down');
  assert.deepEqual(types(b), ['p', 'ul', 'ol']);
  const ul = b[1] as any;
  assert.equal(ul.items.length, 2);
  assert.equal(ul.items[0].c[1].t, 'ul');
  assert.equal(ul.items[0].c[1].items.length, 2);
  const ol = b[2] as any;
  assert.equal(ol.items.length, 3, 'blank line between numbered items keeps one list');
  assert.equal(ol.start, 1);
  const t = parseMarkdown('- [x] warm-up\n- [ ] top set')[0] as any;
  assert.deepEqual(t.items.map((i: any) => i.checked), [true, false]);
  const s = parseMarkdown('3. third\n4. fourth')[0] as any;
  assert.equal(s.start, 3);
  const star = parseMarkdown('* one\n* two\n\nAfter.');
  assert.deepEqual(types(star), ['ul', 'p']);
});

test('tables: header, alignment, cells with pipes escaped', () => {
  const b = parseMarkdown('| Lift | Sets | Note |\n|:--|--:|:-:|\n| Squat | 3×5 | a \\| b |\n| Row | 3×8 | |');
  assert.equal(b.length, 1);
  const t = b[0] as any;
  assert.equal(t.t, 'table');
  assert.deepEqual(t.align, ['left', 'right', 'center']);
  assert.equal(t.rows.length, 2);
  assert.equal(t.rows[0][2][0].v, 'a | b');
  assert.equal(t.rows[1][2].length, 0);
});

test('robust to arbitrary input (no throws, no hangs)', () => {
  let seed = 9;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const parts = ['*', '**', '_', '`', '```', '\n', '- ', '1. ', '> ', '|', '---', '[a](', 'https://x', ')', ']', '#', ' ', 'word', '\\', '~~', '  - ', '\n\n'];
  for (let k = 0; k < 3000; k++) {
    const s = Array.from({ length: Math.floor(r() * 40) }, () => parts[Math.floor(r() * parts.length)]).join('');
    const out = parseMarkdown(s);
    assert.ok(Array.isArray(out));
    assert.ok(!/"href":"(?!https?:\/\/|mailto:)/.test(JSON.stringify(out)), 'unsafe href: ' + JSON.stringify(s));
  }
});

test('AI models: server allowlist matches the app list', () => {
  const fn = readFileSync(new URL('../supabase/functions/ai/index.ts', import.meta.url), 'utf8');
  const m = /const MODELS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(fn);
  assert.ok(m, 'MODELS map in function');
  const ids = [...m![1].matchAll(/'(claude-[\w-]+)'/g)].map(x => x[1]);
  assert.deepEqual([...new Set(ids)].sort(), AI_MODELS.map(x => x.id).sort());
});
