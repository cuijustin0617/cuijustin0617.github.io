import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IMPORT_SYSTEM, MAX_IMPORT_IMAGES, MAX_QUESTION_ROUNDS, answersMessage, draftSetsText, importContext, parseImportReply, type Draft, type ImportQuestion } from '../../shared/log-import.ts';
import { aiEnabled, askImport, getAiModel, type AiBlock, type AiMessage } from '../lib/ai.ts';
import { setQueue, getQueue } from '../lib/import-queue.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { dayLabel } from '../lib/format.ts';
import { shortModelName } from '../lib/coach-store.ts';
import { Sheet } from './Sheet.tsx';
import { DatePick } from './DatePick.tsx';
import { Icon, Sparkle } from './Icon.tsx';

type Photo = { id: string; url: string; data: string };

/** Shrink a photo to at most 1600 px on its long side as JPEG, which keeps handwriting legible. */
async function toJpeg(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return { id: Math.random().toString(36).slice(2), url: dataUrl, data: dataUrl.slice(dataUrl.indexOf(',') + 1) };
  } finally { URL.revokeObjectURL(url); }
}

/**
 * Import a workout from photos or text of your notes. Claude proposes; you answer any questions,
 * review dates and exercises, then each workout opens in the normal editor to fix and Finish.
 */
