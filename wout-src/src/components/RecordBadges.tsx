import type { RecordCategories } from '../../shared/records.ts';
import { Icon, type IconName } from './Icon.tsx';

const ORDER: { key: keyof RecordCategories; icon: IconName; label: string }[] = [
  { key: 'strength', icon: 'trophy', label: 'strength record' },
  { key: 'milestone', icon: 'milestone', label: 'milestone' },
  { key: 'volume', icon: 'volume', label: 'volume record' },
  { key: 'goal', icon: 'target', label: 'goal reached' },
  { key: 'streak', icon: 'flame', label: 'consistency streak' },
];

/** One small chip per record category (with a count when > 1). */
export function RecordBadges({ c }: { c: RecordCategories }) {
  const items = ORDER.filter(o => (o.key === 'streak' ? c.streak : (c[o.key] as number) > 0));
  if (!items.length) return null;
  const label = items.map(o => (o.key === 'streak' ? o.label : `${c[o.key]} ${o.label}${(c[o.key] as number) > 1 ? 's' : ''}`)).join(', ');
  return (
    <span className="rec-badges" role="img" aria-label={label} title={label}>
      {items.map(o => (
        <span key={o.key} className={'rec-chip ' + o.key}>
          <Icon name={o.icon} size={13} stroke={2.4} />
          {o.key !== 'streak' && (c[o.key] as number) > 1 && <b>{c[o.key] as number}</b>}
        </span>
      ))}
    </span>
  );
}
