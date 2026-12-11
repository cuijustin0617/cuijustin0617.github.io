import { Fragment, type ReactNode } from 'react';
import { parseMarkdown, type Block, type Inline } from '../lib/markdown.ts';

function inlines(nodes: Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text': return <Fragment key={i}>{n.v}</Fragment>;
      case 'br': return <br key={i} />;
      case 'b': return <strong key={i}>{inlines(n.c)}</strong>;
      case 'i': return <em key={i}>{inlines(n.c)}</em>;
      case 's': return <del key={i}>{inlines(n.c)}</del>;
      case 'code': return <code key={i}>{n.v}</code>;
      case 'a': return <a key={i} href={n.href} target="_blank" rel="noopener noreferrer nofollow">{inlines(n.c)}</a>;
    }
  });
}

function blocks(list: Block[], tight = false): ReactNode[] {
  return list.map((b, i) => {
    switch (b.t) {
      case 'p': return tight ? <Fragment key={i}>{inlines(b.c)}</Fragment> : <p key={i}>{inlines(b.c)}</p>;
      case 'h': { const H = (`h${b.level + 2 > 6 ? 6 : b.level + 2}`) as 'h3'; return <H key={i} className={'md-h md-h' + b.level}>{inlines(b.c)}</H>; }
      case 'hr': return <hr key={i} />;
      case 'pre': return <pre key={i}><code>{b.v}</code></pre>;
      case 'quote': return <blockquote key={i}>{blocks(b.c)}</blockquote>;
      case 'ul': case 'ol': {
        const L = b.t;
        return (
          <L key={i} {...(b.t === 'ol' && b.start !== 1 ? { start: b.start } : {})} className={b.items.some(it => it.checked !== undefined) ? 'md-tasks' : undefined}>
            {b.items.map((it, k) => (
              <li key={k} className={it.checked === undefined ? undefined : it.checked ? 'done' : 'todo'}>
                {it.checked !== undefined && <span className="md-check" aria-label={it.checked ? 'Done' : 'To do'}>{it.checked ? '✓' : ''}</span>}
                {it.c.length === 1 ? blocks(it.c, true) : <>{blocks([it.c[0]], true)}{blocks(it.c.slice(1))}</>}
              </li>
            ))}
          </L>
        );
      }
      case 'table': return (
        <div key={i} className="md-table-wrap">
          <table>
            <thead><tr>{b.head.map((c, k) => <th key={k} style={b.align[k] ? { textAlign: b.align[k]! } : undefined}>{inlines(c)}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} style={b.align[j] ? { textAlign: b.align[j]! } : undefined}>{inlines(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    }
  });
}

/** Renders Markdown from the AI as React elements (never raw HTML). */
export function Markdown({ text }: { text: string }) {
  return <div className="md">{blocks(parseMarkdown(text))}</div>;
}
