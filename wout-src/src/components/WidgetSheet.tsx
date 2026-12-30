import { useEffect, useMemo, useRef, useState } from 'react';
import { useWout } from '../lib/store.tsx';
import { api, WidgetsMissing, type WidgetRow } from '../lib/api.ts';
import { getTheme } from '../lib/theme.ts';
import { SCRIPTABLE_URL, setWidgetOn, summaryFor, widgetScript } from '../lib/widget.ts';
import { lookText, renderWidget, widgetModule, type WidgetFamily, type WidgetLook, type WidgetMode, type WidgetStyle } from '../lib/scriptable-preview.ts';
import { Sheet } from './Sheet.tsx';
import { Icon } from './Icon.tsx';

const STYLES: { id: WidgetStyle; name: string; blurb: string }[] = [
  { id: 'next', name: 'Next up', blurb: 'Which muscle group to train next' },
  { id: 'calendar', name: 'Calendar', blurb: 'Your last 4 weeks' },
  { id: 'strength', name: 'Strength', blurb: 'Top lifts and their levels' },
  { id: 'minimal', name: 'Minimal', blurb: 'One big number' },
];
const THEMES = [{ id: 'glacier', name: 'Glacier' }, { id: 'violet', name: 'Violet' }, { id: 'expressive', name: 'Expressive' }] as const;
const MODES: { id: WidgetMode; name: string }[] = [{ id: 'auto', name: 'Auto' }, { id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }];
const SIZES: { id: WidgetFamily; name: string }[] = [{ id: 'small', name: 'Small' }, { id: 'medium', name: 'Medium' }, { id: 'large', name: 'Large' }, { id: 'accessoryRectangular', name: 'Lock' }];

/** The real widget, drawn with your own data. */
function Preview({ look, family }: { look: WidgetLook; family: WidgetFamily }) {
  const { state, user } = useWout();
  const stage = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null);
  const summary = useMemo(() => summaryFor(user.id, state), [user.id, state]);
  useEffect(() => {
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    const draw = () => { if (stage.current && host.current) renderWidget(host.current, summary, look, family, { maxWidth: stage.current.clientWidth - 24, systemDark: dark.matches }); };
    draw();
    void document.fonts?.ready.then(draw);
    dark.addEventListener('change', draw); window.addEventListener('resize', draw);
    return () => { dark.removeEventListener('change', draw); window.removeEventListener('resize', draw); };
  }, [summary, look, family]);
  const name = STYLES.find(s => s.id === look.style)!.name;
  return <div ref={stage} className={'wd-stage' + (family.startsWith('accessory') ? ' lock' : '')} role="img" aria-label={`Preview: ${name} widget`}><div ref={host} aria-hidden="true" /></div>;
}

function Seg<T extends string>({ label, options, value, onPick }: { label: string; options: readonly { id: T; name: string }[]; value: T; onPick: (id: T) => void }) {
  return (
    <div className="seg sm" role="radiogroup" aria-label={label}>
      {options.map(o => <button key={o.id} role="radio" aria-checked={value === o.id} aria-pressed={value === o.id} onClick={() => onPick(o.id)}>{o.name}</button>)}
    </div>
  );
}

