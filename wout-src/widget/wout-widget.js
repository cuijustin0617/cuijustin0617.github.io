// @ts-check
// Wout iPhone widget (runs in the Scriptable app). Published as wout/widget.min.js; the script people paste is a
// small loader that downloads this file, so design changes here reach every widget without pasting again.
// The Wout app runs the same file for its live preview (src/lib/scriptable-preview.ts passes stand-ins as `api`).
const WoutWidget = (() => {
  const DAY = 86400000;
  const STYLES = ['next', 'calendar', 'strength', 'minimal'];
  const THEMES = ['glacier', 'violet', 'expressive'];
  const MODES = ['auto', 'light', 'dark'];

  // [light, dark]; `levels`: [fill, ink, dark fill, dark ink] from Beginner to Elite, as in the app's strength grid
  const PALETTES = {
    glacier: { bg: ['#ffffff', '#131c27'], tile: ['#eef3f7', '#1d2937'], levels: [['#eef3fb', '#14202e', '#1e2b3b', '#d5e0ec'], ['#d3e2fa', '#14202e', '#23406d', '#e2ecfa'], ['#9dbdf3', '#14202e', '#2b5cab', '#ffffff'], ['#2f6fe0', '#ffffff', '#6fa3fb', '#0d1726'], ['#183f8f', '#ffffff', '#cfe0ff', '#0d1726']], ink: ['#14202e', '#eaf1f8'], sub: ['#3d4b5b', '#b9c6d4'], meta: ['#586676', '#98a7b8'], accent: ['#1f56c0', '#8ab6ff'], fill: ['#2f6fe0', '#6fa3fb'], soft: ['#a9c6f6', '#2d4f86'], track: ['#e3e9f0', '#263343'] },
    violet: { bg: ['#ffffff', '#1a1728'], tile: ['#f3f2f8', '#262138'], levels: [['#f1edff', '#1b1830', '#28223b', '#ddd8ee'], ['#dcd3ff', '#1b1830', '#3b3170', '#ece7ff'], ['#ad9bff', '#1b1830', '#5a47bd', '#ffffff'], ['#5b3df5', '#ffffff', '#9a86ff', '#151124'], ['#34209e', '#ffffff', '#ddd5ff', '#151124']], ink: ['#1b1830', '#f0edfb'], sub: ['#4a4563', '#c6c0de'], meta: ['#625e78', '#a39cbf'], accent: ['#4527d6', '#b7a7ff'], fill: ['#5b3df5', '#9a86ff'], soft: ['#c3b7fb', '#493b93'], track: ['#eceaf5', '#322d49'] },
    expressive: { bg: ['#f4fbf8', '#0e1513'], tile: ['#e6efeb', '#1a211f'], levels: [['#e3f2ee', '#12312b', '#1c2926', '#cfe3de'], ['#b7e6dc', '#0d2a25', '#1c4a43', '#d8f3ed'], ['#64cdbb', '#06221d', '#176c63', '#ffffff'], ['#00796d', '#ffffff', '#5cc9b8', '#06221d'], ['#00463f', '#ffffff', '#c4f5ec', '#06221d']], ink: ['#171d1b', '#dde4e1'], sub: ['#3f4946', '#bec9c5'], meta: ['#5b6663', '#a3aeaa'], accent: ['#006a60', '#82d5c8'], fill: ['#006a60', '#82d5c8'], soft: ['#8fd9cd', '#1f6a60'], track: ['#dbe5e1', '#26302d'] },
  };
  const SHORT = { chest: 'Chest', 'vertical-back': 'V. back', 'horizontal-back': 'H. back', hamstrings: 'Hams', quads: 'Quads' };

  /** Words in any order, e.g. "calendar violet dark". Later sources win; unknown words are ignored. */
  function parseLook(...sources) {
    const look = { style: 'next', theme: 'glacier', mode: 'auto' };
    for (const text of sources) for (const word of String(text ?? '').toLowerCase().split(/[^a-z]+/)) {
      if (STYLES.includes(word)) look.style = word;
      else if (THEMES.includes(word)) look.theme = word;
      else if (MODES.includes(word)) look.mode = word;
    }
    return look;
  }

  // ---------------------------------------------------------------- facts, worked out from timestamps at draw time
  const startOfDay = at => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addDays = (at, n) => { const d = new Date(at); d.setDate(d.getDate() + n); return d.getTime(); };
  const startOfWeek = at => addDays(startOfDay(at), -((new Date(at).getDay() + 6) % 7));
  const daysSince = (at, now) => Math.max(0, Math.round((startOfDay(now) - startOfDay(at)) / DAY));
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const ago = (at, now) => { if (at == null) return 'Not trained yet'; const n = daysSince(at, now); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : `${n} days ago`; };
  const agoShort = (at, now) => { if (at == null) return 'New'; const n = daysSince(at, now); return n === 0 ? 'Today' : `${n}d`; };

  function facts(summary, now) {
    const sessions = (summary.sessions ?? []).filter(s => s[0] <= now);
    const perWeek = new Map(), perDay = new Map(), setsPerWeek = new Map();
    for (const [at, record, sets] of sessions) {
      const w = startOfWeek(at), d = startOfDay(at);
      perWeek.set(w, (perWeek.get(w) ?? 0) + 1);
      perDay.set(d, Math.max(perDay.get(d) ?? 0, record ? 2 : 1));
      setsPerWeek.set(w, (setsPerWeek.get(w) ?? 0) + (sets ?? 0));
    }
    const week = startOfWeek(now);
    // Weeks in a row with 2+ workouts; this week counts once it has 2 (same rule as the app).
    let w = week, streak = 0;
    if ((perWeek.get(w) ?? 0) < 2) w = addDays(w, -7);
    while ((perWeek.get(w) ?? 0) >= 2) { streak++; w = addDays(w, -7); }
    const first = addDays(week, -21);
    const month = sessions.filter(s => s[0] >= first);
    // Usual sets per week: the last 4 full weeks, counting only from your first workout on.
    const oldest = sessions.length ? startOfWeek(Math.min(...sessions.map(s => s[0]))) : week;
    const full = [1, 2, 3, 4].map(n => addDays(week, -7 * n)).filter(at => at >= oldest);
    const usualSets = full.length ? Math.round(full.reduce((n, at) => n + (setsPerWeek.get(at) ?? 0), 0) / full.length) : 0;
    const groups = (summary.groups ?? []).map(g => ({ ...g, sets7: g.recent ? g.recent.filter(([at]) => at <= now && at >= addDays(startOfDay(now), -6)).reduce((n, [, sets]) => n + sets, 0) : null }));
    return {
      groups, lifts: summary.lifts ?? [], last: summary.last ?? null, log: summary.log ?? (summary.last ? [summary.last] : []), plan: summary.plan ?? [], now,
      // Summaries written before sets were included don't have them until the app is opened again.
      hasSets: sessions.some(s => s[2] != null), setsPerWeek, usualSets, weekSets: setsPerWeek.get(week) ?? 0, today: startOfDay(now),
      week, first, perDay, streak, thisWeek: perWeek.get(week) ?? 0, month: month.length, records: month.filter(s => s[1]).length,
      empty: !summary.last,
    };
  }

  // ---------------------------------------------------------------- drawing
  function build(summary, look, family, opts = {}) {
    const api = opts.api;
    const K = api ? api.Color : Color, F = api ? api.Font : Font, Z = api ? api.Size : Size, W = api ? api.ListWidget : ListWidget;
    const lock = family.startsWith('accessory');
    const now = opts.now ?? Date.now();
    const raw = PALETTES[look.theme];
    const color = key => {
      const [light, dark] = raw[key];
      return look.mode === 'light' ? new K(light) : look.mode === 'dark' ? new K(dark) : K.dynamic(new K(light), new K(dark));
    };
    const C = {};
    // The Lock Screen draws everything in one tint, so there only opacity tells things apart.
    if (lock) Object.assign(C, { ink: new K('#ffffff'), sub: new K('#ffffff', 0.8), meta: new K('#ffffff', 0.8), accent: new K('#ffffff'), fill: new K('#ffffff'), soft: new K('#ffffff', 0.6), track: new K('#ffffff', 0.25) });
    else for (const key of Object.keys(raw)) if (key !== 'levels') C[key] = color(key);
    const either = (light, dark) => (look.mode === 'light' ? new K(light) : look.mode === 'dark' ? new K(dark) : K.dynamic(new K(light), new K(dark)));
    const levelTone = level => { const [a, b, c, d] = raw.levels[Math.min(4, Math.max(0, level - 1))]; return { fill: either(a, c), ink: either(b, d) }; };

    const rounded = look.theme !== 'expressive';
    const font = (size, weight) => {
      const name = weight + (rounded ? 'RoundedSystemFont' : 'SystemFont');
      return F[name](size);
    };
    const text = (box, value, size, weight = 'medium', tone = C.ink, lines = 1) => {
      const t = box.addText(String(value));
      t.font = font(size, weight); t.textColor = tone; t.lineLimit = lines; t.minimumScaleFactor = lines === 1 ? 0.6 : 0.75;
      return t;
    };
    const column = box => { const s = box.addStack(); s.layoutVertically(); return s; };
    const row = (box, spacing = 0) => { const s = box.addStack(); s.layoutHorizontally(); s.centerAlignContent(); s.spacing = spacing; return s; };
    /** One line of text pinned to the leading edge. */
    const line = (box, ...args) => { const r = row(box); text(r, ...args); r.addSpacer(); return r; };
    const block = (box, w, h, tone, radius) => { const s = box.addStack(); s.size = new Z(w, h); s.backgroundColor = tone; s.cornerRadius = radius; s.addSpacer(); return s; };

    const f = facts(summary, now);
    const size = opts.size;
    const pad = lock ? 0 : 15;
    const width = size.width - pad * 2, room = size.height - pad * 2;
    const widget = new W();
    if (!lock) { widget.backgroundColor = C.bg; widget.setPadding(pad, pad, pad, pad); }
    if (opts.url) widget.url = opts.url;

    const next = f.groups[0], rest = f.groups.slice(1);

    const weekDots = (box, w) => {
      const gap = 5, d = Math.min(16, Math.floor((w - gap * 6) / 7));
      const r = row(box, gap);
      for (let i = 0; i < 7; i++) {
        const at = addDays(f.week, i), did = f.perDay.has(at);
        const dot = block(r, d, d, did ? C.fill : C.track, d / 2);
        if (at === f.today && !did) { dot.borderWidth = 1.5; dot.borderColor = C.fill; }
      }
    };
    /** Four weeks, Monday first, ending with this week. Darker = a day you broke a record. */
    const month = (box, w, o = {}) => {
      const cols = o.weekSets ? 8 : 7, gap = o.gap ?? 4, cw = snug((w - gap * (cols - 1)) / cols), ch = o.height ?? cw, radius = Math.min(cw, ch) * 0.32;
      const grid = column(box); grid.spacing = gap;
      if (o.letters) {
        const r = row(grid, gap);
        for (const l of 'MTWTFSS') { const s = r.addStack(); s.size = new Z(cw, 12); s.centerAlignContent(); text(s, l, 10, 'bold', C.meta); }
        if (o.weekSets) cell(r, cw, 'Sets', 10, 'bold', C.meta);
      }
      for (let y = 0; y < 4; y++) {
        const r = row(grid, gap);
        for (let x = 0; x < 7; x++) {
          const at = addDays(f.first, y * 7 + x), did = f.perDay.get(at) ?? 0;
          const day = r.addStack(); day.size = new Z(cw, ch); day.cornerRadius = radius; day.centerAlignContent();
          day.backgroundColor = did === 2 ? C.fill : did ? C.soft : C.track;
          if (at === f.today) { day.borderWidth = 1.5; day.borderColor = C.ink; }
          if (o.dates) text(day, new Date(at).getDate(), 12, did ? 'bold' : 'medium', did === 2 ? C.bg : did ? C.ink : C.meta);
          else day.addSpacer();
        }
        if (o.weekSets) cell(r, cw, f.setsPerWeek.get(addDays(f.first, y * 7)) || '–', 12, 'bold', y === 3 ? C.accent : C.sub);
      }
    };
    const levelBar = (box, level, w, h = 7) => {
      const gap = 3, seg = (w - gap * 4) / 5, r = row(box, gap);
      for (let i = 1; i <= 5; i++) block(r, seg, h, i <= level ? C.fill : C.track, h / 2);
    };
    /** Widths to a quarter point, so a row of boxes ends flush with the text above it. */
    const snug = w => Math.floor(w * 4) / 4;
    /** Text in a fixed-width column, so numbers line up down the rows. */
    const cell = (box, w, value, size, weight, tone, end = true) => { const c = row(box); c.size = new Z(w, 0); if (end) c.addSpacer(); text(c, value, size, weight, tone); if (!end) c.addSpacer(); };
    const pair = (box, left, right, size = 12) => { const r = row(box, 4); text(r, left, size, 'medium', C.meta); r.addSpacer(); text(r, right, size, 'bold', C.ink); };
    /** Three number tiles: this week, sets against your usual, streak. */
    const statTiles = box => {
      const items = [[f.thisWeek, 'this week'],
        f.hasSets ? [f.weekSets, f.usualSets ? `sets, usual ${f.usualSets}` : 'sets this week'] : [f.month, 'in 4 weeks'],
        [f.streak ? `${f.streak} wk` : '–', 'streak']];
      const gap = 6, w = snug((width - gap * 2) / 3), r = row(box, gap);
      for (const [value, label] of items) {
        const t = column(r); t.size = new Z(w, 46); t.backgroundColor = C.tile; t.cornerRadius = 12; t.setPadding(6, 10, 6, 8);
        line(t, value, 17, 'heavy'); line(t, label, 11, 'medium', C.meta);
      }
    };
    const recordDot = (box, record) => block(box, 8, 8, record ? C.fill : C.soft, 2.5);
    const tipText = g => (g.tip ? g.tip + (g.top ? `, last ${g.top}` : '') : '');
    const groupRow = (box, g) => {
      const r = row(box, 4);
      text(r, g.name, 13, 'semibold', C.sub); r.addSpacer(); text(r, agoShort(g.last, now), 13, 'bold', C.ink);
    };
    const summaryLine = () => [`${f.thisWeek} this week`, f.streak > 0 ? `${f.streak}-week streak` : ''].filter(Boolean).join(' · ');

    const nextHero = box => {
      line(box, 'Next up', 13, 'bold', C.accent);
      box.addSpacer(3);
      line(box, next.name, 22, 'heavy', C.ink, 2);
      box.addSpacer(2);
      line(box, ago(next.last, now), 14, 'semibold', C.sub);
    };
    const liftRow = (box, l, w, detail) => {
      const top = row(box, 4);
      text(top, l.name, 13, 'semibold', C.ink); top.addSpacer(); text(top, `${l.max} ${l.unit}`, 13, 'bold', C.ink);
      box.addSpacer(4); levelBar(box, l.level, w, 6);
      if (detail) { box.addSpacer(3); const b = row(box, 4); text(b, l.next ? `${l.tier}, ${l.next}` : l.tier, 11, 'medium', C.meta); b.addSpacer(); text(b, `${l.set} · ${agoShort(l.at, now)}`, 11, 'medium', C.meta); }
    };
    const message = (title, body) => { widget.addSpacer(); line(widget, title, lock ? 14 : 17, 'heavy', C.ink, 2); widget.addSpacer(3); line(widget, body, 12, 'medium', C.sub, 3); widget.addSpacer(); };

    // One line of text beside the clock
    if (family === 'accessoryInline') {
      const top = f.lifts[0];
      widget.addText(f.empty ? 'Wout: log a workout'
        : look.style === 'calendar' ? `${plural(f.thisWeek, 'workout')} this week`
        : look.style === 'strength' && top ? `${top.name} ${top.max} ${top.unit}`
        : `${next.name} next · ${agoShort(next.last, now)}`);
      return widget;
    }
    if (family === 'accessoryCircular') {
      widget.addAccessoryWidgetBackground = true;
      const top = f.lifts[0];
      const [value, label] = f.empty ? ['0', 'Wout']
        : look.style === 'calendar' ? [f.thisWeek, 'this wk']
        : look.style === 'strength' && top ? [top.max, top.name.replace(/^((dumbbell|barbell|machine|smith|cable|incline|decline|seated|standing|lying) )+/i, '').split(' ')[0]]
        : [agoShort(next.last, now), SHORT[next.id] ?? next.name];
      for (const [t, s, w] of [[value, 20, 'heavy'], [label, 10, 'semibold']]) { const r = row(widget); r.addSpacer(); text(r, t, s, w).centerAlignText(); r.addSpacer(); }
      return widget;
    }
    if (f.empty) { message('Log your first workout', 'It shows up here after you finish it in Wout.'); return widget; }

    if (family === 'accessoryRectangular') {
      const top = f.lifts[0];
      if (look.style === 'calendar') {
        line(widget, plural(f.thisWeek, 'workout') + ' this week', 14, 'bold'); widget.addSpacer(6); weekDots(widget, Math.min(150, width));
        widget.addSpacer(5); line(widget, f.streak > 0 ? `${f.streak}-week streak` : `${f.month} in 4 weeks`, 12, 'medium', C.sub);
      } else if (look.style === 'strength' && top) {
        line(widget, top.name, 13, 'semibold'); line(widget, `${top.max} ${top.unit}`, 18, 'heavy'); widget.addSpacer(4); levelBar(widget, top.level, Math.min(150, width), 5);
      } else {
        line(widget, 'Next up', 12, 'semibold', C.sub); line(widget, next.name, 17, 'heavy');
        line(widget, look.style === 'minimal' ? ago(next.last, now) : `${ago(next.last, now)} · ${f.thisWeek} this week`, 12, 'medium', C.sub);
      }
      return widget;
    }

    const small = family === 'small', large = family === 'large' || family === 'extraLarge';
    const inner = Math.min(width, 330);

    if (look.style === 'strength') {
      if (!f.lifts.length) { message('No ranked lifts yet', 'Log your bodyweight and a lift in Wout to see your levels.'); return widget; }
      if (small) {
        const l = f.lifts[0];
        line(widget, l.name, 13, 'bold', C.accent, 2);
        widget.addSpacer();
        const r = row(widget, 4); r.bottomAlignContent(); text(r, l.max, 34, 'heavy'); const u = r.addStack(); u.setPadding(0, 0, 5, 0); text(u, l.unit, 13, 'semibold', C.sub); r.addSpacer();
        line(widget, l.tier, 14, 'semibold', C.sub);
        widget.addSpacer(8); levelBar(widget, l.level, width, 8);
        return widget;
      }
      if (!large) {
        // Six lifts, two across
        const gap = 18, w = Math.floor((width - gap) / 2), big = room >= 122 ? 16 : 15;
        const list = f.lifts.slice(0, room >= 114 ? 6 : 4), rows = Math.ceil(list.length / 2);
        for (let y = 0; y < rows; y++) {
          if (y) widget.addSpacer();
          const r = row(widget, gap); r.topAlignContent();
          for (const l of [list[y * 2], list[y * 2 + 1]]) {
            const c = column(r); c.size = new Z(w, 0);
            if (!l) { c.addSpacer(1); continue; }
            line(c, l.short ?? l.name, 11, 'semibold', C.sub);
            const v = row(c, 3); text(v, l.max, big, 'heavy'); text(v, l.unit, 10, 'semibold', C.meta); v.addSpacer(); text(v, l.set, 10, 'medium', C.meta);
            c.addSpacer(2); levelBar(c, l.level, w, 4);
          }
        }
        if (rows < 2) widget.addSpacer();
        return widget;
      }
      if (f.lifts.length <= 6) {
        line(widget, 'Strength levels', 17, 'heavy'); line(widget, 'Best estimated one-rep max', 12, 'medium', C.meta);
        const list = f.lifts.slice(0, size.height < 340 ? 5 : 6);
        for (const l of list) { widget.addSpacer(); liftRow(widget, l, inner, true); }
        if (list.length < 5) widget.addSpacer();
        return widget;
      }
      // The app's strength grid: coloured by level, with the set that made the record and how long ago
      const head = row(widget, 4);
      text(head, 'Strength', 17, 'heavy'); head.addSpacer(); text(head, 'Beginner', 10, 'medium', C.meta);
      for (let i = 1; i <= 5; i++) { const b = block(head, 12, 10, levelTone(i).fill, 3); if (i === 1) { b.borderWidth = 1; b.borderColor = C.track; } }
      text(head, 'Elite', 10, 'medium', C.meta);
      const gap = 6, list = f.lifts.slice(0, 12), rows = Math.ceil(list.length / 3), w = snug((width - gap * 2) / 3);
      const h = Math.min(92, Math.floor((room - 30 - gap * (rows - 1)) / rows)), roomy = h >= 64;
      const gapTo = l => parseInt(l.next, 10), closest = list.filter(l => l.next).sort((a, b) => gapTo(a) - gapTo(b))[0];
      widget.addSpacer(8);
      for (let y = 0; y < rows; y++) {
        if (y) widget.addSpacer(gap);
        const r = row(widget, gap);
        for (let x = 0; x < 3; x++) {
          const l = list[y * 3 + x];
          if (!l) {
            // The last row has room: which lift is nearest to its next level
            const left = 3 - x, c = column(r);
            c.size = new Z(w * left + gap * (left - 1), h);
            if (!closest) { c.addSpacer(); break; }
            c.backgroundColor = C.tile; c.cornerRadius = 12; c.setPadding(roomy ? 7 : 5, 9, roomy ? 7 : 5, 8);
            line(c, 'Level up next', 11, 'bold', C.accent); c.addSpacer();
            line(c, closest.short ?? closest.name, roomy ? 14 : 12, 'heavy'); line(c, closest.next, 10, 'semibold', C.sub);
            break;
          }
          const c = column(r); c.size = new Z(w, h);
          const tone = levelTone(l.level);
          c.backgroundColor = tone.fill; c.cornerRadius = 12; c.setPadding(roomy ? 7 : 5, 9, roomy ? 7 : 5, 8);
          line(c, l.short ?? l.name, 11, 'bold', tone.ink);
          if (h >= 80 && l.next) line(c, `${gapTo(l)} lb to level up`, 10, 'medium', tone.ink);
          c.addSpacer();
          const v = row(c, 2); text(v, l.max, roomy ? 20 : 17, 'heavy', tone.ink); text(v, l.unit === 'lb' ? 'lb' : l.unit.replace('lb ', ''), 9, 'semibold', tone.ink); v.addSpacer();
          const d = row(c, 3); text(d, l.set, 10, 'semibold', tone.ink); d.addSpacer(); text(d, agoShort(l.at, now), 10, 'semibold', tone.ink);
        }
        r.addSpacer();
      }
      widget.addSpacer();
      return widget;
    }

    if (look.style === 'calendar') {
      if (small) {
        line(widget, plural(f.month, 'workout'), 17, 'heavy'); line(widget, 'Last 4 weeks', 12, 'medium', C.meta);
        widget.addSpacer(); month(widget, width, { height: 14 });
        return widget;
      }
      if (!large) {
        const r = row(widget), gw = 148;
        month(column(r), gw, { height: 20, letters: true });
        r.addSpacer(16);
        const side = column(r);
        const top = row(side, 5); top.bottomAlignContent(); text(top, f.thisWeek, 28, 'heavy');
        const u = top.addStack(); u.setPadding(0, 0, 5, 0); text(u, 'this week', 13, 'semibold', C.sub); top.addSpacer();
        side.addSpacer(3);
        if (f.hasSets) { pair(side, 'Sets', f.usualSets ? `${f.weekSets} of ~${f.usualSets}` : f.weekSets); side.addSpacer(2); }
        pair(side, 'Streak', f.streak ? plural(f.streak, 'week') : '–'); side.addSpacer(2);
        if (room >= 122) pair(side, 'Record days', f.records);
        side.addSpacer();
        line(side, f.last.title, 12, 'bold'); line(side, `${ago(f.last.at, now)}, ${plural(f.last.sets, 'set')}`, 11, 'medium', C.meta);
        return widget;
      }
      const head = row(widget, 5);
      text(head, `${plural(f.month, 'workout')} in 4 weeks`, 17, 'heavy'); head.addSpacer();
      const n = ch => Math.max(1, Math.min(5, Math.floor((room - 21 - 8 - 46 - 10 - (12 + 3 * 4 + ch * 4) - 9 - 15) / 20)));
      const ch = room >= 340 ? 26 : room >= 310 ? 24 : 21, recent = f.log.slice(0, n(ch)), air = (box, min) => (recent.length >= 3 ? box.addSpacer() : box.addSpacer(min));
      widget.addSpacer(8); statTiles(widget); air(widget, 10);
      month(widget, width, { height: ch, gap: 3, letters: true, dates: true, weekSets: f.hasSets });
      air(widget, 9);
      const key = row(widget, 4);
      text(key, 'Recent', 12, 'bold', C.accent); key.addSpacer(); recordDot(key, false); text(key, 'Workout', 10, 'medium', C.meta); key.addSpacer(4); recordDot(key, true); text(key, 'Record', 10, 'medium', C.meta);
      for (const w of recent) {
        widget.addSpacer(4);
        const r = row(widget, 6);
        recordDot(r, w.record); text(r, w.title, 13, 'semibold'); r.addSpacer(); text(r, plural(w.sets, 'set'), 12, 'medium', C.meta); cell(r, 38, agoShort(w.at, now), 12, 'bold', C.ink);
      }
      if (recent.length < 3) widget.addSpacer();
      return widget;
    }

    if (look.style === 'minimal') {
      if (small) {
        const never = next.last == null, n = never ? 0 : daysSince(next.last, now);
        line(widget, never ? 'New' : n, 56, 'heavy', C.accent);
        widget.addSpacer(); line(widget, never ? next.name : `${n === 1 ? 'day' : 'days'} since ${next.name.toLowerCase()}`, 14, 'semibold', C.sub, 2);
        return widget;
      }
      if (!large) {
        line(widget, `${next.name} next`, 26, 'heavy');
        widget.addSpacer(2); line(widget, ago(next.last, now) + (next.top ? `, ${next.tip} ${next.top}` : ''), 13, 'semibold', C.sub);
        widget.addSpacer(); statTiles(widget);
        return widget;
      }
      f.groups.forEach((g, i) => {
        if (i) widget.addSpacer();
        const r = row(widget, 4); text(r, g.name, 20, 'heavy', i ? C.ink : C.accent); r.addSpacer(); text(r, agoShort(g.last, now), 20, 'heavy', i ? C.ink : C.accent);
        const d = row(widget, 6); text(d, tipText(g) || 'No exercise yet', 12, 'medium', C.meta); d.addSpacer();
        if (g.sets7 != null) text(d, `${plural(g.sets7, 'set')} in 7 days`, 12, 'medium', C.meta);
      });
      widget.addSpacer(); widget.addSpacer(4); statTiles(widget);
      return widget;
    }

    // next
    if (small) { nextHero(widget); widget.addSpacer(); weekDots(widget, width); return widget; }
    if (!large) {
      const top = row(widget); top.topAlignContent();
      const left = column(top); left.size = new Z(Math.floor(width * 0.45), 0); nextHero(left);
      left.addSpacer();
      if (next.tip) line(left, next.tip, 12, 'bold', C.ink);
      if (next.top) line(left, `Last ${next.top}`, 12, 'medium', C.meta);
      top.addSpacer(18);
      const right = column(top);
      rest.forEach((g, i) => { if (i) right.addSpacer(room >= 122 ? 6 : 4); groupRow(right, g); });
      right.addSpacer(); line(right, summaryLine(), 11, 'medium', C.meta);
      return widget;
    }
    const strip = room >= 310;
    const head = row(widget, 4); text(head, 'Next up', 13, 'bold', C.accent); head.addSpacer(); text(head, summaryLine(), 12, 'medium', C.meta);
    const hero = row(widget, 6); text(hero, next.name, 24, 'heavy'); hero.addSpacer(); text(hero, ago(next.last, now), 14, 'semibold', C.sub);
    widget.addSpacer(8);
    // Everything but the planned exercises: header, card frame, table, week strip, and the least air between them
    let used = 45 + 8 + 13 + 4 * 20 + (strip ? 24 + 12 : 0) + 12;
    if (f.plan.length) {
      const n = Math.max(2, Math.min(f.plan.length, Math.floor((room - used - 34 - 6) / 21)));
      used += 34 + n * 21;
      const card = column(widget); card.size = new Z(width, 0); card.backgroundColor = C.tile; card.cornerRadius = 14; card.setPadding(9, 12, 10, 12);
      const t = row(card, 4); text(t, 'Suggested workout', 12, 'bold', C.accent); t.addSpacer();
      text(t, (n < f.plan.length ? `${n} of ${f.plan.length} exercises, ` : '') + plural(f.plan.reduce((k, x) => k + x.sets, 0), 'set'), 11, 'medium', C.meta);
      for (const x of f.plan.slice(0, n)) {
        card.addSpacer(5);
        const r = row(card, 6); text(r, x.name.length * 6.8 > width - 150 ? x.short : x.name, 13, 'semibold'); r.addSpacer(); text(r, plural(x.sets, 'set'), 12, 'medium', C.meta); cell(r, 68, x.top, 13, 'bold', C.ink);
      }
    }
    widget.addSpacer();
    const most = Math.max(1, ...f.groups.map(g => g.sets7 ?? 0)), bar = Math.floor(width - 116 - 52 - 44 - 6);
    const cols = row(widget); cell(cols, 116, 'Other groups', 11, 'medium', C.meta, false); if (rest.some(g => g.sets7 != null)) cell(cols, bar + 52, 'Sets in 7 days', 11, 'medium', C.meta); cols.addSpacer(); text(cols, 'Last', 11, 'medium', C.meta);
    for (const g of rest) {
      widget.addSpacer(4);
      const r = row(widget); cell(r, 116, g.name, 13, 'semibold', C.ink, false);
      if (g.sets7 != null) {
        const track = row(r); track.size = new Z(bar, 6); track.cornerRadius = 3; track.backgroundColor = C.track;
        if (g.sets7) block(track, Math.max(6, Math.round((bar * g.sets7) / most)), 6, C.fill, 3);
        track.addSpacer();
        cell(r, 52, g.sets7, 13, 'bold', C.sub);
      }
      r.addSpacer(); text(r, agoShort(g.last, now), 13, 'bold', C.ink);
    }
    if (strip) {
      widget.addSpacer();
      const w = snug((width - 6 * 6) / 7), days = row(widget, 6);
      for (let i = 0; i < 7; i++) {
        const at = addDays(f.week, i), did = f.perDay.get(at) ?? 0, d = days.addStack();
        d.size = new Z(w, 24); d.cornerRadius = 8; d.centerAlignContent(); d.backgroundColor = did === 2 ? C.fill : did ? C.soft : C.track;
        if (at === f.today) { d.borderWidth = 1.5; d.borderColor = C.ink; }
        text(d, 'MTWTFSS'[i], 11, 'bold', did === 2 ? C.bg : did ? C.ink : C.meta);
      }
    }
    if (room - used >= 30) { widget.addSpacer(); line(widget, `Last: ${f.last.title}, ${ago(f.last.at, now).toLowerCase()}, ${plural(f.last.sets, 'set')}`, 12, 'medium', C.sub); }
    return widget;
  }

  /** Widget sizes in points by iPhone screen width (Apple's published sizes; the smaller one when a width has two). */
  function sizeFor(family, screenWidth) {
    const [s, m, l] = screenWidth >= 428 ? [170, 364, 382] : screenWidth >= 414 ? [159, 348, 357] : screenWidth >= 390 ? [158, 338, 354] : screenWidth >= 375 ? [148, 321, 324] : [141, 292, 311];
    return family === 'small' ? { width: s, height: s } : family === 'medium' ? { width: m, height: s } : family === 'large' || family === 'extraLarge' ? { width: m, height: l }
      : family === 'accessoryCircular' ? { width: 72, height: 72 } : { width: 160, height: 72 };
  }

  // ---------------------------------------------------------------- on the phone
  /** `env`: { api, key, link, url } from the pasted loader. */
  async function run(env) {
    const files = FileManager.local();
    const saved = files.joinPath(files.documentsDirectory(), `wout-widget-${String(env.link).slice(-8)}.json`);
    let data = null, off = false;
    try {
      const req = new Request(env.api);
      req.method = 'POST'; req.timeoutInterval = 10;
      req.headers = { apikey: env.key, 'content-type': 'application/json' };
      req.body = JSON.stringify({ p_token: env.link });
      const reply = await req.loadJSON();
      if (req.response.statusCode === 200) {
        if (reply?.summary) { data = reply; files.writeString(saved, JSON.stringify(reply)); }
        else if (reply === null) off = true;
      }
    } catch (e) { logError(e); }
    // No connection: draw the last summary. Days are counted from timestamps, so it stays correct.
    if (off && files.fileExists(saved)) files.remove(saved);
    if (!data && !off && files.fileExists(saved)) try { data = JSON.parse(files.readString(saved)); } catch { /* unreadable: treated as missing */ }

    const look = parseLook(data?.look, args.widgetParameter);
    const make = family => {
      const size = sizeFor(family, Device.isPad() ? 375 : Math.min(Device.screenSize().width, Device.screenSize().height));
      if (data) return build(data.summary, look, family, { size, url: env.url });
      const w = new ListWidget();
      const t = w.addText(off ? 'Wout widget is off. Turn it on in Wout › Profile, then paste the new script.' : 'Can’t reach Wout. It will try again soon.');
      t.font = Font.mediumSystemFont(12); t.minimumScaleFactor = 0.6; w.url = env.url;
      return w;
    };
    if (!config.runsInApp) {
      const w = make(config.widgetFamily ?? 'medium');
      // Ask for a redraw in 30 min, or just after midnight when the day counts change. iOS decides the real time.
      w.refreshAfterDate = new Date(Math.min(Date.now() + 30 * 60000, addDays(startOfDay(Date.now()), 1) + 60000));
      Script.setWidget(w);
      return;
    }
    const menu = new Alert();
    menu.title = data ? 'Wout widget is ready' : off ? 'Wout widget is off' : 'Can’t reach Wout';
    menu.message = data ? 'Add it: hold your Home Screen, tap Edit › Add Widget › Scriptable. Then hold the widget, tap Edit Widget and pick this script.' : off ? 'Turn it on in Wout › Profile › iPhone widget and paste the new script.' : 'Check your connection and run this again.';
    if (data) for (const label of ['Preview small', 'Preview medium', 'Preview large']) menu.addAction(label);
    menu.addCancelAction('Done');
    const pick = await menu.presentAlert();
    if (pick === 0) await make('small').presentSmall();
    if (pick === 1) await make('medium').presentMedium();
    if (pick === 2) await make('large').presentLarge();
  }

  return { run, build, facts, parseLook, sizeFor, STYLES, THEMES, MODES, PALETTES };
})();
