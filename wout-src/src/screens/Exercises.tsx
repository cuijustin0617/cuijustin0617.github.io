import { useMemo, useState, type ReactNode } from 'react';
import { favoriteExerciseIds, rankExercises, type Exercise } from '../../shared/workout.ts';
import { accessibleExerciseIds } from '../../shared/recommendations.ts';
import { equipmentKind, equipmentLabels, type EquipmentKind } from '../../shared/equipment.ts';
import { useWout } from '../lib/store.tsx';
import { go, useCatalog } from '../lib/hooks.ts';
import { Icon } from '../components/Icon.tsx';
import { CustomExerciseSheet } from '../components/CustomExerciseSheet.tsx';
import { ExerciseDetail, Star } from '../components/ExerciseDetail.tsx';

type Filter = { id: string; label: string; parts?: string[] };
const FILTERS: Filter[] = [
  { id: 'all', label: 'All' }, { id: 'favorites', label: 'Favorites' }, { id: 'recent', label: 'Recent' }, { id: 'frequent', label: 'Frequent' },
  { id: 'custom', label: 'Custom' },
  { id: 'chest', label: 'Chest', parts: ['Chest'] }, { id: 'back', label: 'Back', parts: ['Back'] }, { id: 'legs', label: 'Legs', parts: ['Legs'] },
  { id: 'shoulders', label: 'Shoulders', parts: ['Shoulders'] }, { id: 'arms', label: 'Arms', parts: ['Biceps', 'Triceps', 'Forearms'] },
  { id: 'core', label: 'Core', parts: ['Core'] },
];
const ICON: Record<EquipmentKind, 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight'> = {
  barbell: 'barbell', dumbbell: 'dumbbell', machine: 'machine', cable: 'cable', bars: 'bodyweight', bodyweight: 'bodyweight',
};
/** Tint of the equipment icon in "Your exercises", by body part. */
const tint = (e: Exercise) => (e.bodypart === 'Chest' ? 'a' : e.bodypart === 'Back' ? 'b' : e.bodypart === 'Legs' ? 'c' : ['Shoulders', 'Biceps', 'Triceps', 'Forearms'].includes(e.bodypart) ? 'd' : 'n');
const MOST_USED = 5;

