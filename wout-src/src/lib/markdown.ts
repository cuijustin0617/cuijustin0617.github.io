/**
 * Small Markdown parser for AI answers. Produces a tree that React renders as elements, so model
 * output is never injected as HTML. Supports headings, paragraphs, bold/italic/strike, inline code,
 * fenced code, nested bullet and numbered lists, task items, block quotes, tables, rules and
 * https/mailto links.
 */
export type Inline =
  | { t: 'text'; v: string }
  | { t: 'b' | 'i' | 's'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'a'; href: string; c: Inline[] }
  | { t: 'br' };
export type ListItem = { c: Block[]; checked?: boolean };
export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3 | 4; c: Inline[] }
  | { t: 'ul'; items: ListItem[] }
  | { t: 'ol'; start: number; items: ListItem[] }
  | { t: 'pre'; lang: string; v: string }
  | { t: 'quote'; c: Block[] }
  | { t: 'hr' }
  | { t: 'table'; align: ('left' | 'right' | 'center' | null)[]; head: Inline[][]; rows: Inline[][][] };

const safeHref = (href: string) => (/^(https?:\/\/|mailto:)/i.test(href.trim()) ? href.trim() : null);

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => { if (text) { out.push({ t: 'text', v: text }); text = ''; } };
  let i = 0;
  while (i < src.length) {
    const ch = src[i], rest = src.slice(i);
    if (ch === '\\' && i + 1 < src.length && /[\\`*_~[\]()#>|!-]/.test(src[i + 1])) { text += src[i + 1]; i += 2; continue; }
    if (ch === '\n') { flush(); out.push({ t: 'br' }); i++; continue; }
    if (ch === '`') {
      const m = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(rest);
      if (m) { flush(); out.push({ t: 'code', v: m[2].replace(/^ (.*) $/, '$1') }); i += m[0].length; continue; }
    }
    if (ch === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(rest);
      if (m) {
        const href = safeHref(m[2]);
        flush();
        if (href) out.push({ t: 'a', href, c: parseInline(m[1]) }); else out.push(...parseInline(m[1]));
        i += m[0].length; continue;
      }
    }
    if (rest.startsWith('~~')) {
      const end = rest.indexOf('~~', 2);
      if (end > 2) { flush(); out.push({ t: 's', c: parseInline(rest.slice(2, end)) }); i += end + 2; continue; }
    }
    if (rest.startsWith('**') || rest.startsWith('__')) {
      const d = rest.slice(0, 2), end = rest.indexOf(d, 2);
      const okOpen = d === '**' || !/\w/.test(src[i - 1] ?? '');
      if (end > 2 && okOpen && rest[2] !== ' ') { flush(); out.push({ t: 'b', c: parseInline(rest.slice(2, end)) }); i += end + 2; continue; }
    }
    if ((ch === '*' || ch === '_') && rest[1] !== ' ' && rest[1] !== ch) {
      const okOpen = ch === '*' || !/\w/.test(src[i - 1] ?? '');
      let end = -1;
      for (let k = 1; k < rest.length; k++) {
        if (rest[k] === ch && rest[k - 1] !== ' ' && rest[k + 1] !== ch && (ch === '*' || !/\w/.test(rest[k + 1] ?? ''))) { end = k; break; }
      }
      if (okOpen && end > 1) { flush(); out.push({ t: 'i', c: parseInline(rest.slice(1, end)) }); i += end + 1; continue; }
    }
    text += ch; i++;
  }
  flush();
  return out;
}

const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const splitRow = (line: string) => {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = []; let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
};
const isDivider = (line: string) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line) && line.includes('-');

export function parseMarkdown(src: string): Block[] {
  return parseBlocks(src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));
}

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    // Fenced code
    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      blocks.push({ t: 'pre', lang: fence[2], v: body.join('\n') });
      continue;
    }
    const h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) { blocks.push({ t: 'h', level: Math.min(4, h[1].length) as 1 | 2 | 3 | 4, c: parseInline(h[2]) }); i++; continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { blocks.push({ t: 'hr' }); i++; continue; }
    if (/^\s{0,3}>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
      blocks.push({ t: 'quote', c: parseBlocks(body) });
      continue;
    }
    // Table: header row, divider row, body rows
    if (line.includes('|') && i + 1 < lines.length && isDivider(lines[i + 1])) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map(c => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : null));
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        const cells = splitRow(lines[i++]);
        rows.push(head.map((_, k) => parseInline(cells[k] ?? '')));
      }
      blocks.push({ t: 'table', align: head.map((_, k) => align[k] ?? null), head: head.map(parseInline), rows });
      continue;
    }
    const lm = LIST.exec(line);
    if (lm) { const r = parseList(lines, i); blocks.push(r.block); i = r.next; continue; }
    // Paragraph: until a blank line or another block starts
    const para: string[] = [lines[i++].trim()];
    while (i < lines.length && lines[i].trim() && !LIST.exec(lines[i]) && !/^\s*(```|~~~)/.test(lines[i]) && !/^\s{0,3}(#{1,6}\s|>)/.test(lines[i])
      && !/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && isDivider(lines[i + 1]))) {
      para.push(lines[i++].trim());
    }
    blocks.push({ t: 'p', c: parseInline(para.join('\n')) });
  }
  return blocks;
}

const indentOf = (l: string) => l.search(/\S/);

function parseList(lines: string[], start: number): { block: Block; next: number } {
  const first = LIST.exec(lines[start])!;
  const base = first[1].length;
  const ordered = /\d/.test(first[2]);
  const sameKind = (l: string | undefined) => { const m = l === undefined ? null : LIST.exec(l); return !!m && m[1].length === base && /\d/.test(m[2]) === ordered; };
  const nextNonBlank = (j: number) => { while (j < lines.length && !lines[j].trim()) j++; return j; };
  const items: ListItem[] = [];
  let i = start;
  while (i < lines.length && sameKind(lines[i])) {
    const m = LIST.exec(lines[i])!;
    let head = m[3];
    let checked: boolean | undefined;
    const task = /^\[( |x|X)\]\s+(.*)$/.exec(head);
    if (task) { checked = task[1] !== ' '; head = task[2]; }
    i++;
    // Continuation: lines indented deeper than the marker, blank lines inside the item included.
    const body: string[] = [];
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) {
        const j = nextNonBlank(i);
        if (j < lines.length && indentOf(lines[j]) > base) { while (i < j) body.push(lines[i++]); continue; }
        break;
      }
      if (indentOf(l) <= base) break;
      body.push(l); i++;
    }
    const cut = Math.min(...body.filter(l => l.trim()).map(indentOf), Infinity);
    const inner = body.map(l => (Number.isFinite(cut) ? l.slice(Math.min(cut, indentOf(l) < 0 ? l.length : indentOf(l))) : l));
    const c = parseBlocks([head, ...inner]);
    items.push(checked === undefined ? { c } : { c, checked });
    // Blank lines between items keep the list going when the next item is the same kind.
    if (i < lines.length && !lines[i].trim()) { const j = nextNonBlank(i); if (sameKind(lines[j])) i = j; else break; }
  }
  return { block: ordered ? { t: 'ol', start: parseInt(first[2], 10) || 1, items } : { t: 'ul', items }, next: i };
}

/** Plain text of an answer (for copying). */
export const markdownToText = (src: string) => src.replace(/\*\*|__|~~|`/g, '').replace(/^\s{0,3}#{1,6}\s+/gm, '').trim();