export function WidgetSheet({ onClose }: { onClose: () => void }) {
  const { state, user, toast } = useWout();
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  const [row, setRow] = useState<WidgetRow | null>(null);
  const [look, setLook] = useState<WidgetLook>({ style: 'next', theme: getTheme(), mode: 'auto' });
  const [family, setFamily] = useState<WidgetFamily>('medium');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);

  const load = async () => {
    setStatus('loading');
    try {
      const found = await api.widget.get(user.id);
      setRow(found); setWidgetOn(user.id, !!found);
      if (found) setLook(widgetModule().parseLook(found.look));
      setStatus('ready');
    } catch (e) { setStatus(e instanceof WidgetsMissing ? 'missing' : 'failed'); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  // Saves are queued so the last pick wins, even when several are tapped quickly.
  const queue = useRef(Promise.resolve());
  const pick = (patch: Partial<WidgetLook>) => {
    const next = { ...look, ...patch };
    setLook(next);
    if (row) queue.current = queue.current.then(() => api.widget.update(user.id, { look: lookText(next) })).catch(e => toast((e as Error).message));
  };
  const turnOn = async () => {
    setBusy(true);
    try { setRow(await api.widget.create(user.id, summaryFor(user.id, state), lookText(look))); setWidgetOn(user.id, true); }
    catch (e) { if (e instanceof WidgetsMissing) setStatus('missing'); else toast((e as Error).message); }
    setBusy(false);
  };
  const turnOff = async () => {
    if (!window.confirm('Turn off your widget? The script you pasted stops working. Turning it on again makes a new one to paste.')) return;
    setBusy(true);
    try { await api.widget.remove(user.id); setWidgetOn(user.id, false); setRow(null); setManual(false); toast('Widget turned off'); }
    catch (e) { toast((e as Error).message); }
    setBusy(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(widgetScript(row!.token)); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch { setManual(true); }
  };

  return (
    <Sheet title="iPhone widget" onClose={onClose}>
      {status === 'loading' && <p className="muted" role="status">Loading…</p>}
      {status === 'missing' && <p className="wd-note">Widgets aren’t switched on for this site yet. Whoever runs this Wout needs to run <b>widget.sql</b> in Supabase once.</p>}
      {status === 'failed' && <div className="wd-note"><p>Couldn’t load your widget settings. Check your connection.</p><button className="btn tonal" onClick={() => void load()}>Try again</button></div>}
      {status === 'ready' && (
        <div className="wd">
          <Preview look={look} family={family} />
          <Seg label="Preview size" options={SIZES} value={family} onPick={setFamily} />
          <div className="wd-styles" role="radiogroup" aria-label="Style">
            {STYLES.map(s => (
              <button key={s.id} role="radio" aria-checked={look.style === s.id} className="wd-style" onClick={() => pick({ style: s.id })}>
                <span className="t">{s.name}</span><span className="s">{s.blurb}</span>
              </button>
            ))}
          </div>
          <Seg label="Widget colors" options={THEMES} value={look.theme} onPick={theme => pick({ theme })} />
          <Seg label="Light or dark" options={MODES} value={look.mode} onPick={mode => pick({ mode })} />

          {!row ? (
            <>
              <button className="btn cta" disabled={busy} onClick={() => void turnOn()}>{busy ? 'Turning on…' : 'Turn on widget'}</button>
              <p className="wd-small">Makes a private link that shows only what’s in the previews: muscle groups, workout days, recent workouts, your suggested workout and top lifts. It can’t sign in or change anything, and you can turn it off here.</p>
            </>
          ) : (
            <>
              <p className="wd-small">Changes here reach your widget the next time iPhone refreshes it, usually within an hour.</p>
              <div className="wd-steps-title">Add it to your iPhone, once</div>
              <ol className="wd-steps">
                <li><span>Install <a href={SCRIPTABLE_URL} target="_blank" rel="noreferrer">Scriptable</a>, a free app that runs the widget.</span></li>
                <li><span>Copy your script. Keep it to yourself: it holds your private link.</span>
                  <button className="btn cta" onClick={() => void copy()}><Icon name={copied ? 'check' : 'copy'} size={18} />{copied ? 'Copied' : 'Copy my script'}</button>
                </li>
                <li><span>In Scriptable, tap <b>+</b>, paste, then tap the play button. You should see “Wout widget is ready”. Tap the script’s title to name it Wout.</span></li>
                <li><span>Hold your Home Screen, tap <b>Edit</b> › <b>Add Widget</b> › <b>Scriptable</b> and choose a size. For the Lock Screen, hold it and tap <b>Customize</b> instead.</span></li>
                <li><span>Hold the new widget, tap <b>Edit Widget</b> and set Script to <b>Wout</b>.</span></li>
              </ol>
              {manual && <textarea className="input wd-code" readOnly rows={6} aria-label="Widget script" value={widgetScript(row.token)} onFocus={e => e.target.select()} />}
              <p className="wd-small">Want several at once? Type a look in a widget’s <b>Parameter</b> box under Edit Widget and only that one changes. This look is <code>{lookText(look)}</code></p>
              <button className="btn ghost wd-off" disabled={busy} onClick={() => void turnOff()}>Turn off widget</button>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
