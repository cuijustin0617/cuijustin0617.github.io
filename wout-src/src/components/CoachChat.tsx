import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { asPrompt, coachMessages } from '../../shared/ai-context.ts';
import { suggestRoutine, type Routine } from '../../shared/routine.ts';
import { AI_MODELS, aiModelName, type AiModelId } from '../../shared/ai-models.ts';
import { aiEnabled, askAI, setAiModel, useAiModel } from '../lib/ai.ts';
import { markdownToText } from '../lib/markdown.ts';
import { HISTORY_WINDOWS, chatTitle, clearChats, deleteChat, saveChat, setCoachSettings, useChats, useCoachSettings, windowDays, type Chat, type Turn } from '../lib/coach-store.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { shortDate } from '../lib/format.ts';
import { Markdown } from './Markdown.tsx';
import { Icon } from './Icon.tsx';

const SUGGESTIONS: Record<string, string[]> = {
  routine: ['Is this a good plan for today?', 'Adjust it for 30 minutes', 'Swap anything that needs a barbell', 'How heavy should my top sets be?'],
  workout: ['What should I train today?', 'Plan my next workout', 'Am I training each muscle enough?'],
  progress: ['Which lift is lagging behind?', 'How fast is my bench improving?', 'Set realistic goals for the next 8 weeks', 'Am I balanced front vs. back?'],
  history: ['Summarize my last two weeks', 'Am I training consistently?', 'What did my best workout have in common?'],
  default: ['What should I train today?', 'Which lift is lagging behind?', 'Summarize my last two weeks'],
};
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

