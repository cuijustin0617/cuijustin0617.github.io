import { useMemo, useState } from 'react';
import { benchmarkFor, levels, type Exercise } from '../../shared/workout.ts';
import { addAccessibleExercise, automaticAccessIds } from '../../shared/recommendations.ts';
import { bodyweightStandards, effectiveLoad, isAddedWeight, isAssisted, latestBodyweight, oneRepMax, strengthLeaderboard } from '../../shared/strength.ts';
import { exerciseMuscles, exerciseTrend, muscleNames, trainingSessions, setTime, type Muscle } from '../../shared/training-progress.ts';
import { equipmentKind, equipmentLabels } from '../../shared/equipment.ts';
import { useWout } from '../lib/store.tsx';
import { go, useCatalog } from '../lib/hooks.ts';
import { dayLabel, lb, setText, shortDate, whole } from '../lib/format.ts';
import { fmtBw } from '../lib/units.ts';
import { Sheet } from './Sheet.tsx';
import { LineChart } from './LineChart.tsx';
import { Icon } from './Icon.tsx';
import { CustomExerciseSheet } from './CustomExerciseSheet.tsx';
import { LevelTrack, StrengthRing, hasPct, maxParts, pctText, ringLabel, ringText } from './LiftRow.tsx';

const DAY = 86_400_000;
const RECENT = 3;

/** Every logged appearance of one exercise, newest first, with its finished sets. */
function appearances(state: ReturnType<typeof useWout>['state'], id: string) {
  const out: { at: number; sets: { weight: number; reps: number; at: number }[] }[] = [];
  for (const session of trainingSessions(state)) {
    const sets = session.exercises.filter(e => e.exerciseId === id).flatMap(e => e.sets)
      .filter(s => s.done && s.reps > 0).map(s => ({ weight: s.weight, reps: s.reps, at: setTime(session, s.completedAt) }))
      .filter(s => s.at <= Date.now());
    if (sets.length) out.push({ at: session.finishedAt ?? session.startedAt, sets });
  }
  return out.sort((a, b) => b.at - a.at);
}

/**
 * Exercise detail sheet: equipment / muscle chips, est. 1RM hero with ring and level track, an est. 1RM
 * chart, three record tiles, recent sessions and one main "Add to workout" button.
 */
