import { useMemo, useState } from 'react';
import { strengthLeaderboard, latestBodyweight, logBodyweight } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { NumberInput } from '../components/ExerciseCard.tsx';
import { ExercisesButton, ProfileButton } from './Workout.tsx';
import { MusclesTab } from './Muscles.tsx';
import { WeightTab } from './Weight.tsx';
import { GoalsTab } from './Goals.tsx';
import { StrengthList } from './BentoStrength.tsx';
import { StrengthGrid, ViewToggle, useStrengthView } from '../components/StrengthGrid.tsx';
import { fmtBw } from '../lib/units.ts';

const TABS = [['weight', 'Weight'], ['strength', 'Strength'], ['muscles', 'Muscles'], ['goals', 'Goals']] as const;

export function ProgressScreen({ tab }: { tab: string }) {
  const current = TABS.some(([id]) => id === tab) ? tab : 'strength';
  return (
    <>
      <div className="topbar pg-top">
        <h1 className="title">Progress</h1>
        <div className="pg-top-actions">
          <ExercisesButton />
          <ProfileButton />
        </div>
      </div>
      <div className="pg-seg" role="tablist" aria-label="Progress views">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={current === id} onClick={() => { window.location.hash = '/progress/' + id; }}>{label}</button>
        ))}
      </div>
      {current === 'weight' && <WeightTab />}
      {current === 'strength' && <StrengthTab />}
      {current === 'muscles' && <MusclesTab />}
      {current === 'goals' && <GoalsTab />}
    </>
  );
}

function StrengthTab() {
  const { state, update } = useWout();
  const { catalog } = useCatalog();
  const board = useMemo(() => strengthLeaderboard(state, catalog), [state, catalog]);
  const bw = latestBodyweight(state);
  const sexLabel = state.profile.sex === 'male' ? 'Men' : 'Women';
  const [draft, setDraft] = useState(0);
  const [view, setView] = useStrengthView();

  if (!bw) {
    return (
      <section className="pg-card">
        <h2 className="pg-card-title">Log your bodyweight to rank lifts</h2>
        <div className="pg-meta" style={{ margin: '2px 0 12px' }}>Strength standards depend on bodyweight. Stored in pounds.</div>
        <div className="row">
          <NumberInput className="input" value={draft} onCommit={setDraft} label="Bodyweight in pounds" max={1500} />
          <button className="btn primary" disabled={!draft} onClick={() => update(s => logBodyweight(s, draft))}>Log bodyweight</button>
        </div>
      </section>
    );
  }

  const ranked = board.ranked.length > 0;
  const bar = (
    <div className="pg-strength-bar">
      <a href="#/profile" className="pg-who" title="Change in Profile">{sexLabel} · {fmtBw(bw, 0)} bodyweight</a>
      {ranked && <ViewToggle view={view} onChange={setView} />}
    </div>
  );

  if (!ranked) {
    return (
      <>
        {bar}
        <div className="pg-card empty"><strong>No ranked lifts yet</strong>Complete a set of 1–30 reps on a lift with standards to see where you stand.</div>
        {board.unranked.length > 0 && <div className="pg-grid-note">Not ranked yet: {board.unranked.map(u => u.exercise.name).join(', ')}</div>}
      </>
    );
  }
  if (view === 'grid') {
    return (
      <>
        {bar}
        <StrengthGrid ranked={board.ranked} sexLabel={sexLabel} />
        {board.unranked.length > 0 && <div className="pg-grid-note">Not ranked: {board.unranked.map(u => u.exercise.name).join(', ')}</div>}
      </>
    );
  }
  return <>{bar}<StrengthList board={board} sexLabel={sexLabel} /></>;
}
