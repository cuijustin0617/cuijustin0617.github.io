import { useMemo, useState } from 'react';
import { rankExercises, favoriteExerciseIds, getPreviousSets, type Exercise, type WorkoutState } from '../../shared/workout.ts';
import { equipmentKind, type EquipmentKind } from '../../shared/equipment.ts';
import { isAddedWeight, isAssisted } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { useCatalog } from '../lib/hooks.ts';
import { ago, setText } from '../lib/format.ts';
import { Sheet } from './Sheet.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { CustomExerciseSheet } from './CustomExerciseSheet.tsx';

/** Muscle-group filter chips → catalog body parts. */
const PARTS: [string, string[]][] = [
  ['Chest', ['Chest']], ['Back', ['Back']], ['Shoulders', ['Shoulders']], ['Legs', ['Legs']],
  ['Arms', ['Biceps', 'Triceps', 'Forearms']], ['Core', ['Core']], ['Full body', ['Whole Body']],
];
const EQUIP_ICON: Record<EquipmentKind, IconName> = { barbell: 'barbell', dumbbell: 'dumbbell', machine: 'machine', cable: 'cable', bars: 'bodyweight', bodyweight: 'bodyweight' };
/** Icon tint by body part, so lists scan by muscle group. */
const TINT: Record<string, string> = { Chest: 'lilac', Biceps: 'lilac', Triceps: 'lilac', Forearms: 'lilac', Back: 'sky', Core: 'sky', Legs: 'mint', 'Whole Body': 'mint', Shoulders: 'peach' };
const RECENT_COUNT = 6;
const byName = (a: Exercise, b: Exercise) => a.name.localeCompare(b.name);

