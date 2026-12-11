import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ChatMessage } from '../../shared/ai-context.ts';
import { asPrompt, coachMessages } from '../../shared/ai-context.ts';
import { suggestRoutine, type Routine } from '../../shared/routine.ts';
import { AI_MODELS, aiModelName, type AiModelId } from '../../shared/ai-models.ts';
import { aiEnabled, askAI, setAiModel, useAiModel } from '../lib/ai.ts';
import { markdownToText } from '../lib/markdown.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { Markdown } from './Markdown.tsx';
import { Icon } from './Icon.tsx';

type Turn = { role: 'user' | 'assistant'; content: string; model?: string };

const SUGGESTIONS: Record<string, string[]> = {
  routine: ['Is this a good plan for today?', 'Adjust it for 30 minutes', 'Swap anything that needs a barbell', 'How heavy should my top sets be?'],
  workout: ['What should I train today?', 'Plan my next workout', 'Am I training each muscle enough?'],
  progress: ['Which lift is lagging behind?', 'How fast is my bench improving?', 'Set realistic goals for the next 8 weeks', 'Am I balanced front vs. back?'],
  history: ['Summarize my last two weeks', 'Am I training consistently?', 'What did my best workout have in common?'],
  default: ['What should I train today?', 'Which lift is lagging behind?', 'Summarize my last two weeks'],
};

