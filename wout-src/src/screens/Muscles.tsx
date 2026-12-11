import { useMemo, useState } from 'react';
import { muscleTraining, muscleNames, muscles, type Muscle } from '../../shared/training-progress.ts';
import { addAccessibleExercise } from '../../shared/recommendations.ts';
import { rankBigGroups } from '../../shared/big-groups.ts';
import { BigGroupsCard } from '../components/BigGroups.tsx';
import { Icon } from '../components/Icon.tsx';
import { useWout } from '../lib/store.tsx';
import { go, useCatalog } from '../lib/hooks.ts';
import { ago, lb } from '../lib/format.ts';
import { BodyMap } from '../components/BodyMap.tsx';

const DAY = 86_400_000;
const PERIODS = { 7: { label: '7 days', scale: [5, 10] as [number, number] }, 30: { label: '30 days', scale: [15, 30] as [number, number] } };

/** Sets by muscle: body map (workload only), the Balance row, then every trained muscle with a bar. */
export function MusclesTab() {
  const { state, update } = useWout();
  const { catalog, name } = useCatalog();
  const [days, setDays] = useState<7 | 30>(7);
  const [open, setOpen] = useState<Muscle | null>(null);
  const now = Date.now();
  const work = useMemo(() => muscleTraining(state, catalog, now - days * DAY, now, true), [state, catalog, days]);
  const bigGroups = useMemo(() => rankBigGroups(state, catalog, now), [state, catalog]);
  const sets = Object.fromEntries(muscles.map(m => [m, work.entries[m].sets])) as Record<Muscle, number>;
  const ranked = muscles.filter(m => sets[m] > 0).sort((a, b) => sets[b] - sets[a]);
  const max = Math.max(1, ...ranked.map(m => sets[m]));
  const { scale } = PERIODS[days];

  const add = (id: string) => { if (update(s => addAccessibleExercise(s, id))) go('workout'); };
  const summary = ranked.length ? `Most trained: ${ranked.slice(0, 3).map(m => `${muscleNames[m]} ${lb(sets[m])} sets`).join(', ')}.` : 'No training logged in this period.';

  return (
    <>
      <section className="pg-card pg-map-card">
        <div className="pg-card-head">
          <h2 className="pg-card-kicker">Sets by muscle</h2>
          <label className="pg-select">
            <span className="sr-only">Period</span>
            <select value={days} onChange={e => setDays(Number(e.target.value) as 7 | 30)}>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </select>
            <Icon name="chevronDown" size={15} stroke={2.4} />
          </label>
        </div>
        <BodyMap sex={state.profile.sex} sets={sets} scale={scale} label={`Front and back body map. ${summary}`} />
        <div className="pg-heat-legend">
          <span><i className="h0" />0</span>
          <span><i className="h1" />1–{scale[0] - 1}</span>
          <span><i className="h2" />{scale[0]}–{scale[1] - 1}</span>
          <span><i className="h3" />{scale[1]}+ sets</span>
        </div>
      </section>

      <BigGroupsCard groups={bigGroups} onAdd={add} />

      {ranked.length > 0 ? (
        <section className="pg-list" aria-label={`Sets by muscle, last ${PERIODS[days].label}`}>
          {ranked.map(m => {
            const entry = work.entries[m];
            const isOpen = open === m;
            return (
              <div key={m} className="pg-muscle">
                <button className="pg-row" onClick={() => setOpen(isOpen ? null : m)} aria-expanded={isOpen}>
                  <span className="grow">
                    <span className="pg-row-t ellipsis">{muscleNames[m]}</span>
                    <span className="pg-bar" role="img" aria-label={`${lb(entry.sets)} sets`}><i style={{ width: `${(entry.sets / max) * 100}%` }} /></span>
                  </span>
                  <span className="pg-muscle-sets">{lb(entry.sets)} sets</span>
                </button>
                {isOpen && (
                  <div className="pg-muscle-detail">
                    <div>Last trained {ago(entry.last)}.</div>
                    {Object.entries(entry.exercises).sort((a, b) => b[1] - a[1]).map(([id, v]) => (
                      <div key={id} className="pg-muscle-ex"><span className="ellipsis">{name(id)}</span><span>{lb(v)}</span></div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ) : (
        <div className="pg-card empty"><strong>Nothing logged in the last {PERIODS[days].label}</strong>Finished sets credit primary movers 1 set and supporting muscles ½.</div>
      )}
      {ranked.length > 0 && <p className="pg-foot">
        Primary movers get 1 set, supporting muscles ½. Later exercises for the same body region on one day count 85% then 75%. This is a workload estimate, not a recovery model.
      </p>}
    </>
  );
}