/** Pick one exercise: tap a row to add it. Search, Recent / Favorites / muscle-group filters, or create a custom one. */
export function ExercisePicker({ title = 'Add exercise', onPick, onClose, exclude = [] }: {
  title?: string; onPick: (id: string) => void; onClose: () => void; exclude?: string[];
}) {
  const { state, update } = useWout();
  const { catalog } = useCatalog();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const q = query.trim();
  const keep = (e: Exercise) => !exclude.includes(e.id);
  const recent = useMemo(() => rankExercises(catalog, state, 'recent', '').filter(keep), [catalog, state, exclude]);
  const [filter, setFilter] = useState<string>(() => (state.history.length ? 'recent' : 'all'));
  const hasCustom = (state.customExercises ?? []).length > 0;
  const favorites = favoriteExerciseIds(state);
  const toggleFavorite = (id: string) => update(s => ({ ...s, favorites: s.favorites.includes(id) ? s.favorites.filter(f => f !== id) : [...s.favorites, id] }));

  const groups = useMemo((): { label: string | null; items: Exercise[] }[] => {
    if (q) return [{ label: null, items: rankExercises(catalog, state, 'all', q).filter(keep) }];
    if (filter === 'favorites') return [{ label: 'Favorites', items: rankExercises(catalog, state, 'favorites', '').filter(keep) }];
    if (filter === 'custom') return [{ label: 'Custom', items: catalog.filter(e => e.custom && keep(e)).sort(byName) }];
    const part = PARTS.find(([label]) => label === filter);
    if (part) {
      const inPart = (e: Exercise) => part[1].includes(e.bodypart);
      const top = recent.filter(inPart).slice(0, RECENT_COUNT);
      return [{ label: 'Recent', items: top }, { label: 'A–Z', items: catalog.filter(e => inPart(e) && keep(e) && !top.includes(e)).sort(byName) }];
    }
    if (filter === 'recent') {
      const top = recent.slice(0, RECENT_COUNT);
      return [{ label: 'Recent', items: top }, { label: 'A–Z', items: catalog.filter(e => keep(e) && !top.includes(e)).sort(byName) }];
    }
    return [{ label: 'A–Z', items: catalog.filter(keep).sort(byName) }];
  }, [catalog, state, q, filter, recent, exclude]);
  const count = groups.reduce((n, g) => n + g.items.length, 0);
  const exact = groups.some(g => g.items.some(e => e.name.toLowerCase() === q.toLowerCase()));

  const chips: [string, string][] = [
    ...(recent.length ? [['recent', 'Recent'] as [string, string]] : []),
    ['favorites', 'Favorites'],
    ...PARTS.map(([label]) => [label, label] as [string, string]),
    ...(hasCustom ? [['custom', 'Custom'] as [string, string]] : []),
  ];
  const subtitle = (e: Exercise) => {
    const last = recent.includes(e) ? getPreviousSets(state, e.id).filter(s => s.reps > 0).at(0) : undefined;
    if (last) {
      const kind = isAssisted(e) ? 'assisted' : isAddedWeight(e) ? 'added' : 'plain';
      const at = lastDone(state, e.id);
      return `Last ${setText(last.weight, last.reps, kind)}${at ? ` · ${ago(at)}` : ''}`;
    }
    return `${e.category} · ${e.bodypart}${isAssisted(e) ? ' · enter the assist' : ''}`;
  };

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="search xp-search">
        <Icon name="search" size={18} stroke={2.3} />
        <input className="input on-surface" type="search" placeholder={`Search ${catalog.length} exercises`} value={query} onChange={e => setQuery(e.target.value)} autoFocus aria-label="Search exercises" />
      </div>
      {!q && (
        <div className="chips xp-filters" role="group" aria-label="Filter exercises">
          {chips.map(([id, label]) => (
            <button key={id} className="wk-chip" aria-pressed={filter === id} onClick={() => setFilter(f => (f === id ? 'all' : id))}>
              {id === 'favorites' && <Star filled={filter === id} size={14} />}{label}
            </button>
          ))}
        </div>
      )}
      {q && !exact && (
        <button className="xp-create" onClick={() => setCreating(true)}>
          <span className="xp-ico t-lilac" aria-hidden="true"><Icon name="plus" size={18} stroke={2.6} /></span>
          <span className="grow"><span className="t">Create “{q}”</span><span className="s">Save it as a custom exercise</span></span>
        </button>
      )}
      {count === 0 ? (
        <div className="empty"><strong>No matches</strong>{filter === 'favorites' && !q ? 'Tap the star on any exercise to keep it here.' : 'Try another search.'}</div>
      ) : groups.filter(g => g.items.length).map(g => (
        <div key={g.label ?? 'results'} className="xp-group">
          {g.label && <div className="xp-label">{g.label}</div>}
          <div className="xp-list">
            {g.items.map(e => (
              <div key={e.id} className="xp-row">
                <button className="xp-pick" onClick={() => onPick(e.id)}>
                  <span className={`xp-ico t-${TINT[e.bodypart] ?? 'sky'}`} aria-hidden="true"><Icon name={EQUIP_ICON[equipmentKind(e)]} size={20} stroke={2.1} /></span>
                  <span className="grow">
                    <span className="t">{e.name}{e.custom && <span className="custom-tag">Custom</span>}</span>
                    <span className="s">{subtitle(e)}</span>
                  </span>
                  <span className="xp-add" aria-hidden="true"><Icon name="plus" size={16} stroke={2.6} /></span>
                </button>
                <button className={'xp-fav' + (favorites.has(e.id) ? ' on' : '')} onClick={() => toggleFavorite(e.id)} aria-pressed={favorites.has(e.id)}
                  aria-label={(favorites.has(e.id) ? 'Unfavorite ' : 'Favorite ') + e.name}>
                  <Star filled={favorites.has(e.id)} size={18} />
                </button>
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="xp-foot">
        <button className="btn ghost" onClick={() => setCreating(true)}><Icon name="plus" size={16} stroke={2.4} />Custom exercise</button>
      </div>
      {creating && <CustomExerciseSheet initialName={q} onClose={() => setCreating(false)} onSaved={id => onPick(id)} />}
    </Sheet>
  );
}

function Star({ filled, size }: { filled: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8-4.3-4.1 5.9-.8z" />
    </svg>
  );
}

/** When an exercise was last done (completed sets only, nothing in the future). */
function lastDone(state: WorkoutState, id: string) {
  const now = Date.now();
  let best = 0;
  for (const session of [...state.history, ...(state.active ? [state.active] : [])]) for (const logged of session.exercises) {
    if (logged.exerciseId !== id) continue;
    for (const set of logged.sets) {
      if (!set.done || set.reps < 1) continue;
      const at = set.completedAt ?? session.finishedAt ?? session.startedAt;
      if (at <= now && at > best) best = at;
    }
  }
  return best || null;
}
