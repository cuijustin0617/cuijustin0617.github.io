import { useMemo, useState, type ReactNode } from 'react';
import { suggestRoutine, startRoutine, type Routine } from '../../shared/routine.ts';
import { muscleTitle } from '../../shared/session-title.ts';
import { equipmentKind } from '../../shared/equipment.ts';
import { isAddedWeight, isAssisted } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { setText, whole } from '../lib/format.ts';
import { Icon, Sparkle } from './Icon.tsx';
import { CoachChat } from './CoachChat.tsx';

/** "~5.8k" for big volumes, exact below 1,000. */
const approx = (v: number) => (v >= 1000 ? `~${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}k` : whole(v));

/** Why this plan: the most overdue big group it leads with. */
function whyLine(routine: Routine) {
  const top = routine.focus[0];
  if (!top) return 'Built from the lifts you did recently';
  if (top.daysAgo === null) return `${top.name} hasn’t been trained yet`;
  if (top.daysAgo <= 0) return `${top.name} first · trained today`;
  return `${top.name} is most overdue · ${top.daysAgo} day${top.daysAgo === 1 ? '' : 's'}`;
}

/** "Close to your usual", or how far the plan's volume is from your usual workout. */
function usualLine(routine: Routine) {
  if (!routine.usual.volume || !routine.totals.volume) return `Your usual is ${routine.usual.sets} sets`;
  const diff = Math.round((routine.totals.volume / routine.usual.volume - 1) * 100);
  if (Math.abs(diff) <= 10) return 'Close to your usual';
  return `${Math.abs(diff)}% ${diff > 0 ? 'more' : 'less'} than your usual`;
}

/** "Suggested for today": a full workout built from your recent exercises and the balance ranking. */
export function RoutineCard({ fallback = null }: { fallback?: ReactNode }) {
  const { state, update } = useWout();
  const { catalog, byId } = useCatalog();
  const [variant, setVariant] = useState(0);
  const [ai, setAi] = useState(false);
  const routine = useMemo(() => suggestRoutine(state, catalog, Date.now(), variant), [state, catalog, variant]);
  const alone = useMemo(() => suggestRoutine(state, catalog, Date.now(), variant + 1), [state, catalog, variant]);
  if (!routine) return <>{fallback}</>;
  const canShuffle = !!alone && alone.items.map(i => i.exercise.id).join() !== routine.items.map(i => i.exercise.id).join();
  const planned = { exercises: routine.items.map(it => ({ id: it.exercise.id, exerciseId: it.exercise.id, sets: it.sets.map((s, k) => ({ id: String(k), weight: s.weight, reps: s.reps, done: false })) })) };
  const title = muscleTitle(planned, byId, 3) || routine.focus.map(f => f.name).join(' + ') || 'Your regular lifts';
  return (
    <section className="wk-suggest" aria-label="Suggested workout">
      <div className="wk-suggest-top">
        <div className="wk-kicker">Suggested for today</div>
        <div className="wk-suggest-tools">
          {canShuffle && <button className="wk-round" aria-label="Show another suggestion" onClick={() => setVariant(v => v + 1)}><Icon name="shuffle" size={18} stroke={2.2} /></button>}
          <button className="wk-round" aria-label="Ask AI about this workout" onClick={() => setAi(true)}><Sparkle size={18} /></button>
        </div>
      </div>
      <h2 className="wk-suggest-title">{title}</h2>
      <div className="wk-why">{whyLine(routine)}</div>
      <ol className="routine-list wk-plan">
        {routine.items.map(it => {
          const kind = isAssisted(it.exercise) ? 'assisted' : isAddedWeight(it.exercise) ? 'added' : 'plain';
          const shown = [...new Set(it.sets.map(s => setText(s.weight, s.reps, kind)))];
          const perHand = equipmentKind(it.exercise) === 'dumbbell' ? ' per hand' : '';
          return (
            <li key={it.exercise.id}>
              <span className="routine-n">{it.sets.length}×</span>
              <div className="grow">
                <div className="routine-name">{it.exercise.name}</div>
                <div className="routine-sets">Last {shown.slice(0, 2).join(' · ')}{shown.length > 2 ? ' …' : ''}{perHand}</div>
              </div>
            </li>
          );
        })}
      </ol>
      {routine.missing.length > 0 && <div className="wk-note">No recent {routine.missing.join(' / ').toLowerCase()} exercise to suggest — add one to start tracking it.</div>}
      <div className="wk-suggest-foot">
        <div className="routine-meta">
          {routine.totals.sets} sets{routine.totals.volume ? ` · ${approx(routine.totals.volume)} lb` : ''}<br />{usualLine(routine)}
        </div>
        <button className="btn cta" aria-label="Start this workout" onClick={() => update(s => startRoutine(s, routine))}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" /></svg>Start
        </button>
      </div>
      {ai && <CoachChat context="routine" routine={routine} onClose={() => setAi(false)} />}
    </section>
  );
}
