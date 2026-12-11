import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { asPrompt, coachMessages } from '../../shared/ai-context.ts';
import { suggestRoutine, type Routine } from '../../shared/routine.ts';
import { aiModelName } from '../../shared/ai-models.ts';
import { aiEnabled, askAI } from '../lib/ai.ts';
import { markdownToText } from '../lib/markdown.ts';
import {
  chatTitle, clearChats, deleteChat, sameSettings, saveChat, setChatSettings, setCoachDefaults, shortModelName, useChats, useCoachDefaults,
  windowDays, windowLabel, type Chat, type CoachSettings, type Turn,
} from '../lib/coach-store.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { Markdown } from './Markdown.tsx';
import { Icon, Sparkle } from './Icon.tsx';
import { CoachPastChats, CoachSettingsSheet } from './CoachSheets.tsx';

const SUGGESTIONS: Record<string, string[]> = {
  routine: ['Is this a good plan for today?', 'Adjust it for 30 minutes', 'Swap anything that needs a barbell', 'How heavy should my top sets be?'],
  workout: ['What should I train today?', 'Plan my next workout', 'Am I training each muscle enough?'],
  progress: ['Which lift is lagging behind?', 'How fast is my bench improving?', 'Set realistic goals for the next 8 weeks', 'Am I balanced front vs. back?'],
  history: ['Summarize my last two weeks', 'Am I training consistently?', 'What did my best workout have in common?'],
  default: ['What should I train today?', 'Which lift is lagging behind?', 'Summarize my last two weeks'],
};
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

/**
 * Full-height chat with the AI coach, grounded in the user's workouts; chats are saved on this device.
 * Each chat has its own model / history window / web search; a new chat starts from the defaults.
 */