export function ExerciseDetail({ exercise, onClose }: { exercise: Exercise; onClose: () => void }) {
  const { state, update } = useWout();
  const { catalog } = useCatalog();
  const [editing, setEditing] = useState(false);
  const [allSessions, setAllSessions] = useState(false);
  const now = Date.now();
  const bw = latestBodyweight(state);
  const sex = state.profile.sex;
  const explicitFav = state.favorites.includes(exercise.id);
  const autoAccess = automaticAccessIds(state).has(exercise.id);
  const marked = (state.accessibleExercises ?? []).includes(exercise.id);
  const added = isAddedWeight(exercise);
  const assisted = isAssisted(exercise);
  const kind = assisted ? 'assisted' : added ? 'added' : 'plain';

  const ranked = useMemo(() => strengthLeaderboard(state, catalog).ranked.find(r => r.exercise.id === exercise.id) ?? null, [state, catalog, exercise.id]);
  const trend = useMemo(() => exerciseTrend(state, exercise, 'max'), [state, exercise]);
  const recentTrend = trend.filter(p => p.at >= now - 90 * DAY);
  const delta = recentTrend.length > 1 ? recentTrend.at(-1)!.value - recentTrend[0].value : null;
  const logs = useMemo(() => appearances(state, exercise.id), [state, exercise.id]);

  const standards = bw ? bodyweightStandards(exercise, sex, bw) : null;
  const fallback = benchmarkFor(exercise, sex, bw);
  const anchors = ranked?.standards ?? standards?.values ?? fallback.values ?? null;
  const labels = exercise.benchmarkTier?.labels ?? levels;
  const muscles = Object.entries(exerciseMuscles(exercise)).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  const muscleChip = muscles.slice(0, 3).map(([m]) => muscleNames[m as Muscle]).join(' · ');

  // Records: heaviest load, best session volume (or most reps for bodyweight lifts), best est. 1RM set.
  const records = useMemo(() => {
    let heaviest: { weight: number; reps: number; at: number } | null = null;
    let bestSet: { weight: number; reps: number; at: number; e: number } | null = null;
    let volume: { value: number; at: number } | null = null;
    for (const log of logs) {
      const total = log.sets.reduce((sum, s) => sum + (added ? s.reps : s.weight * s.reps), 0);
      if (!volume || total > volume.value) volume = { value: total, at: log.at };
      for (const s of log.sets) {
        const load = effectiveLoad(exercise, s.weight);
        if (!heaviest || load > effectiveLoad(exercise, heaviest.weight) || load === effectiveLoad(exercise, heaviest.weight) && s.reps > heaviest.reps) heaviest = s;
        const e = oneRepMax(Math.max(0, load + (added ? bw ?? 0 : 0)), s.reps);
        if (e !== null && (!bestSet || e > bestSet.e)) bestSet = { ...s, e };
      }
    }
    const best = ranked ? { weight: ranked.set.weight, reps: ranked.set.reps, at: ranked.at } : bestSet;
    return { heaviest, volume, best };
  }, [logs, ranked, exercise, added, bw]);

  const toggleFav = () => update(s => ({ ...s, favorites: explicitFav ? s.favorites.filter(f => f !== exercise.id) : [...s.favorites, exercise.id] }));
  const toggleAccess = () => update(s => {
    const cur = s.accessibleExercises ?? [];
    return { ...s, accessibleExercises: marked ? cur.filter(x => x !== exercise.id) : [...cur, exercise.id] };
  });
  const addToWorkout = () => { if (update(s => addAccessibleExercise(s, exercise.id))) { onClose(); go('workout'); } };
  const shown = allSessions ? logs : logs.slice(0, RECENT);
  const setLine = (s: { weight: number; reps: number }) => (added && !s.weight ? `BW×${s.reps}` : setText(s.weight, s.reps, kind).replace(' × ', '×'));

  const hero = (() => {
    if (ranked) {
      const m = maxParts(ranked);
      const level = ranked.rankingKind === 'tier' ? `${ranked.percentile.level} (provisional)` : `${ranked.percentile.level} · stronger than ${pctText(ranked)}%`;
      return { num: m.num, unit: m.unit, sub: level, est: ranked.rankingKind === 'proxy', value: ranked.estimatedMax };
    }
    const best = trend.length ? trend.reduce((a, b) => (b.value > a.value ? b : a)) : null;
    if (best) return { num: added ? (best.value >= 0 ? '+' : '') + lb(best.value, 0) : lb(best.value, 0), unit: added ? 'lb added' : 'lb', sub: anchors ? 'Log your bodyweight to rank it' : 'No strength standards for this lift', est: false, value: best.value };
    return null;
  })();

  return (
    <Sheet title={exercise.name} onClose={onClose}
      actions={<button className={'icon-btn round sm ex-fav' + (explicitFav ? ' on' : '')} onClick={toggleFav} aria-pressed={explicitFav} aria-label="Favorite"><Star filled={explicitFav} size={18} /></button>}>
      <section className="pg-hero ex-hero">
        <div className="ex-chips">
          <span>{equipmentLabels[equipmentKind(exercise)]}</span>
          {muscleChip && <span>{muscleChip}</span>}
          {exercise.custom && <span>Custom</span>}
        </div>
        {hero ? (
          <div className="pg-hero-head">
            <div className="grow">
              <div className="pg-kicker">Est. 1RM{hero.est && <span className="pg-est"> · estimate</span>}</div>
              <div className="pg-big xl">{hero.num}<span> {hero.unit}</span></div>
              <div className="pg-hero-sub">{hero.sub}</div>
            </div>
            {ranked && <StrengthRing value={ranked.percentile.value} text={ringText(ranked)} label={ringLabel(ranked)} size={70} />}
          </div>
        ) : (
          <div>
            <div className="pg-kicker">Est. 1RM</div>
            <div className="pg-big">Not logged yet</div>
            <div className="pg-hero-sub">{anchors ? (standards ? `Thresholds for ${sex === 'male' ? 'men' : 'women'} at ${fmtBw(bw, 0)}` : fallback.label) : 'No strength standards for this lift'}</div>
          </div>
        )}
        {anchors && anchors.length > 1 && (
          <LevelTrack standards={anchors} value={hero && (ranked || standards) ? hero.value : null} labels={labels} showLabels
            est={!!ranked && ranked.rankingKind !== 'percentile'} added={added}
            label={ranked ? `${hasPct(ranked) ? `${pctText(ranked)} percentile, ` : ''}${ranked.percentile.level}` : 'Strength thresholds'} />
        )}
      </section>

      {trend.length > 0 && (
        <section className="pg-card pg-chart">
          <div className="pg-card-head">
            <h2 className="pg-card-kicker">Est. 1RM · 3 months</h2>
            {delta !== null && Math.round(delta) !== 0 && <span className={'pg-delta' + (delta < 0 ? ' down' : '')}>{delta > 0 ? '+' : '−'}{lb(Math.abs(delta), 0)} lb</span>}
          </div>
          <LineChart points={trend} since={now - 90 * DAY} label={`${exercise.name} estimated 1RM history`} height={110} />
        </section>
      )}

      {logs.length > 0 && (
        <div className="ex-records">
          {records.heaviest && (
            <div className="ex-record a">
              <div className="k">{assisted ? 'Least assist' : 'Heaviest'}</div>
              <div className="v">{added && !records.heaviest.weight ? 'BW' : `${assisted ? '' : added ? '+' : ''}${lb(records.heaviest.weight)} lb`}</div>
              <div className="s">× {records.heaviest.reps} · {shortDate(records.heaviest.at)}</div>
            </div>
          )}
          {records.volume && (
            <div className="ex-record b">
              <div className="k">{added ? 'Most reps' : 'Best volume'}</div>
              <div className="v">{whole(records.volume.value)}</div>
              <div className="s">{added ? 'reps' : 'lb'} · {shortDate(records.volume.at)}</div>
            </div>
          )}
          {records.best && (
            <div className="ex-record c">
              <div className="k">Best set</div>
              <div className="v">{setLine(records.best).replace('×', ' × ')}</div>
              <div className="s">{shortDate(records.best.at)}</div>
            </div>
          )}
        </div>
      )}

      {logs.length > 0 && (
        <>
          <div className="section-label pg-head">
            <h2>Recent sessions</h2>
            {logs.length > RECENT && <button className="pg-link" onClick={() => setAllSessions(o => !o)}>{allSessions ? 'Show less' : `All ${logs.length}`}</button>}
          </div>
          <section className="pg-list">
            {shown.map(log => (
              <div key={log.at} className="pg-row">
                <span className="grow">
                  <span className="pg-row-t">{dayLabel(log.at, now)}</span>
                  <span className="pg-row-s">{log.sets.map(setLine).join(' · ')}</span>
                </span>
              </div>
            ))}
          </section>
        </>
      )}

      <section className="pg-list ex-about">
        {muscles.length > 0 && (
          <div className="pg-row"><span className="grow"><span className="pg-row-t">Muscles credited</span>
            <span className="pg-row-s">{muscles.map(([m, c]) => `${muscleNames[m as Muscle]}${c === 1 ? '' : ' (½)'}`).join(' · ')}</span></span></div>
        )}
        {exercise.aliases.length > 0 && (
          <div className="pg-row"><span className="grow"><span className="pg-row-t">Also called</span><span className="pg-row-s">{exercise.aliases.slice(0, 4).join(', ')}</span></span></div>
        )}
        {(exercise.loadNote || exercise.benchmarkProxy) && (
          <div className="pg-row"><span className="grow"><span className="pg-row-t">Notes</span>
            <span className="pg-row-s">{[exercise.loadNote, exercise.benchmarkProxy?.note && `Estimate: ${exercise.benchmarkProxy.note}`].filter(Boolean).join(' ')}</span></span></div>
        )}
        <div className="pg-row">
          <span className="grow"><span className="pg-row-t">I can do this here</span><span className="pg-row-s">{autoAccess && !marked ? 'Automatic — you have logged it' : 'Shown first when you add exercises'}</span></span>
          <button className="switch" role="switch" aria-checked={marked || autoAccess} aria-label="I can do this here" onClick={toggleAccess} disabled={autoAccess && !marked} />
        </div>
        {exercise.custom && (
          <button className="pg-row" onClick={() => setEditing(true)}>
            <span className="grow pg-row-t">Edit custom exercise</span><Icon name="edit" size={17} />
          </button>
        )}
      </section>

      <div className="ex-add-bar">
        <button className="btn primary lg" onClick={addToWorkout}><Icon name="plus" size={18} stroke={2.6} />{state.active ? 'Add to workout' : 'Start with this'}</button>
      </div>
      {editing && <CustomExerciseSheet existing={(state.customExercises ?? []).find(c => c.id === exercise.id)} onClose={() => { setEditing(false); onClose(); }} />}
    </Sheet>
  );
}

export function Star({ filled, size = 18 }: { filled: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={filled ? 1.6 : 2} strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z" />
    </svg>
  );
}