/** Full-height chat with the AI coach, grounded in the user's workouts. */
export function CoachChat({ onClose, context = 'default', routine: given }: { onClose: () => void; context?: keyof typeof SUGGESTIONS | string; routine?: Routine | null }) {
  const { state } = useWout();
  const { catalog } = useCatalog();
  const model = useAiModel();
  const enabled = aiEnabled();
  const routine = useMemo(() => given ?? (context === 'routine' || context === 'workout' ? suggestRoutine(state, catalog) : null), [given, context, state, catalog]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [base, setBase] = useState<ChatMessage[] | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [picker, setPicker] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const suggestions = SUGGESTIONS[context] ?? SUGGESTIONS.default;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; abort.current?.abort(); };
  }, []);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }, [turns.length, busy]);
  const close = () => { abort.current?.abort(); onClose(); };

  const run = async (messages: ChatMessage[], nextTurns: Turn[]) => {
    abort.current?.abort();
    const ctl = new AbortController(); abort.current = ctl;
    setBusy(true); setError(null);
    try {
      const answer = await askAI(messages, ctl.signal, model);
      setTurns([...nextTurns, { role: 'assistant', content: answer.text, model: answer.model }]);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError({ message: (e as Error).message, retry: () => void run(messages, nextTurns) });
    } finally { if (abort.current === ctl) setBusy(false); }
  };

  const send = (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setDraft('');
    const nextTurns: Turn[] = [...turns, { role: 'user', content: q }];
    setTurns(nextTurns);
    if (!enabled) return;
    if (!base) {
      const first = coachMessages(state, catalog, q, { routine });
      setBase(first);
      void run(first, nextTurns);
    } else {
      // Later turns: the first message (with all the data) stays; follow-ups are plain questions.
      const history: ChatMessage[] = [...base, ...nextTurns.slice(1).map(t => ({ role: t.role, content: t.content }) as ChatMessage)];
      void run(history, nextTurns);
    }
  };

  const copyPrompt = async (q: string) => {
    try { await navigator.clipboard.writeText(asPrompt(coachMessages(state, catalog, q, { routine }))); setCopied(-1); setTimeout(() => setCopied(null), 2000); }
    catch { setError({ message: 'Could not copy — your browser blocked clipboard access.', retry: () => void copyPrompt(q) }); }
  };
  const copyAnswer = async (i: number, text: string) => {
    try { await navigator.clipboard.writeText(markdownToText(text)); setCopied(i); setTimeout(() => setCopied(null), 1500); } catch { /* ignore */ }
  };
  const reset = () => { abort.current?.abort(); setTurns([]); setBase(null); setError(null); setBusy(false); input.current?.focus(); };
  const lastQuestion = [...turns].reverse().find(t => t.role === 'user')?.content ?? suggestions[0];

  return createPortal(
    <>
      <div className="scrim" onClick={close} />
      <div className="sheet coach" role="dialog" aria-modal="true" aria-label="AI coach">
        <div className="sheet-handle" />
        <header className="coach-head">
          <span className="coach-avatar" aria-hidden="true"><Icon name="sparkle" size={20} /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <h2>Coach</h2>
            <button className="coach-model" onClick={() => setPicker(p => !p)} aria-expanded={picker} aria-label={`Model: ${aiModelName(model)}. Change model`}>
              {enabled ? aiModelName(model) : 'Not connected'} <Icon name="chevronDown" size={14} />
            </button>
          </div>
          {turns.length > 0 && <button className="icon-btn round sm" onClick={reset} aria-label="New chat"><Icon name="edit" size={17} /></button>}
          <button className="icon-btn round sm" onClick={close} aria-label="Close"><Icon name="close" size={18} /></button>
        </header>
        {picker && (
          <div className="coach-models" role="radiogroup" aria-label="AI model">
            {AI_MODELS.map(m => (
              <button key={m.id} role="radio" aria-checked={m.id === model} className={m.id === model ? 'on' : ''} onClick={() => { setAiModel(m.id as AiModelId); setPicker(false); }}>
                <span className="t">{m.name}</span><span className="s">{m.blurb}</span>
              </button>
            ))}
          </div>
        )}

        <div className="coach-scroll" ref={scroller}>
          {turns.length === 0 && (
            <div className="coach-empty">
              <div className="coach-hello">What do you want to work on?</div>
              <div className="small muted">I can see your last workouts, strength levels{routine ? ', today\'s suggested plan' : ''} and any workout in progress. No name or email is sent.</div>
              <div className="coach-suggest">
                {suggestions.map(s => <button key={s} onClick={() => (enabled ? send(s) : setDraft(s))}><Icon name="sparkle" size={14} />{s}</button>)}
              </div>
            </div>
          )}
          {turns.map((t, i) => t.role === 'user' ? (
            <div key={i} className="msg user"><div className="bubble-msg">{t.content}</div></div>
          ) : (
            <div key={i} className="msg ai">
              <div className="answer"><Markdown text={t.content} /></div>
              <div className="msg-meta">
                <span>{aiModelName(t.model ?? model)}</span>
                <button onClick={() => void copyAnswer(i, t.content)}><Icon name="copy" size={13} />{copied === i ? 'Copied' : 'Copy'}</button>
              </div>
            </div>
          ))}
          {busy && <div className="msg ai"><div className="answer typing" aria-label="Coach is thinking"><span /><span /><span /></div></div>}
          {!enabled && turns.length > 0 && (
            <div className="coach-offline">
              <div className="small">In-app answers aren't connected on this site yet. Copy your question with your workout data and paste it into any AI chat.</div>
              <button className="btn tonal sm" onClick={() => void copyPrompt(lastQuestion)}><Icon name="copy" size={15} />{copied === -1 ? 'Copied' : 'Copy question with my data'}</button>
            </div>
          )}
          {error && (
            <div className="coach-error" role="alert">
              <span className="grow">{error.message}</span>
              <button className="btn sm tonal" onClick={error.retry}>Retry</button>
            </div>
          )}
        </div>

        <form className="coach-compose" onSubmit={e => { e.preventDefault(); send(draft); }}>
          <textarea ref={input} rows={1} value={draft} maxLength={1000} placeholder={turns.length ? 'Ask a follow-up…' : 'Ask about your training…'} aria-label="Message the coach"
            onChange={e => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(120, e.target.scrollHeight) + 'px'; }}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }} />
          <button type="submit" className="coach-send" disabled={!draft.trim() || busy} aria-label="Send"><Icon name="up" size={20} stroke={2.6} /></button>
        </form>
      </div>
    </>,
    document.body,
  );
}