export function ImportLog({ onClose, onOpenDraft }: { onClose: () => void; onOpenDraft: (d: Draft) => boolean }) {
  const { state, user, toast } = useWout();
  const { catalog } = useCatalog();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [text, setText] = useState('');
  const [step, setStep] = useState<'input' | 'questions' | 'review'>('input');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const [convo, setConvo] = useState<AiMessage[]>([]);
  const [questions, setQuestions] = useState<ImportQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [round, setRound] = useState(0);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const abort = useRef<AbortController | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => new Map(catalog.map(e => [e.id, e])), [catalog]);
  useEffect(() => () => abort.current?.abort(), []);
  const enabled = aiEnabled();

  const addFiles = async (files: FileList | null) => {
    const list = [...(files ?? [])].filter(f => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
    const room = MAX_IMPORT_IMAGES - photos.length;
    if (list.length > room) toast(`Up to ${MAX_IMPORT_IMAGES} photos per import.`);
    const out: Photo[] = [];
    for (const f of list.slice(0, Math.max(0, room))) {
      try { out.push(await toJpeg(f)); } catch { toast(`Couldn't open ${f.name}. Try a screenshot or JPEG.`); }
    }
    setPhotos(p => [...p, ...out].slice(0, MAX_IMPORT_IMAGES));
  };

  const send = async (messages: AiMessage[], nextRound: number) => {
    abort.current?.abort();
    const ctl = new AbortController(); abort.current = ctl;
    setBusy(true); setError(null);
    try {
      const reply = await askImport(messages, ctl.signal);
      const parsed = parseImportReply(reply.text, catalog);
      const withReply: AiMessage[] = [...messages, { role: 'assistant', content: reply.text }];
      setConvo(withReply); setRound(nextRound);
      if (parsed.status === 'questions' && nextRound <= MAX_QUESTION_ROUNDS) {
        setQuestions(parsed.questions); setAnswers({}); setStep('questions');
      } else if (parsed.status === 'questions') {
        // Out of rounds: insist on a proposal.
        void send([...withReply, { role: 'user', content: answersMessage(parsed.questions, {}, MAX_QUESTION_ROUNDS) }], nextRound + 1);
        return;
      } else {
        setDrafts(parsed.workouts); setNotes(parsed.notes); setStep('review');
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError({ message: (e as Error).message, retry: () => void send(messages, nextRound) });
    } finally { if (abort.current === ctl) setBusy(false); }
  };

  const start = () => {
    const content: AiBlock[] = [
      ...photos.map(p => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: p.data } })),
      { type: 'text', text: `${importContext(state, catalog)}\n\n${photos.length ? `My notes are in the ${photos.length === 1 ? 'photo' : `${photos.length} photos`} above.` : ''}${text.trim() ? `\nMy notes:\n${text.trim()}` : ''}\n\nRead my notes and log the workouts.` },
    ];
    void send([{ role: 'system', content: IMPORT_SYSTEM }, { role: 'user', content: photos.length ? content : (content.at(-1) as { text: string }).text }], 1);
  };
  const answer = (skip: boolean) => {
    const msg = skip ? 'Use your best guesses for these and propose the workouts now; list each guess in notes.' : answersMessage(questions, answers, round);
    void send([...convo, { role: 'user', content: msg }], round + 1);
  };

  const editDraft = (id: string, fn: (d: Draft) => Draft) => setDrafts(ds => ds.map(d => (d.id === id ? fn(d) : d)));
  const logAll = () => {
    const ready = drafts.map(d => ({ ...d }));
    const [first, ...rest] = ready;
    setQueue(user.id, [...getQueue(user.id), ...rest]);
    if (!onOpenDraft(first)) { setQueue(user.id, [...getQueue(user.id), first]); toast('Saved for review. Finish your current workout first.'); }
    else if (rest.length) toast(`${rest.length} more to review after this one`);
    onClose();
  };
  const close = useCallback(() => { abort.current?.abort(); onClose(); }, [onClose]);

  const model = shortModelName(getAiModel());
  const nPhotos = photos.length;

  return (
    <Sheet title={step === 'review' ? 'Review import' : step === 'questions' ? 'A few questions' : 'Import from notes'} onClose={close}>
      <div className="import-sub">{step === 'input' ? 'Photo or text → a workout you confirm' : step === 'questions' ? 'Answer what you can, or let Claude guess' : 'Nothing is saved until you finish each workout'}</div>
      {!enabled && <div className="coach-error" role="alert"><span className="grow">Importing needs the AI connection, which isn't set up on this site.</span></div>}

      {step === 'input' && (
        <>
          <section className="import-card">
            <div className="import-photos">
              {photos.map((p, i) => (
                <div key={p.id} className="import-photo">
                  <img src={p.url} alt={`Your notes, photo ${i + 1}`} />
                  <button className="icon-btn round sm" aria-label="Remove photo" onClick={() => setPhotos(ps => ps.filter(x => x.id !== p.id))}><Icon name="close" size={14} stroke={2.6} /></button>
                </div>
              ))}
              {nPhotos < MAX_IMPORT_IMAGES && (
                <button className="import-add" onClick={() => file.current?.click()} aria-label={nPhotos ? 'Add photo' : 'Add photos'}>
                  <Icon name={nPhotos ? 'plus' : 'camera'} size={22} stroke={2.2} />{!nPhotos && <span>Add photos</span>}
                </button>
              )}
              <div className="import-photos-hint">{nPhotos ? `${nPhotos} photo${nPhotos === 1 ? '' : 's'} · ` : ''}Claude reads handwriting and typed notes{nPhotos ? '' : `. Up to ${MAX_IMPORT_IMAGES} photos.`}</div>
              <input ref={file} type="file" accept="image/*" multiple hidden aria-label="Add photos of your notes"
                onChange={e => { void addFiles(e.target.files); e.target.value = ''; }} />
            </div>
          </section>
          <label className="import-card import-text-card">
            <span className="import-label"><Icon name="note" size={16} />Notes as text <span className="muted">· optional</span></span>
            <textarea className="import-text" rows={4} maxLength={6000} value={text} onChange={e => setText(e.target.value)}
              placeholder={'Type or paste, e.g.\nbench 135x5x3\nsquat 185, 8x3'} aria-label="Workout notes text" />
          </label>
          <div className="import-fine">Uses {model}, your coach default (change in Profile). Photos are sent to Claude for this import only; nothing is saved until you review it.</div>
          <div className="import-actions">
            <button className="btn primary lg" disabled={!enabled || busy || (!nPhotos && !text.trim())} onClick={start}>
              <Sparkle size={18} />{busy ? 'Reading your notes…' : 'Read my notes'}
            </button>
          </div>
        </>
      )}

      {step === 'questions' && (
        <>
          {questions.map((q, i) => (
            <section key={q.id} className="import-q">
              <div className="import-q-kicker"><Sparkle size={14} />{questions.length === 1 ? 'One question' : `Question ${i + 1} of ${questions.length}`}</div>
              <div className="import-q-t">{q.question}</div>
              {q.options.length > 0 && (
                <div className="import-answers">
                  {q.options.map(o => (
                    <button key={o} className={'import-answer' + (answers[q.id] === o ? ' on' : '')} aria-pressed={answers[q.id] === o}
                      onClick={() => setAnswers(a => ({ ...a, [q.id]: a[q.id] === o ? '' : o }))}>{o}</button>
                  ))}
                </div>
              )}
              <input className="input" placeholder={q.options.length ? 'Or type an answer' : 'Your answer'} aria-label={`Answer: ${q.question}`} maxLength={200}
                value={q.options.includes(answers[q.id] ?? '') ? '' : answers[q.id] ?? ''} onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))} />
            </section>
          ))}
          <div className="import-actions">
            <button className="btn tonal lg" disabled={busy} onClick={() => answer(true)}>Best guess</button>
            <button className="btn primary lg" disabled={busy} onClick={() => answer(false)}>{busy ? 'Reading…' : 'Continue'}</button>
          </div>
        </>
      )}

      {step === 'review' && (
        <>
          {drafts.map(d => (
            <section key={d.id} className="import-draft" aria-label={`Imported workout: ${d.label}`}>
              <div className="import-draft-head">
                <div className="grow import-draft-t">{d.label}</div>
                <DatePick value={d.date ? new Date(d.date + 'T12:00').getTime() : null} label={`Date for ${d.label}`} onChange={date => editDraft(d.id, x => ({ ...x, date }))}>
                  <Icon name="calendar" size={14} />{d.date ? dayLabel(new Date(d.date + 'T12:00').getTime()) : 'Today'}<Icon name="chevronDown" size={13} />
                </DatePick>
                {drafts.length > 1 && <button className="icon-btn round sm plain" aria-label={`Remove ${d.label}`} onClick={() => setDrafts(ds => ds.filter(x => x.id !== d.id))}><Icon name="trash" size={16} /></button>}
              </div>
              <ul className="import-list">
                {d.exercises.map(e => (
                  <li key={e.exerciseId}>
                    <div className="grow"><b>{byId.get(e.exerciseId)?.name ?? e.exerciseId}</b><span>{draftSetsText(e.sets)}</span>{e.written && <i>“{e.written}”</i>}</div>
                  </li>
                ))}
                {d.unmatched.map((u, k) => (
                  <li key={'u' + k} className="unmatched">
                    <div className="grow"><b>{u.written}</b><span>{draftSetsText(u.sets)} · kept in the workout note; add the exercise yourself</span></div>
                    <span className="import-flag">Unmatched</span>
                  </li>
                ))}
              </ul>
              {d.note && <div className="import-draft-note">Note: {d.note}</div>}
            </section>
          ))}
          {notes.length > 0 && (
            <div className="import-notes"><div className="import-notes-t"><Sparkle size={14} />Assumptions</div><ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul></div>
          )}
          <div className="import-actions">
            <button className="btn ghost" onClick={() => { setStep('input'); setDrafts([]); setConvo([]); }}>Start over</button>
            <button className="btn primary lg" disabled={!drafts.length} onClick={logAll}>
              {drafts.length > 1 ? `Review & log (1 of ${drafts.length})` : 'Review & log'}
            </button>
          </div>
        </>
      )}

      {busy && step !== 'input' && <div className="typing import-typing" aria-label="Reading your notes"><span /><span /><span /></div>}
      {error && (
        <div className="coach-error" role="alert">
          <span className="grow">{error.message}</span>
          <button className="btn sm tonal" onClick={error.retry}>Retry</button>
        </div>
      )}
    </Sheet>
  );
}