/** Full-height chat with the AI coach, grounded in the user's workouts; chats are saved on this device. */
export function CoachChat({ onClose, context = 'default', routine: given }: { onClose: () => void; context?: string; routine?: Routine | null }) {
  const { state, user } = useWout();
  const { catalog } = useCatalog();
  const model = useAiModel();
  const settings = useCoachSettings();
  const chats = useChats(user.id);
  const enabled = aiEnabled();
  const routine = useMemo(() => given ?? (context === 'routine' || context === 'workout' ? suggestRoutine(state, catalog) : null), [given, context, state, catalog]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [panel, setPanel] = useState<'none' | 'settings' | 'chats'>('none');
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const suggestions = SUGGESTIONS[context] ?? SUGGESTIONS.default;
  const days = windowDays(settings.history);
  const build = (t: Turn[]) => coachMessages(state, catalog, t, { routine, days, search: settings.search });
  const contextTokens = useMemo(() => Math.round(build([{ role: 'user', content: '' }]).reduce((n, m) => n + m.content.length, 0) / 4), [state, catalog, routine, days, settings.search]);
  const windowCount = useMemo(() => state.history.filter(s => days === null || (s.finishedAt ?? s.startedAt) >= Date.now() - days * 86_400_000).length, [state.history, days]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (panel !== 'none') setPanel('none'); else close(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panel]);
  useEffect(() => { document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; abort.current?.abort(); }; }, []);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }, [turns.length, busy]);
  const close = () => { abort.current?.abort(); onClose(); };

  const persist = (id: string, t: Turn[]) => {
    const existing = chats.find(c => c.id === id);
    saveChat(user.id, { id, title: existing?.title ?? chatTitle(t[0].content), createdAt: existing?.createdAt ?? Date.now(), updatedAt: Date.now(), turns: t });
  };

  const run = async (id: string, nextTurns: Turn[]) => {
    abort.current?.abort();
    const ctl = new AbortController(); abort.current = ctl;
    setBusy(true); setError(null);
    try {
      const answer = await askAI(build(nextTurns), ctl.signal, model, settings.search);
      const done: Turn[] = [...nextTurns, { role: 'assistant', content: answer.text, model: answer.model, ...(answer.sources.length ? { sources: answer.sources } : {}), ...(answer.searches ? { searches: answer.searches } : {}) }];
      setTurns(done);
      persist(id, done);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError({ message: (e as Error).message, retry: () => void run(id, nextTurns) });
    } finally { if (abort.current === ctl) setBusy(false); }
  };

  const send = (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setDraft(''); setPanel('none');
    if (input.current) input.current.style.height = '';
    const id = chatId ?? newId();
    if (!chatId) setChatId(id);
    const nextTurns: Turn[] = [...turns, { role: 'user', content: q }];
    setTurns(nextTurns);
    persist(id, nextTurns);
    if (enabled) void run(id, nextTurns);
  };

  const copyPrompt = async () => {
    try { await navigator.clipboard.writeText(asPrompt(build(turns.length ? turns : [{ role: 'user', content: suggestions[0] }]))); setCopied(-1); setTimeout(() => setCopied(null), 2000); }
    catch { setError({ message: 'Could not copy — your browser blocked clipboard access.', retry: () => void copyPrompt() }); }
  };
  const copyAnswer = async (i: number, text: string) => {
    try { await navigator.clipboard.writeText(markdownToText(text)); setCopied(i); setTimeout(() => setCopied(null), 1500); } catch { /* ignore */ }
  };
  const resetChat = () => { abort.current?.abort(); setChatId(null); setTurns([]); setError(null); setBusy(false); };
  const newChat = () => { resetChat(); setPanel('none'); input.current?.focus(); };
  const openChat = (c: Chat) => { abort.current?.abort(); setChatId(c.id); setTurns(c.turns); setError(null); setBusy(false); setPanel('none'); };
  // A chat saved with an unanswered last question can be resumed.
  const pending = enabled && !busy && !error && turns.length > 0 && turns[turns.length - 1].role === 'user';
  const windowLabel = HISTORY_WINDOWS.find(w => w.id === settings.history)!.label;

  return createPortal(
    <>
      <div className="scrim" onClick={close} />
      <div className="sheet coach" role="dialog" aria-modal="true" aria-label="AI coach">
        <div className="sheet-handle" />
        <header className="coach-head">
          <span className="coach-avatar" aria-hidden="true"><Icon name="sparkle" size={20} /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <h2>Coach</h2>
            <button className="coach-model" onClick={() => setPanel(p => (p === 'settings' ? 'none' : 'settings'))} aria-expanded={panel === 'settings'} aria-label="Coach settings">
              <span className="ellipsis">{enabled ? `${aiModelName(model).replace('Claude ', '')} · ${windowLabel}${settings.search ? ' · Web' : ''}` : 'Not connected'}</span> <Icon name="chevronDown" size={14} />
            </button>
          </div>
          <button className={'icon-btn round sm' + (panel === 'chats' ? ' on' : '')} onClick={() => setPanel(p => (p === 'chats' ? 'none' : 'chats'))} aria-label="Past chats" aria-expanded={panel === 'chats'}><Icon name="history" size={18} /></button>
          <button className="icon-btn round sm" onClick={newChat} aria-label="New chat" disabled={!turns.length && panel === 'none'}><Icon name="edit" size={17} /></button>
          <button className="icon-btn round sm" onClick={close} aria-label="Close"><Icon name="close" size={18} /></button>
        </header>

        {panel === 'settings' && (
          <div className="coach-panel" aria-label="Coach settings">
            <div className="coach-panel-label">History the coach sees</div>
            <div className="seg sm" role="radiogroup" aria-label="History the coach sees">
              {HISTORY_WINDOWS.map(w => <button key={w.id} role="radio" aria-checked={settings.history === w.id} aria-pressed={settings.history === w.id} onClick={() => setCoachSettings({ history: w.id })}>{w.label}</button>)}
            </div>
            <div className="tiny muted">{windowCount} workout{windowCount === 1 ? '' : 's'} plus your all-time bests · about {contextTokens.toLocaleString()} tokens per question. Longer history gives fuller answers and costs a bit more.</div>
            <div className="row" style={{ gap: 12, marginTop: 6 }}>
              <Icon name="globe" size={20} />
              <div className="grow"><div id="coach-search" style={{ fontWeight: 700, fontSize: 14 }}>Web search</div><div className="tiny muted">Lets the coach look things up and cite sources ($0.01 per search).</div></div>
              <button className="switch" role="switch" aria-checked={settings.search} aria-labelledby="coach-search" onClick={() => setCoachSettings({ search: !settings.search })} />
            </div>
            <div className="coach-panel-label" style={{ marginTop: 6 }}>Model</div>
            <div className="coach-models" role="radiogroup" aria-label="AI model">
              {AI_MODELS.map(m => (
                <button key={m.id} role="radio" aria-checked={m.id === model} className={m.id === model ? 'on' : ''} onClick={() => setAiModel(m.id as AiModelId)}>
                  <span className="t">{m.name} <span className="price">{m.price}</span></span><span className="s">{m.blurb}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {panel === 'chats' && (
          <div className="coach-panel coach-chats" aria-label="Past chats">
            {chats.length === 0 ? <div className="small muted" style={{ padding: '8px 2px' }}>No saved chats yet. Chats are saved on this device as you go.</div> : (
              <>
                <div className="coach-chat-list">
                  {chats.map(c => (
                    <div key={c.id} className={'coach-chat-row' + (c.id === chatId ? ' on' : '')}>
                      <button className="grow" onClick={() => openChat(c)}>
                        <span className="t">{c.title}</span>
                        <span className="s">{shortDate(c.updatedAt)} · {c.turns.filter(t => t.role === 'user').length} question{c.turns.filter(t => t.role === 'user').length === 1 ? '' : 's'}</span>
                      </button>
                      <button className="icon-btn round sm" aria-label={`Delete chat: ${c.title}`} onClick={() => { deleteChat(user.id, c.id); if (c.id === chatId) resetChat(); }}><Icon name="trash" size={16} /></button>
                    </div>
                  ))}
                </div>
                <button className="btn ghost sm" style={{ alignSelf: 'flex-start', color: 'var(--error)' }} onClick={() => { if (window.confirm('Delete all saved chats on this device?')) { clearChats(user.id); resetChat(); } }}>Delete all chats</button>
              </>
            )}
          </div>
        )}

        <div className="coach-scroll" ref={scroller}>
          {turns.length === 0 && (
            <div className="coach-empty">
              <div className="coach-hello">What do you want to work on?</div>
              <div className="small muted">I can see your workouts from the {windowLabel === 'All' ? 'whole history' : `last ${windowLabel}`}, your strength levels{routine ? ', today’s suggested plan' : ''} and any workout in progress{settings.search ? ', and I can search the web' : ''}. No name or email is sent.</div>
              <div className="coach-suggest">
                {suggestions.map(s => <button key={s} onClick={() => (enabled ? send(s) : setDraft(s))}><Icon name="sparkle" size={14} />{s}</button>)}
              </div>
            </div>
          )}
          {turns.map((t, i) => t.role === 'user' ? (
            <div key={i} className="msg user"><div className="bubble-msg">{t.content}</div></div>
          ) : (
            <div key={i} className="msg ai">
              <div className="answer">
                <Markdown text={t.content} />
                {t.sources && t.sources.length > 0 && (
                  <div className="sources" aria-label="Sources">
                    {t.sources.map((s, k) => (
                      <a key={k} href={s.url} target="_blank" rel="noopener noreferrer nofollow" title={s.title}>
                        <Icon name="globe" size={12} /><span className="ellipsis">{s.title || host(s.url)}</span><span className="src-host">{host(s.url)}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
              <div className="msg-meta">
                <span>{aiModelName(t.model ?? model)}{t.searches ? ` · searched the web ${t.searches}×` : ''}</span>
                <button onClick={() => void copyAnswer(i, t.content)}><Icon name="copy" size={13} />{copied === i ? 'Copied' : 'Copy'}</button>
              </div>
            </div>
          ))}
          {busy && <div className="msg ai"><div className="answer typing" aria-label="Coach is thinking"><span /><span /><span /></div></div>}
          {pending && <button className="btn tonal sm" style={{ alignSelf: 'flex-start' }} onClick={() => void run(chatId!, turns)}>Get an answer</button>}
          {!enabled && turns.length > 0 && (
            <div className="coach-offline">
              <div className="small">In-app answers aren't connected on this site yet. Copy the chat with your workout data and paste it into any AI chat.</div>
              <button className="btn tonal sm" onClick={() => void copyPrompt()}><Icon name="copy" size={15} />{copied === -1 ? 'Copied' : 'Copy question with my data'}</button>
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
          <textarea ref={input} rows={1} value={draft} maxLength={2000} placeholder={turns.length ? 'Ask a follow-up…' : 'Ask about your training…'} aria-label="Message the coach"
            onChange={e => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(120, e.target.scrollHeight) + 'px'; }}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }} />
          <button type="submit" className="coach-send" disabled={!draft.trim() || busy} aria-label="Send"><Icon name="up" size={20} stroke={2.6} /></button>
        </form>
      </div>
    </>,
    document.body,
  );
}
