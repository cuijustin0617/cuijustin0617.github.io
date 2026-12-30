// Strength grid, kg/lb, workout notes, custom exercises, suggested routine, AI copy fallback.
const { chromium } = require('playwright');
const [BASE, DATA, OUT, STYLE] = process.argv.slice(2);
let failures = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) failures++; };
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, timezoneId: 'America/New_York', colorScheme: 'dark', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(s => { try { if (s) localStorage.setItem('wout-theme', s === 'bento' ? 'violet' : s); } catch {} }, STYLE ?? '');
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(BASE + '/wout/');
  await p.getByRole('button', { name: 'Create an account' }).click();
  await p.fill('#name', 'Sam Lee'); await p.fill('#email', 't' + Date.now() + '@x.com'); await p.fill('#password', 'longenough1');
  await p.getByRole('button', { name: 'Create account' }).last().click();
  await p.setInputFiles('input[aria-label="Import wout-workouts.json"]', DATA);
  await p.getByText(/Imported \d+ workouts/).waitFor();

  // ---- Suggested routine
  const card = p.getByRole('region', { name: 'Suggested workout' });
  await card.waitFor();
  const rows = await card.locator('.routine-list li').count();
  ok(rows >= 1, `routine lists ${rows} exercises`);
  const meta = await card.locator('.routine-meta').innerText();
  ok(/usual/.test(meta), 'routine compares to usual: ' + meta.replace(/\s+/g, ' '));
  await p.screenshot({ path: `${OUT}/f-routine-${STYLE || 'expr'}.png`, fullPage: false });
  const first = await card.locator('.routine-name').allInnerTexts();
  const shuffle = card.getByRole('button', { name: 'Show another suggestion' });
  if (await shuffle.count()) { await shuffle.click(); const second = await card.locator('.routine-name').allInnerTexts(); ok(second.join() !== first.join(), 'shuffle shows a different plan: ' + second.join(', ')); }
  // AI fallback copies a prompt with data, no email
  await card.getByRole('button', { name: 'Ask AI about this workout' }).click();
  const coach = p.getByRole('dialog', { name: 'AI coach' });
  await coach.locator('.coach-suggest button').first().click();
  await coach.getByRole('button', { name: 'Send' }).click();
  await coach.getByRole('button', { name: /Copy question with my data/ }).click(); await p.waitForTimeout(200);
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  ok(/Workouts \(/.test(clip) && /Suggested workout/.test(clip) && !/@/.test(clip), 'AI fallback copies prompt with workouts, no email');
  await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  const planned = await card.locator('.routine-name').allInnerTexts();
  const sets = await card.locator('.routine-n').allInnerTexts();
  await card.getByRole('button', { name: 'Start this workout' }).click();
  await p.waitForTimeout(300);
  const names = await p.locator('.lift-card .lift-name, .lift-card h3, [data-exercise-name]').allInnerTexts().catch(() => []);
  const bodyText = await p.locator('main, body').first().innerText();
  ok(planned.every(n => bodyText.includes(n)), 'started workout contains every planned exercise');
  ok(new RegExp(`0 / ${sets.reduce((n, s) => n + parseInt(s), 0)}`).test(bodyText.replace(/\s+/g, ' ')), 'started workout has the planned set count, none done');

  // ---- Note at the bottom of the active workout
  const note = p.getByLabel(/Workout notes/);
  await note.scrollIntoViewIfNeeded(); await note.fill('Left shoulder tight on bench'); await note.blur();
  // ---- Custom exercise create → added to this workout
  await p.getByRole('button', { name: 'Add exercise' }).first().click();
  const dlg = p.getByRole('dialog');
  await dlg.getByRole('searchbox').or(dlg.locator('input[type="search"], input').first()).first().fill('Seal Row');
  await dlg.getByRole('button', { name: /Create “Seal Row”/ }).click();
  await p.getByRole('dialog', { name: /exercise/i }).last().getByRole('button', { name: 'Lats & upper back' }).first().click().catch(() => {});
  await p.getByRole('button', { name: /^Save Seal Row/ }).click();
  await p.waitForTimeout(300);
  ok((await p.locator('body').innerText()).includes('Seal Row'), 'custom exercise added to the workout');
  // complete one set of each so it saves
  for (let i = 0; i < 2; i++) { const btn = p.getByRole('button', { name: /^Complete set 1/ }).first(); if (await btn.count()) await btn.click(); }
  await p.getByRole('button', { name: 'Finish' }).click();
  await p.locator('.recap').waitFor();
  ok(/Left shoulder tight/.test(await p.locator('.recap').innerText()), 'recap shows the note');
  await p.getByRole('button', { name: 'Done' }).click(); await p.waitForTimeout(250);
  await p.locator('.group .list-row').first().click(); await p.waitForTimeout(200);
  ok(/Left shoulder tight/.test(await p.locator('.history-note').first().innerText()), 'History shows the note');
  // custom exercise persists in Exercises > Custom
  await p.goto(BASE + '/wout/#/exercises'); await p.waitForTimeout(200);
  await p.getByRole('tab', { name: 'Custom' }).click().catch(async () => p.getByRole('button', { name: 'Custom' }).click());
  ok((await p.locator('body').innerText()).includes('Seal Row'), 'custom exercise listed under Custom');

  // ---- Strength grid
  await p.goto(BASE + '/wout/#/progress/strength'); await p.waitForTimeout(250);
  await p.getByRole('radio', { name: 'Grid' }).click(); await p.waitForTimeout(150);
  const tiles = p.locator('.sg-tile');
  const n = await tiles.count();
  ok(n >= 12, `grid shows ${n} ranked lifts`);
  const t0 = await tiles.first().innerText();
  ok(/×/.test(t0) && /lb/.test(t0), 'tile shows est. 1RM and the set: ' + t0.replace(/\n/g, ' | '));
  const agos = await p.locator('.sg-ago').allInnerTexts();
  ok(agos.every(a => /^(today|\d+d|\d+mo)$/.test(a)), 'every tile has a record-age label: ' + agos.slice(0, 5).join(','));
  const bands = await tiles.evaluateAll(ts => ts.map(t => [...t.classList].find(c => c.startsWith('lvl-'))));
  ok(bands.every(Boolean), 'every tile colored by level: ' + [...new Set(bands)].join(','));
  // text contrast check on each tile
  const contrast = await tiles.evaluateAll(ts => ts.map(t => { const cs = getComputedStyle(t); const lum = c => { const [r, g, b] = c.match(/\d+/g).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }; const a = lum(cs.color), bb = lum(cs.backgroundColor); return (Math.max(a, bb) + 0.05) / (Math.min(a, bb) + 0.05); }));
  ok(Math.min(...contrast) >= 4.5, 'tile text contrast ≥ 4.5: min ' + Math.min(...contrast).toFixed(2));
  // Boxed by big muscle group; every tile above the nav bar without scrolling
  const groups = await p.locator('.sg-group').evaluateAll(gs => gs.map(g => [g.querySelector('.sg-group-label').textContent, [...g.querySelectorAll('.sg-tile')].map(x => x.dataset.lift)]));
  const G = Object.fromEntries(groups);
  ok(groups.length >= 5 && groups.reduce((k, [, l]) => k + l.length, 0) === n, 'grid boxed by muscle group: ' + groups.map(([g, l]) => `${g} ${l.length}`).join(', '));
  ok(G['Heavy chest']?.includes('Bench Press') && G['Quads']?.includes('Squat') && G['Vertical back']?.includes('Lat Pulldown') && (G['Hamstrings'] ?? []).some(x => /Leg Curl|Romanian/.test(x)), 'lifts land in the right group');
  const fit = await p.evaluate(() => { const dock = document.querySelector('.dock').getBoundingClientRect().top; return { dock, bottom: Math.max(...[...document.querySelectorAll('.sg-tile')].map(t => t.getBoundingClientRect().bottom)), y: scrollY }; });
  ok(fit.y === 0 && fit.bottom <= fit.dock, `all tiles visible above the nav without scrolling (${Math.round(fit.bottom)} ≤ ${Math.round(fit.dock)})`);
  await p.screenshot({ path: `${OUT}/f-grid-${STYLE || 'expr'}.png` });
  await tiles.first().click(); await p.waitForTimeout(200);
  ok(/Best est\. 1RM from/.test(await p.getByRole('dialog').innerText()), 'tile opens details');
  await p.keyboard.press('Escape');
  await p.reload(); await p.waitForTimeout(400);
  ok(await p.locator('.sg-tile').count() === n, 'grid view remembered after reload');
  ok(await overflow(p) <= 0, 'grid has no horizontal overflow');

  // ---- kg / lb
  await p.goto(BASE + '/wout/#/progress/weight'); await p.waitForTimeout(250);
  const before = await p.locator('main, body').first().innerText();
  await p.getByRole('radio', { name: 'kg' }).first().click(); await p.waitForTimeout(150);
  const after = await p.locator('main, body').first().innerText();
  ok(/kg/.test(after) && after !== before, 'Weight tab switches to kg');
  await p.goto(BASE + '/wout/#/profile'); await p.waitForTimeout(200);
  ok(/kg/.test(await p.locator('body').innerText()), 'Profile bodyweight in kg');
  await p.goto(BASE + '/wout/#/progress/weight'); await p.getByRole('radio', { name: 'lb' }).first().click();

  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close();
  console.log(failures ? `${failures} FAILED` : 'all passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
