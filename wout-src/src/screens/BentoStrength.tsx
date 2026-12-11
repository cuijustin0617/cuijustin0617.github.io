import { useState } from 'react';
import type { strengthLeaderboard } from '../../shared/strength.ts';
import { useWout } from '../lib/store.tsx';
import { shortDate } from '../lib/format.ts';
import { FEATURED_MAX, pickFeatured, useFeaturedLifts } from '../lib/featured.ts';
import { LiftRow, LiftSheet, RankedTrack, StrengthRing, hasPct, maxParts, maxText, pctText, ringLabel, ringText, setLabel, type Ranked } from '../components/LiftRow.tsx';
import { Sheet } from '../components/Sheet.tsx';

type Board = ReturnType<typeof strengthLeaderboard>;

/**
 * Strength list (all themes): a tinted "Top lift" hero with ring + level track, two tiles for the next
 * featured lifts, then every other ranked lift as rows in one card. Featured lifts are customisable.
 */
export function StrengthList({ board, sexLabel }: { board: Board; sexLabel: string }) {
  const { user } = useWout();
  const [chosen, setChosen] = useFeaturedLifts(user.id);
  const [detail, setDetail] = useState<Ranked | null>(null);
  const [editing, setEditing] = useState(false);
  const featured = pickFeatured(board.ranked, chosen);
  const [top, ...tiles] = featured;
  const rest = board.ranked.filter(r => !featured.includes(r));

  return (
    <>
      {top && <TopLift r={top} kicker={chosen?.length ? 'Featured lift' : 'Top lift'} onOpen={() => setDetail(top)} />}

      {tiles.length > 0 && (
        <div className="pg-tiles">
          {tiles.map((r, i) => {
            const m = maxParts(r);
            return (
              <button key={r.exercise.id} className={'lift pg-tile ' + (i === 0 ? 'a' : 'b')} onClick={() => setDetail(r)}>
                <span className="pg-tile-name ellipsis">{r.exercise.name}</span>
                <span className="pg-tile-big">{hasPct(r) ? `${pctText(r)}%` : <span className="pg-tile-tier">{r.percentile.level}</span>}</span>
                <span className="pg-tile-sub">
                  {m.num} {m.unit === 'lb per hand' ? 'lb' : m.unit} · {setLabel(r)} · {r.rankingKind === 'proxy' ? <span className="pg-est">estimate</span> : r.rankingKind === 'tier' ? 'provisional' : r.percentile.level}
                </span>
                <RankedTrack r={r} />
              </button>
            );
          })}
        </div>
      )}

      <div className="section-label pg-head">
        <h2>{rest.length ? 'All lifts' : 'Featured lifts'}</h2>
        <button className="pg-link" onClick={() => setEditing(true)}>Customize</button>
      </div>

      {rest.length > 0 && (
        <section className="pg-list" aria-label="All lifts">
          {rest.map(r => <LiftRow key={r.exercise.id} r={r} onOpen={() => setDetail(r)} />)}
        </section>
      )}

      {board.unranked.length > 0 && (
        <>
          <div className="section-label pg-head"><h2>Not ranked</h2></div>
          <section className="pg-list">
            {board.unranked.map(u => (
              <div key={u.exercise.id} className="pg-row">
                <span className="grow"><span className="pg-row-t ellipsis">{u.exercise.name}</span><span className="pg-row-s">{u.reason}</span></span>
              </div>
            ))}
          </section>
        </>
      )}

      {detail && <LiftSheet r={detail} sexLabel={sexLabel} onClose={() => setDetail(null)} />}
      {editing && <FeaturedEditor ranked={board.ranked} chosen={chosen} onSave={setChosen} onClose={() => setEditing(false)} />}
    </>
  );
}

function TopLift({ r, kicker, onOpen }: { r: Ranked; kicker: string; onOpen: () => void }) {
  const m = maxParts(r);
  return (
    <button className="lift pg-hero pg-top" onClick={onOpen} aria-label={`${kicker}: ${r.exercise.name}, est. 1RM ${maxText(r)}, ${hasPct(r) ? `${pctText(r)} percentile, ` : ''}${r.percentile.level}. Show details`}>
      <span className="pg-hero-head">
        <span className="grow">
          <span className="pg-kicker">{kicker}</span>
          <span className="pg-hero-name">{r.exercise.name}</span>
          <span className="pg-big">{m.num}<span> {m.unit} est. 1RM</span></span>
          <span className="pg-hero-sub">
            Best set {setLabel(r)} · {shortDate(r.at)}
            {r.rankingKind === 'proxy' && <span className="pg-est"> · estimate</span>}
            {r.rankingKind === 'tier' && ` · ${r.percentile.level} (provisional)`}
          </span>
        </span>
        <StrengthRing value={r.percentile.value} text={ringText(r)} label={ringLabel(r)} />
      </span>
      <RankedTrack r={r} showLabels />
    </button>
  );
}

/** Pick up to three lifts in order: 1 = top card, 2–3 = tiles. */
function FeaturedEditor({ ranked, chosen, onSave, onClose }: { ranked: Ranked[]; chosen: string[] | null; onSave: (ids: string[] | null) => void; onClose: () => void }) {
  const [picks, setPicks] = useState<string[]>(() => (chosen?.length ? chosen : pickFeatured(ranked, null).map(r => r.exercise.id)));
  const toggle = (id: string) => setPicks(p => (p.includes(id) ? p.filter(x => x !== id) : p.length < FEATURED_MAX ? [...p, id] : p));
  return (
    <Sheet title="Featured lifts" onClose={onClose}>
      <div className="small muted">Tap lifts in the order you want them: 1 is the top card, 2 and 3 are the tiles. Saved on this device.</div>
      <div className="pg-list">
        {ranked.map(r => {
          const n = picks.indexOf(r.exercise.id);
          return (
            <button key={r.exercise.id} className="pg-row" onClick={() => toggle(r.exercise.id)} aria-pressed={n >= 0}
              disabled={n < 0 && picks.length >= FEATURED_MAX}>
              <span className={'pick-badge' + (n >= 0 ? ' on' : '')}>{n >= 0 ? n + 1 : ''}</span>
              <span className="grow"><span className="pg-row-t ellipsis">{r.exercise.name}</span><span className="pg-row-s">{maxText(r)} · {hasPct(r) ? `${pctText(r)}% · ` : ''}{r.percentile.level}</span></span>
            </button>
          );
        })}
      </div>
      <div className="pg-sheet-actions">
        <button className="btn tonal" onClick={() => { onSave(null); onClose(); }}>Automatic</button>
        <button className="btn primary" disabled={!picks.length} onClick={() => { onSave(picks); onClose(); }}>Save</button>
      </div>
    </Sheet>
  );
}