export function CoachChat({ onClose, context = 'default', routine: given }: { onClose: () => void; context?: string; routine?: Routine | null }) {
  const { state, user } = useWout();
  const { catalog } = useCatalog();
  const defaults = useCoachDefaults();
  const chats = useChats(user.id);
  const enabled = aiEnabled();
  const routine = useMemo(() => given ?? (context === 'routine' || context === 'workout' ? suggestRoutine(state, catalog) : null), [given, context, state, catalog]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  // This chat's own settings; null = follow the defaults (a new chat, or an old chat saved without settings).
  const [own, setOwn] = useState<CoachSettings | null>(null);
  const [alsoDefault, setAlsoDefault] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [panel, setPanel] = useState<'none' | 'settings' | 'chats'>('none');
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const settings = own ?? defaults;
  const edited = !sameSettings(settings, defaults);
  const suggestions = SUGGESTIONS[context] ?? SUGGESTIONS.default;
  const days = windowDays(settings.history);
  const build = (t: Turn[], s: CoachSettings = settings) => coachMessages(state, catalog, t, { routine, days: windowDays(s.history), search: s.search });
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

  const persist = (id: string, t: Turn[], s: CoachSettings) => {
    const existing = chats.find(c => c.id === id);
    saveChat(user.id, { id, title: existing?.title ?? chatTitle(t[0].content), createdAt: existing?.createdAt ?? Date.now(), updatedAt: Date.now(), turns: t, settings: s });
  };

  const run = async (id: string, nextTurns: Turn[], s: CoachSettings) => {
    abort.current?.abort();
    const ctl = new AbortController(); abort.current = ctl;
    setBusy(true); setError(null);
    try {
      const answer = await askAI(build(nextTurns, s), ctl.signal, s.model, s.search);
      const done: Turn[] = [...nextTurns, { role: 'assistant', content: answer.text, model: answer.model, ...(answer.sources.length ? { sources: answer.sources } : {}), ...(answer.searches ? { searches: answer.searches } : {}) }];
      setTurns(done);
      persist(id, done, s);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError({ message: (e as Error).message, retry: () => void run(id, nextTurns, s) });
    } finally { if (abort.current === ctl) setBusy(false); }
  };

  const send = (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setDraft(''); setPanel('none');
    if (input.current) input.current.style.height = '';
    const id = chatId ?? newId();
    if (!chatId) setChatId(id);
    // Pin the settings the chat runs with, so later default changes don't alter it.
    const s = settings;
    if (!own) setOwn(s);
    const nextTurns: Turn[] = [...turns, { role: 'user', content: q }];
    setTurns(nextTurns);
    persist(id, nextTurns, s);
    if (enabled) void run(id, nextTurns, s);
  };

  // ---- this chat's settings
  const changeSettings = (patch: Partial<CoachSettings>) => {
    const next = { ...settings, ...patch };
    setOwn(next);
    if (alsoDefault) setCoachDefaults(next);
    if (chatId) setChatSettings(user.id, chatId, next);
  };
  const toggleAlsoDefault = (on: boolean) => { setAlsoDefault(on); if (on) setCoachDefaults(settings); };
  const resetSettings = () => {
    setOwn(chatId ? defaults : null);
    if (chatId) setChatSettings(user.id, chatId, defaults);
  };
  const openSettings = () => { setAlsoDefault(false); setPanel(p => (p === 'settings' ? 'none' : 'settings')); };

  const copyPrompt = async () => {
    try { await navigator.clipboard.writeText(asPrompt(build(turns.length ? turns : [{ role: 'user', content: suggestions[0] }]))); setCopied(-1); setTimeout(() => setCopied(null), 2000); }
    catch { setError({ message: 'Could not copy — your browser blocked clipboard access.', retry: () => void copyPrompt() }); }
  };
  const copyAnswer = async (i: number, text: string) => {
    try { await navigator.clipboard.writeText(markdownToText(text)); setCopied(i); setTimeout(() => setCopied(null), 1500); } catch { /* ignore */ }
  };
  const resetChat = () => { abort.current?.abort(); setChatId(null); setTurns([]); setOwn(null); setError(null); setBusy(false); };
  const newChat = () => { resetChat(); setPanel('none'); input.current?.focus(); };
  const openChat = (c: Chat) => { abort.current?.abort(); setChatId(c.id); setTurns(c.turns); setOwn(c.settings ?? null); setError(null); setBusy(false); setPanel('none'); };
  // A chat saved with an unanswered last question can be resumed.
  const pending = enabled && !busy && !error && turns.length > 0 && turns[turns.length - 1].role === 'user';
  const winLabel = windowLabel(settings.history);
  const differs = { model: settings.model !== defaults.model, history: settings.history !== defaults.history, search: settings.search !== defaults.search };

  return createPortal(
    <>
      <div className="scrim" onClick={close} />
      <div className="sheet coach" role="dialog" aria-modal="true" aria-label="AI coach">
        <header className="coach-head">
          <span className="coach-avatar" aria-hidden="true"><Sparkle size={22} /></span>
          <h2 className="grow">Coach</h2>
          <button className={'icon-btn round coach-hbtn' + (panel === 'chats' ? ' on' : '')} onClick={() => setPanel(p => (p === 'chats' ? 'none' : 'chats'))} aria-label="Past chats" aria-expanded={panel === 'chats'}><Icon name="clockBack" size={18} stroke={2.2} /></button>
          <button className="icon-btn round coach-hbtn" onClick={newChat} aria-label="New chat" disabled={!turns.length && panel === 'none'}><Icon name="compose" size={18} stroke={2.2} /></button>
          <button className="icon-btn round coach-hbtn" onClick={close} aria-label="Close"><Icon name="close" size={18} stroke={2.2} /></button>
        </header>

        <div className="coach-chips" role="group" aria-label="This chat’s settings">
          <button className={'coach-chip' + (differs.model ? ' edited' : '')} onClick={openSettings} aria-haspopup="dialog" aria-expanded={panel === 'settings'} aria-label={`Model: ${aiModelName(settings.model)}. Change this chat’s settings`}>
            <Sparkle size={13} /><span>{shortModelName(settings.model)}</span><Icon name="chevronDown" size={12} stroke={2.6} />
          </button>
          <button className={'coach-chip' + (differs.history ? ' edited' : '')} onClick={openSettings} aria-haspopup="dialog" aria-label={`History: ${winLabel}. Change this chat’s settings`}>
            <Icon name="history" size={13} stroke={2.3} /><span>{winLabel}</span><Icon name="chevronDown" size={12} stroke={2.6} />
          </button>
          <button className={'coach-chip' + (differs.search ? ' edited' : '')} onClick={openSettings} aria-haspopup="dialog" aria-label={`Web search ${settings.search ? 'on' : 'off'}. Change this chat’s settings`}>
            <Icon name="globe" size={13} stroke={2.3} /><span>{settings.search ? 'Web' : 'No web'}</span><Icon name="chevronDown" size={12} stroke={2.6} />
          </button>
          {edited && <span className="coach-edited">Edited</span>}
        </div>

        <div className="coach-scroll" ref={scroller}>
          {turns.length === 0 && (
            <div className="coach-empty">
              <div className="coach-hello">What do you want to work on?</div>
              <div className="coach-intro">I can see your workouts from the {winLabel === 'All' ? 'whole history' : `last ${winLabel}`}, your strength levels{routine ? ', today’s suggested plan' : ''} and any workout in progress{settings.search ? ', and I can search the web' : ''}. No name or email is sent.</div>
              {!enabled && <div className="coach-intro">In-app answers aren’t connected on this site yet. Ask anyway and copy the question with your data into any AI chat.</div>}
              <div className="coach-suggest">
                {suggestions.map(s => <button key={s} onClick={() => (enabled ? send(s) : setDraft(s))}>{s}</button>)}
              </div>
            </div>
          )}
          {turns.map((t, i) => t.role === 'user' ? (
            <div key={i} className="msg user"><div className="bubble-msg">{t.content}</div></div>
          ) : (
            <div key={i} className="msg ai">
              <div className="answer">
                <Markdown text={t.content} />
                <div className="answer-foot">
                  {t.sources && t.sources.length > 0 && (
                    <div className="sources" aria-label="Sources">
                      {t.sources.map((s, k) => (
                        <a key={k} href={s.url} target="_blank" rel="noopener noreferrer nofollow" title={s.title || s.url}>
                          <Icon name="globe" size={12} /><span className="ellipsis">{s.title || host(s.url)}</span>{s.title && <span className="src-host">{host(s.url)}</span>}
                        </a>
                      ))}
                    </div>
                  )}
                  <div className="msg-meta">
                    <span className="grow">{aiModelName(t.model ?? settings.model)}{t.searches ? ` · searched the web ${t.searches}×` : ''}</span>
                    <button onClick={() => void copyAnswer(i, t.content)} aria-label={copied === i ? 'Copied' : 'Copy answer'}>
                      <Icon name={copied === i ? 'check' : 'copy'} size={15} stroke={2.1} />{copied === i && <span>Copied</span>}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
          {busy && <div className="msg ai"><div className="answer typing" aria-label="Coach is thinking"><span /><span /><span /></div></div>}
          {pending && <button className="btn tonal sm" style={{ alignSelf: 'flex-start' }} onClick={() => void run(chatId!, turns, settings)}>Get an answer</button>}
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
          <div className="coach-pill">
            <textarea ref={input} rows={1} value={draft} maxLength={2000} placeholder={turns.length ? 'Ask a follow-up…' : 'Ask about your training…'} aria-label="Message the coach"
              onChange={e => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(120, e.target.scrollHeight) + 'px'; }}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }} />
            <button type="submit" className="coach-send" disabled={!draft.trim() || busy} aria-label="Send"><Icon name="send" size={18} stroke={2.6} /></button>
          </div>
        </form>

        {panel === 'settings' && (
          <CoachSettingsSheet settings={settings} defaults={defaults} onChange={changeSettings} alsoDefault={alsoDefault} onAlsoDefault={toggleAlsoDefault}
            onReset={resetSettings} onClose={() => setPanel('none')} workouts={windowCount} contextTokens={contextTokens} />
        )}
        {panel === 'chats' && (
          <CoachPastChats chats={chats} currentId={chatId} defaults={defaults} onOpen={openChat} onNew={newChat} onClose={() => setPanel('none')}
            onDelete={c => { deleteChat(user.id, c.id); if (c.id === chatId) resetChat(); }}
            onClear={() => { if (window.confirm('Delete all saved chats on this device?')) { clearChats(user.id); resetChat(); } }} />
        )}
      </div>
    </>,
    document.body,
  );
}
