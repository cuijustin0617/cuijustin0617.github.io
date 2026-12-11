import type { RecordCategories } from '../../shared/records.ts';
import { Icon, type IconName } from './Icon.tsx';

const ORDER: { key: keyof RecordCategories; icon: IconName; label: string }[] = [
  { key: 'strength', icon: 'trophy', label: 'strength record' },
  { key: 'milestone', icon: 'milestone', label: 'milestone' },
  { key: 'volume', icon: 'volume', label: 'volume record' },
  { key: 'goal', icon: 'target', label: 'goal reached' },
  { key: 'streak', icon: 'flame', label: 'consistency streak' },
];

/** One combined record pill: icon + count per category (trophy + total when there are more than three). */
export function RecordBadges({ c }: { c: RecordCategories }) {
  const items = ORDER.filter(o => (o.key === 'streak' ? c.streak : (c[o.key] as number) > 0));
  if (!items.length) return null;
  const label = items.map(o => (o.key === 'streak' ? o.label : `${c[o.key]} ${o.label}${(c[o.key] as number) > 1 ? 's' : ''}`)).join(', ');
  const total = c.strength + c.milestone + c.volume + c.goal;
  const shown = items.length > 3
    ? [{ key: 'total', icon: 'trophy' as IconName, n: total }]
    : items.map(o => ({ key: o.key as string, icon: o.icon, n: o.key === 'streak' ? 0 : (c[o.key] as number) }));
  return (
    <span className="rec-badges rec-pill" role="img" aria-label={label} title={label}>
      {shown.map(o => (
        <span key={o.key} className={'rec-item ' + o.key}>
          <Icon name={o.icon} size={13} stroke={2.4} />
          {o.n > 0 && <b>{o.n}</b>}
        </span>
      ))}
    </span>
  );
}
