import { useMemo, useState } from 'react';
import { suggestRoutine, startRoutine } from '../../shared/routine.ts';
import { routineMessages } from '../../shared/ai-context.ts';
import { shortExerciseName } from '../../shared/session-title.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { lb } from '../lib/format.ts';
import { Icon } from './Icon.tsx';
import { AiSheet } from './AiSheet.tsx';

/** "Suggested for today": a full workout built from your recent exercises and the balance ranking. */
export function RoutineCard() {
  const { state, update } = useWout();
  const { catalog } = useCatalog();
  const [variant, setVariant] = useState(0);
  const [ai, setAi] = useState(false);
  const routine = useMemo(() => suggestRoutine(state, catalog, Date.now(), variant), [state, catalog, variant]);
  const alone = useMemo(() => suggestRoutine(state, catalog, Date.now(), variant + 1), [state, catalog, variant]);
  if (!routine) return null;
  const canShuffle = !!alone && alone.items.map(i => i.exercise.id).join() !== routine.items.map(i => i.exercise.id).join();
  const diff = routine.usual.volume ? Math.round((routine.totals.volume / routine.usual.volume - 1) * 100) : 0;
  return (
    <section className="card routine-card" aria-label="Suggested workout">
      <div className="row" style={{ gap: 8 }}>
        <div className="grow">
          <div className="routine-kicker">Suggested for today</div>
          <div className="routine-focus">{routine.focus.length ? routine.focus.map(f => f.name).join(' + ') : 'Your regular lifts'}</div>
        </div>
        {canShuffle && <button className="icon-btn" aria-label="Show another suggestion" onClick={() => setVariant(v => v + 1)}><Icon name="shuffle" size={19} /></button>}
        <button className="icon-btn" aria-label="Ask AI about this workout" onClick={() => setAi(true)}><Icon name="sparkle" size={19} /></button>
      </div>
      <ol className="routine-list">
        {routine.items.map(it => (
          <li key={it.exercise.id}>
            <span className="routine-n">{it.sets.length}×</span>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="routine-name">{it.exercise.name}</div>
              <div className="routine-sets">{it.sets.map(s => `${lb(s.weight)}×${s.reps}`).join(' · ')}</div>
            </div>
            <span className="routine-why">{it.reason}</span>
          </li>
        ))}
      </ol>
      <div className="routine-meta small muted">
        {routine.totals.exercises} exercises · {routine.totals.sets} sets · {lb(routine.totals.volume, 0)} lb
        <span> — usual {routine.usual.exercises} · {routine.usual.sets} sets · {lb(routine.usual.volume, 0)} lb{diff ? ` (${diff > 0 ? '+' : ''}${diff}%)` : ''}</span>
      </div>
      {routine.missing.length > 0 && <div className="tiny muted">No recent {routine.missing.join(' / ').toLowerCase()} exercise to suggest — add one to start tracking it.</div>}
      <div className="tiny muted">Only exercises you did in the last {routine.windowDays} days · weights from last time.</div>
      <button className="btn primary block" onClick={() => update(s => startRoutine(s, routine))}><Icon name="workout" size={19} />Start this workout</button>
      {ai && (
        <AiSheet title="Ask about this workout" onClose={() => setAi(false)}
          suggestions={['Is this a good plan for today?', 'Adjust it for 30 minutes', 'Swap anything that needs a barbell', `Should I go heavier on ${shortExerciseName(routine.items[0].exercise)}?`]}
          build={q => routineMessages(state, catalog, routine, q)} />
      )}
    </section>
  );
}
