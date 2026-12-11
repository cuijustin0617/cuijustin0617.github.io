import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AI_MODELS, type AiModelId } from '../../shared/ai-models.ts';
import { HISTORY_WINDOWS, sameSettings, settingsSummary, shortModelName, type Chat, type CoachSettings } from '../lib/coach-store.ts';
import { dayLabel, shortDate } from '../lib/format.ts';
import { Icon } from './Icon.tsx';

/** A sheet that rises inside the coach (the coach is its own dialog, so the app's Sheet can't stack on it). */
function CoachSheet({ title, className = '', onClose, children, footer }: { title: string; className?: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <>
      <div className="coach-sheet-scrim" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className={'coach-sheet ' + className} role="dialog" aria-label={title}>
        <span className="coach-sheet-handle" aria-hidden="true" />
        <div className="coach-sheet-head">
          <h3>{title}</h3>
          <button className="icon-btn round sm" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        <div className="coach-sheet-body">{children}</div>
        {footer && <div className="coach-sheet-foot">{footer}</div>}
      </div>
    </>
  );
}

const MODEL_BLURB: Record<string, string> = {
  'claude-opus-5-5': 'Best balance', 'claude-sonnet-5-5': 'Faster · half the price', 'claude-haiku-5-5': 'Fastest · cheapest', 'claude-fable-5-2': 'Most capable · slower',
};
const tokens = (n: number) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(n < 9500 ? 1 : 0).replace(/\.0$/, '')}k`);

/** Model list with the default tagged; used in the coach's "This chat" sheet and in Profile. */
export function CoachModelList({ value, defaultModel, onPick, label = 'AI model' }: { value: AiModelId; defaultModel?: AiModelId; onPick: (id: AiModelId) => void; label?: string }) {
  return (
    <div className="tl-list" role="radiogroup" aria-label={label}>
      {AI_MODELS.map(m => (
        <button key={m.id} role="radio" aria-checked={value === m.id} className="tl-opt" onClick={() => onPick(m.id as AiModelId)}
          aria-label={`${m.name}${m.id === defaultModel ? ' (default)' : ''}. ${m.blurb}. ${m.price} per million tokens`}>
          <span className="grow">
            <span className="t">{shortModelName(m.id)}{m.id === defaultModel && <span className="tl-tag">Default</span>}</span>
            <span className="s">{MODEL_BLURB[m.id] ?? m.blurb} · {m.price}</span>
          </span>
          <span className="tl-radio" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/** "This chat": settings for the open chat only, optionally saved as the defaults too. */
export function CoachSettingsSheet({ settings, defaults, onChange, alsoDefault, onAlsoDefault, onReset, onClose, workouts, contextTokens }: {
  settings: CoachSettings; defaults: CoachSettings; onChange: (patch: Partial<CoachSettings>) => void;
  alsoDefault: boolean; onAlsoDefault: (on: boolean) => void; onReset: () => void; onClose: () => void; workouts: number; contextTokens: number;
}) {
  const isDefault = sameSettings(settings, defaults);
  return (
    <CoachSheet title="This chat" className="coach-settings" onClose={onClose}
      footer={<>
        <button className="btn ghost" onClick={onReset} disabled={isDefault}>Reset to default</button>
        <button className="btn primary lg" onClick={onClose}>Done</button>
      </>}>
      <div className="coach-sheet-sub">Changes apply to this chat only. New chats start from your defaults.</div>
      <div className="tl-label">Model</div>
      <CoachModelList value={settings.model} defaultModel={defaults.model} onPick={model => onChange({ model })} />
      <div className="tl-label">History it sees</div>
      <div className="seg sm coach-window" role="radiogroup" aria-label="History the coach sees">
        {HISTORY_WINDOWS.map(w => (
          <button key={w.id} role="radio" aria-label={w.label} aria-checked={settings.history === w.id} aria-pressed={settings.history === w.id} onClick={() => onChange({ history: w.id })}>{w.short}</button>
        ))}
      </div>
      <div className="coach-count">{workouts} workout{workouts === 1 ? '' : 's'} plus your all-time bests · about {tokens(contextTokens)} tokens per question</div>
      <div className="tl-row-card">
        <span className="tl-row-icon"><Icon name="globe" size={20} /></span>
        <div className="grow"><div className="t" id="coach-search">Web search</div><div className="s">Cites sources · $0.01 per search</div></div>
        <button className="switch" role="switch" aria-checked={settings.search} aria-labelledby="coach-search" onClick={() => onChange({ search: !settings.search })} />
      </div>
      <label className="tl-check">
        <input type="checkbox" checked={alsoDefault} onChange={e => onAlsoDefault(e.target.checked)} />
        <span className="tl-box" aria-hidden="true"><Icon name="check" size={15} stroke={3} /></span>
        <span className="grow"><span className="t">Also use for new chats</span><span className="s">Default now: {settingsSummary(defaults, false)}</span></span>
      </label>
    </CoachSheet>
  );
}

const chatDay = (at: number) => { const d = dayLabel(at); return d === 'Today' || d === 'Yesterday' ? d : shortDate(at); };

/** Past chats: search, each chat with its own settings, delete, clear all, new chat. */
export function CoachPastChats({ chats, currentId, defaults, onOpen, onDelete, onClear, onNew, onClose }: {
  chats: Chat[]; currentId: string | null; defaults: CoachSettings;
  onOpen: (c: Chat) => void; onDelete: (c: Chat) => void; onClear: () => void; onNew: () => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? chats.filter(c => c.title.toLowerCase().includes(needle) || c.turns.some(t => t.role === 'user' && t.content.toLowerCase().includes(needle))) : chats;
  }, [chats, q]);
  return (
    <CoachSheet title="Past chats" className="coach-chats" onClose={onClose}
      footer={<>
        <button className="btn ghost danger-text" onClick={onClear} disabled={!chats.length}>Clear all</button>
        <button className="btn primary lg" onClick={onNew}><Icon name="compose" size={18} />New chat</button>
      </>}>
      {chats.length === 0 ? <div className="coach-sheet-sub">No saved chats yet. Chats are saved on this device as you go.</div> : (
        <>
          <label className="tl-search">
            <Icon name="search" size={18} />
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search chats" aria-label="Search chats" />
          </label>
          <div className="coach-sheet-sub">Each chat keeps its own model, history window and web setting.</div>
          {shown.length === 0 ? <div className="coach-sheet-sub">No chats match “{q.trim()}”.</div> : (
            <div className="tl-list coach-chat-list">
              {shown.map(c => {
                const n = c.turns.filter(t => t.role === 'user').length;
                return (
                  <div key={c.id} className={'coach-chat-row' + (c.id === currentId ? ' on' : '')}>
                    <button className="grow" onClick={() => onOpen(c)} aria-current={c.id === currentId || undefined}>
                      <span className="t">{c.title}</span>
                      <span className="s">{chatDay(c.updatedAt)} · {n} question{n === 1 ? '' : 's'}</span>
                      <span className="tl-tag">{settingsSummary(c.settings ?? defaults)}</span>
                    </button>
                    <button className="icon-btn round sm plain" aria-label={`Delete chat: ${c.title}`} onClick={() => onDelete(c)}><Icon name="trash" size={16} /></button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </CoachSheet>
  );
}
