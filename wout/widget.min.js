// @ts-check
// Wout iPhone widget (runs in the Scriptable app). Published as wout/widget.min.js; the script people paste is a
// small loader that downloads this file, so design changes here reach every widget without pasting again.
// The Wout app runs the same file for its live preview (src/lib/scriptable-preview.ts passes stand-ins as `api`).
const WoutWidget = (() => {
  const DAY = 86400000;
  const STYLES = ['next', 'calendar', 'strength', 'minimal'];
  const THEMES = ['glacier', 'violet', 'expressive'];
  const MODES = ['auto', 'light', 'dark'];

  // [light, dark]
  const PALETTES = {
    glacier: { bg: ['#ffffff', '#131c27'], ink: ['#14202e', '#eaf1f8'], sub: ['#3d4b5b', '#b9c6d4'], meta: ['#586676', '#98a7b8'], accent: ['#1f56c0', '#8ab6ff'], fill: ['#2f6fe0', '#6fa3fb'], soft: ['#a9c6f6', '#2d4f86'], track: ['#e3e9f0', '#263343'] },
    violet: { bg: ['#ffffff', '#1a1728'], ink: ['#1b1830', '#f0edfb'], sub: ['#4a4563', '#c6c0de'], meta: ['#625e78', '#a39cbf'], accent: ['#4527d6', '#b7a7ff'], fill: ['#5b3df5', '#9a86ff'], soft: ['#c3b7fb', '#493b93'], track: ['#eceaf5', '#322d49'] },
    expressive: { bg: ['#f4fbf8', '#0e1513'], ink: ['#171d1b', '#dde4e1'], sub: ['#3f4946', '#bec9c5'], meta: ['#5b6663', '#a3aeaa'], accent: ['#006a60', '#82d5c8'], fill: ['#006a60', '#82d5c8'], soft: ['#8fd9cd', '#1f6a60'], track: ['#dbe5e1', '#26302d'] },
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
    const perWeek = new Map(), perDay = new Map();
    for (const [at, record] of sessions) {
      const w = startOfWeek(at), d = startOfDay(at);
      perWeek.set(w, (perWeek.get(w) ?? 0) + 1);
      perDay.set(d, Math.max(perDay.get(d) ?? 0, record ? 2 : 1));
    }
    const week = startOfWeek(now);
    // Weeks in a row with 2+ workouts; this week counts once it has 2 (same rule as the app).
    let w = week, streak = 0;
    if ((perWeek.get(w) ?? 0) < 2) w = addDays(w, -7);
    while ((perWeek.get(w) ?? 0) >= 2) { streak++; w = addDays(w, -7); }
    const first = addDays(week, -21);
    const month = sessions.filter(s => s[0] >= first);
    return {
      groups: summary.groups ?? [], lifts: summary.lifts ?? [], last: summary.last ?? null, now, today: startOfDay(now),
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
    else for (const key of Object.keys(raw)) C[key] = color(key);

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
    const width = size.width - pad * 2;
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
      const gap = o.gap ?? 4, cw = Math.floor((w - gap * 6) / 7), ch = o.height ?? cw, radius = Math.min(cw, ch) * 0.32;
      const grid = column(box); grid.spacing = gap;
      if (o.letters) {
        const r = row(grid, gap);
        for (const l of 'MTWTFSS') { const s = r.addStack(); s.size = new Z(cw, 12); s.centerAlignContent(); text(s, l, 10, 'bold', C.meta); }
      }
      for (let y = 0; y < 4; y++) {
        const r = row(grid, gap);
        for (let x = 0; x < 7; x++) {
          const at = addDays(f.first, y * 7 + x), did = f.perDay.get(at) ?? 0;
          const cell = r.addStack(); cell.size = new Z(cw, ch); cell.cornerRadius = radius; cell.centerAlignContent();
          cell.backgroundColor = did === 2 ? C.fill : did ? C.soft : C.track;
          if (at === f.today) { cell.borderWidth = 1.5; cell.borderColor = C.ink; }
          if (o.dates) text(cell, new Date(at).getDate(), 12, did ? 'bold' : 'medium', did === 2 ? C.bg : did ? C.ink : C.meta);
          else cell.addSpacer();
        }
      }
    };
    const legend = (box) => {
      const r = row(box, 5);
      block(r, 10, 10, C.soft, 3); text(r, 'Workout', 11, 'medium', C.meta); r.addSpacer(8);
      block(r, 10, 10, C.fill, 3); text(r, 'Record', 11, 'medium', C.meta); r.addSpacer();
    };
    const levelBar = (box, level, w, h = 7) => {
      const gap = 3, seg = (w - gap * 4) / 5, r = row(box, gap);
      for (let i = 1; i <= 5; i++) block(r, seg, h, i <= level ? C.fill : C.track, h / 2);
    };
    const groupRow = (box, g) => {
      const r = row(box, 4);
      text(r, g.name, 13, 'semibold', C.sub); r.addSpacer(); text(r, agoShort(g.last, now), 13, 'bold', C.ink);
    };
    const summaryLine = () => [`${f.thisWeek} this week`, f.streak > 0 ? `${f.streak}-week streak` : ''].filter(Boolean).join(' · ');
    const divider = box => { box.addSpacer(10); const r = row(box); block(r, width, 1, C.track, 0); box.addSpacer(10); };

    const nextHero = (box, tip) => {
      line(box, 'Next up', 13, 'bold', C.accent);
      box.addSpacer(3);
      line(box, next.name, 22, 'heavy', C.ink, 2);
      box.addSpacer(2);
      line(box, ago(next.last, now), 14, 'semibold', C.sub);
      if (tip && next.tip) { box.addSpacer(); line(box, next.tip, 12, 'medium', C.meta, 2); }
    };
    const liftRow = (box, l, w, detail) => {
      const top = row(box, 4);
      text(top, l.name, 13, 'semibold', C.ink); top.addSpacer(); text(top, `${l.max} ${l.unit}`, 13, 'bold', C.ink);
      box.addSpacer(4); levelBar(box, l.level, w, 6);
      if (detail) { box.addSpacer(3); const b = row(box, 4); text(b, l.tier, 11, 'medium', C.meta); b.addSpacer(); text(b, `${l.set} · ${agoShort(l.at, now)}`, 11, 'medium', C.meta); }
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
      if (large) { line(widget, 'Strength levels', 17, 'heavy'); line(widget, 'Best estimated one-rep max', 12, 'medium', C.meta); }
      const most = large ? (size.height < 340 ? 5 : 6) : 3, list = f.lifts.slice(0, most);
      list.forEach((l, i) => { if (i || large) widget.addSpacer(); liftRow(widget, l, inner, large); });
      if (list.length < most) widget.addSpacer();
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
        r.addSpacer(18);
        const side = column(r);
        line(side, f.thisWeek, 34, 'heavy'); line(side, 'this week', 13, 'semibold', C.sub);
        side.addSpacer(); line(side, f.streak > 0 ? `${f.streak}-week streak` : `${f.month} in 4 weeks`, 13, 'bold', C.accent);
        side.addSpacer(2); line(side, plural(f.records, 'record day'), 12, 'medium', C.meta);
        return widget;
      }
      line(widget, `${plural(f.month, 'workout')} in 4 weeks`, 17, 'heavy'); line(widget, summaryLine(), 13, 'medium', C.sub);
      widget.addSpacer(10); month(widget, inner, { height: Math.min(38, Math.floor((size.height - 190) / 4)), gap: 5, letters: true, dates: true });
      widget.addSpacer(8); legend(widget);
      widget.addSpacer(); line(widget, f.last.title, 14, 'bold'); line(widget, `${ago(f.last.at, now)} · ${plural(f.last.sets, 'set')}`, 12, 'medium', C.meta);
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
        widget.addSpacer(); line(widget, `${next.name} next`, 28, 'heavy');
        widget.addSpacer(4); line(widget, next.last == null ? 'Not trained yet' : daysSince(next.last, now) === 0 ? 'Trained today' : `Last trained ${ago(next.last, now).toLowerCase()}`, 15, 'semibold', C.sub);
        widget.addSpacer(); line(widget, summaryLine(), 13, 'medium', C.meta);
        return widget;
      }
      f.groups.forEach((g, i) => {
        if (i) widget.addSpacer();
        const r = row(widget, 4); text(r, g.name, 23, 'heavy', i ? C.sub : C.accent); r.addSpacer(); text(r, agoShort(g.last, now), 23, 'heavy', i ? C.meta : C.accent);
      });
      widget.addSpacer(); line(widget, summaryLine(), 13, 'medium', C.meta);
      return widget;
    }

    // next
    if (small) { nextHero(widget, false); widget.addSpacer(); weekDots(widget, width); return widget; }
    const top = row(widget); top.topAlignContent();
    const left = column(top); left.size = new Z(Math.floor(width * 0.46), large ? 122 : 0); nextHero(left, true);
    if (large) left.addSpacer();
    top.addSpacer(18);
    const right = column(top);
    rest.forEach((g, i) => { if (i) large ? right.addSpacer(13) : right.addSpacer(); groupRow(right, g); });
    if (large) {
      right.addSpacer(); divider(widget);
      line(widget, summaryLine(), 13, 'bold', C.accent); widget.addSpacer(8);
      month(widget, inner, { height: size.height < 330 ? 15 : 22, gap: 5 });
      widget.addSpacer(); line(widget, `Last: ${f.last.title}`, 13, 'semibold'); line(widget, `${ago(f.last.at, now)} · ${plural(f.last.sets, 'set')}`, 12, 'medium', C.meta);
    }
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