export function ExercisesScreen() {
  const { state, update } = useWout();
  const { catalog } = useCatalog();
  const [tab, setTab] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(60);
  const [detail, setDetail] = useState<Exercise | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const searching = !!query.trim();
  const filter = FILTERS.find(f => f.id === tab) ?? FILTERS[0];
  const mode = searching || filter.parts || tab === 'custom' ? 'all' : tab;
  const list = useMemo(() => rankExercises(catalog, state, mode, query)
    .filter(e => searching || (tab !== 'custom' || !!e.custom) && (!filter.parts || filter.parts.includes(e.bodypart))), [catalog, state, mode, query, tab]);
  // Times logged (workouts), for "Your exercises" and the row meta.
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const s of [...state.history, ...(state.active ? [state.active] : [])]) {
      for (const id of new Set(s.exercises.filter(e => e.sets.some(x => x.done && x.reps > 0)).map(e => e.exerciseId))) c.set(id, (c.get(id) ?? 0) + 1);
    }
    return c;
  }, [state]);
  const mostUsed = useMemo(() => (tab === 'all' && !searching ? rankExercises(catalog, state, 'frequent', '').slice(0, MOST_USED) : []), [catalog, state, tab, searching]);
  const favorites = favoriteExerciseIds(state);
  const access = accessibleExerciseIds(state);
  const ordered = tab === 'recent' || tab === 'frequent' || tab === 'favorites' || searching;
  const alpha = useMemo(() => (ordered ? list : [...list].sort((a, b) => a.name.localeCompare(b.name))), [list, ordered]);
  const shown = alpha.slice(0, limit);

  const toggleFav = (id: string) => update(s => ({ ...s, favorites: s.favorites.includes(id) ? s.favorites.filter(f => f !== id) : [...s.favorites, id] }));
  const back = () => { if (window.history.length > 1) window.history.back(); else go('workout'); };

  const row = (e: Exercise, tinted: boolean) => {
    const n = counts.get(e.id) ?? 0;
    const fav = state.favorites.includes(e.id);
    return (
      <div key={e.id} className="ex-row">
        <button className="ex-row-main" onClick={() => setDetail(e)}>
          <span className={'ex-icon ' + (tinted ? tint(e) : 'n')}><Icon name={ICON[equipmentKind(e)]} size={20} /></span>
          <span className="grow">
            <span className="pg-row-t ellipsis">{e.name}{e.custom && <span className="custom-tag">Custom</span>}</span>
            <span className="pg-row-s ellipsis">{e.bodypart} · {equipmentLabels[equipmentKind(e)]}{n ? ` · ${n} workout${n === 1 ? '' : 's'}` : ''}{!n && access.has(e.id) ? ' · available' : ''}</span>
          </span>
        </button>
        <button className={'ex-star' + (fav ? ' on' : favorites.has(e.id) ? ' auto' : '')} onClick={() => toggleFav(e.id)} aria-pressed={fav}
          aria-label={fav ? `Remove ${e.name} from favorites` : `Add ${e.name} to favorites`}><Star filled={fav} size={19} /></button>
      </div>
    );
  };

  // A–Z with letter headers (except for ordered views such as Recent or a search).
  const body: ReactNode[] = [];
  let letter = '';
  for (const e of shown) {
    const l = (e.name[0] ?? '#').toUpperCase();
    if (!ordered && l !== letter) { letter = l; body.push(<div key={'h-' + l} className="ex-letter" aria-hidden="true">{l}</div>); }
    body.push(row(e, false));
  }

  return (
    <>
      <div className="ex-top">
        <button className="pg-round" onClick={back} aria-label="Back"><Icon name="chevronLeft" size={20} stroke={2.4} /></button>
        <button className="btn sm tonal" onClick={() => setCreating(query.trim())}><Icon name="plus" size={15} stroke={2.6} />New exercise</button>
      </div>
      <h1 className="title ex-title">Exercises</h1>
      <label className="ex-search">
        <Icon name="search" size={19} />
        <input type="search" placeholder={`Search ${catalog.length} exercises`} value={query} onChange={e => { setQuery(e.target.value); setLimit(60); }} aria-label="Search exercises" />
      </label>
      {!searching && (
        <div className="ex-filters" role="tablist" aria-label="Filter">
          {FILTERS.map(f => <button key={f.id} role="tab" aria-selected={tab === f.id} onClick={() => { setTab(f.id); setLimit(60); }}>{f.label}</button>)}
        </div>
      )}

      {mostUsed.length > 0 && (
        <>
          <div className="section-label pg-head"><h2>Your exercises</h2><span>Most used</span></div>
          <section className="pg-list ex-list">{mostUsed.map(e => row(e, true))}</section>
        </>
      )}

      {list.length > 0 && (
        <div className="section-label pg-head">
          <h2>{searching ? 'Results' : tab === 'all' ? 'All exercises' : filter.label}</h2>
          <span>{ordered ? (searching ? `${list.length}` : tab === 'recent' ? 'Latest first' : tab === 'frequent' ? 'Most logged' : 'Recent first') : 'A–Z'}</span>
        </div>
      )}
      {list.length === 0 && <div className="pg-card empty"><strong>Nothing here yet</strong>{query ? 'Try another search.' : tab === 'custom' ? 'Create one with New exercise.' : 'Log workouts to fill this list.'}</div>}
      {list.length > 0 && <section className="pg-list ex-list">{body}</section>}
      {list.length > limit && <button className="btn tonal" style={{ alignSelf: 'center' }} onClick={() => setLimit(l => l + 80)}>Show more ({list.length - limit})</button>}
      {list.length === 0 && searching && <button className="btn tonal" style={{ alignSelf: 'center' }} onClick={() => setCreating(query.trim())}><Icon name="plus" size={16} stroke={2.6} />Create “{query.trim()}”</button>}
      {detail && <ExerciseDetail exercise={detail} onClose={() => setDetail(null)} />}
      {creating !== null && <CustomExerciseSheet initialName={creating} onClose={() => setCreating(null)} />}
    </>
  );
}
