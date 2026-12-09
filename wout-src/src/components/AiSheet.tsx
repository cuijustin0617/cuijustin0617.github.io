import { useRef, useState } from 'react';
import type { ChatMessage } from '../../shared/ai-context.ts';
import { asPrompt } from '../../shared/ai-context.ts';
import { aiEnabled, askAI } from '../lib/ai.ts';
import { Sheet } from './Sheet.tsx';
import { Icon } from './Icon.tsx';

/**
 * Ask the coach about something on screen. With the AI endpoint connected it answers in-app;
 * otherwise it copies a ready-made prompt to paste into any chat assistant.
 */
export function AiSheet({ title, suggestions, build, onClose }: {
  title: string;
  suggestions: string[];
  build: (question: string) => ChatMessage[];
  onClose: () => void;
}) {
  const [question, setQuestion] = useState(suggestions[0] ?? '');
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const enabled = aiEnabled();

  const ask = async () => {
    if (!question.trim()) return;
    abort.current?.abort();
    const ctl = new AbortController(); abort.current = ctl;
    setBusy(true); setError(null); setAnswer(null);
    try { setAnswer(await askAI(build(question.trim()), ctl.signal)); }
    catch (e) { if ((e as Error).name !== 'AbortError') setError((e as Error).message); }
    finally { if (abort.current === ctl) setBusy(false); }
  };
  const copy = async () => {
    const text = asPrompt(build(question.trim() || suggestions[0] || ''));
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setError('Could not copy. Your browser blocked clipboard access.'); }
  };

  return (
    <Sheet title={title} onClose={() => { abort.current?.abort(); onClose(); }}>
      <div className="chip-wrap" role="group" aria-label="Suggested questions">
        {suggestions.map(s => <button key={s} className={'chip' + (s === question ? ' selected' : '')} aria-pressed={s === question} onClick={() => setQuestion(s)}>{s}</button>)}
      </div>
      <textarea className="note-input" rows={2} value={question} maxLength={500} aria-label="Your question" onChange={e => setQuestion(e.target.value)} />
      {enabled ? (
        <button className="btn primary block" disabled={busy || !question.trim()} onClick={() => void ask()}>
          <Icon name="sparkle" size={18} />{busy ? 'Thinking…' : 'Ask'}
        </button>
      ) : (
        <>
          <button className="btn primary block" onClick={() => void copy()}><Icon name="copy" size={18} />{copied ? 'Copied — paste into any AI chat' : 'Copy question with my data'}</button>
          <div className="tiny muted">In-app answers aren't connected yet. This copies your question plus your recent workouts (no name or email) to paste into an AI chat.</div>
        </>
      )}
      {error && <div className="small" role="alert" style={{ color: 'var(--error)' }}>{error}</div>}
      {answer && <div className="ai-answer" aria-live="polite">{answer}</div>}
      {enabled && <div className="tiny muted">Sends your question and recent workouts (no name or email) to the AI service.</div>}
    </Sheet>
  );
}
