const paths = {
  workout: 'M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12',
  progress: 'M4 5v14h16M8 15l4-5 3 3 5-7',
  history: 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM12 7.5V12l3 2',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 4.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM16 16l4 4',
  user: 'M12 4.4a3.6 3.6 0 1 1 0 7.2 3.6 3.6 0 0 1 0-7.2zM5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  chevronRight: 'M9 6l6 6-6 6',
  chevronDown: 'M6 9l6 6 6-6',
  chevronLeft: 'M15 6l-6 6 6 6',
  trash: 'M5 7h14M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3',
  star: 'M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z',
  balance: 'M12 4v16M5 8h14M8 20h8M5 8l-2.5 6a2.7 2.7 0 005 0L5 8zM19 8l-2.5 6a2.7 2.7 0 005 0L19 8z',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 014-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 01-4 4H4',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M18 13l-6 6-6-6',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 16V5M7 10l5-5 5 5M5 20h14',
  logout: 'M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 16l-4-4 4-4M6 12h10',
  cloud: 'M7 18h10a4 4 0 00.6-7.95A6 6 0 006.2 9.5 4.3 4.3 0 007 18z',
  timer: 'M12 7.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM12 11v3l2 1.5M9.5 3h5M12 3v2',
  info: 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM12 11v5M12 8h.01',
  target: 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 11.5v1',
  scale: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM9 9a3 3 0 016 0l-2 2',
  calendar: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0V4zM7 6H4a3 3 0 003 5M17 6h3a3 3 0 01-3 5',
  milestone: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.3 6L12 16.4 6.6 19.4l1.3-6L3.4 9.3l6-.7z',
  volume: 'M4 20h16M6 16v-4M10 16V8M14 16v-6M18 16V5',
  flame: 'M12 3c.8 3.4 5 5.3 5 10a5 5 0 01-10 0c0-2.4 1.3-3.9 2.4-4.9.2 1.9 1.3 2.9 2.4 2.9-1-2.4-.9-5 .2-8z',
  shuffle: 'M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  widget: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h16v7H4z',
  sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4',
  globe: 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 9.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
  cards: 'M3.5 6h13v15h-13zM8 3h10.5A2 2 0 0120.5 5v12',
  note: 'M6 3.5h8l4 4V20.5H6zM9 12h6M9 16h4',
  compose: 'M12 5H5v14h14v-7M10 14h3l7-7-3-3-7 7v3z',
  clockBack: 'M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4.5V9H8M12 8v4l3 2',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  mail: 'M3.5 5.5h17v13h-17zM4 7l8 6 8-6',
  lock: 'M5 10.5h14v10H5zM8 10.5V8a4 4 0 018 0v2.5',
  share: 'M12 4v11M7 9l5-5 5 5M5 20h14',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  send: 'M12 19V5M6 11l6-6 6 6',
  barbell: 'M3 12h18M6 8v8M18 8v8M8.5 9.5v5M15.5 9.5v5',
  machine: 'M5 3.5h14v17H5zM9 8h6M9 12h6M12 16v.01',
  cable: 'M12 3v7M8 21l4-11 4 11M6 21h12',
  bodyweight: 'M12 3.3a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4zM12 8v7M7 11h10M9 21l3-6 3 6',
  dumbbell: 'M6.5 6.5l11 11M4 9l5-5M15 20l5-5M2.5 11.5l2-2M19.5 14.5l2-2M9.5 2.5l-2 2M14.5 21.5l2-2',
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, stroke = 2, label }: { name: IconName; size?: number; stroke?: number; label?: string }) {
  const filled = name === 'more';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={filled ? 3.4 : stroke}
      strokeLinecap="round" strokeLinejoin="round" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <path d={paths[name]} />
    </svg>
  );
}

/** Two-tone sparkle used for the AI coach (button, avatar, inline hints). */
export function Sparkle({ size = 26 }: { size?: number }) {
  return (
    <svg className="sparkle-mark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path className="a" d="M10.5 2.5c.75 5.1 3.15 7.5 8.25 8.25-5.1.75-7.5 3.15-8.25 8.25-.75-5.1-3.15-7.5-8.25-8.25 5.1-.75 7.5-3.15 8.25-8.25z" />
      <path className="b" d="M19 15c.3 1.9 1.15 2.75 3 3-1.85.3-2.7 1.15-3 3-.3-1.85-1.15-2.7-3-3 1.85-.25 2.7-1.1 3-3z" />
    </svg>
  );
}
