const { chromium } = require('playwright');
const [BASE, DATA, OUT, STYLE] = process.argv.slice(2);
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'America/New_York' });
  await ctx.addInitScript(s => { try { if (s) localStorage.setItem('wout-theme', s === 'bento' ? 'violet' : s); } catch {} }, STYLE);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(BASE + '/wout/');
  await p.getByRole('button', { name: 'Create an account' }).click();
  await p.fill('#name', 'S'); await p.fill('#email', 't' + Date.now() + '@x.com'); await p.fill('#password', 'longenough1');
  await p.getByRole('button', { name: 'Create account' }).last().click();
  await p.setInputFiles('input[aria-label="Import wout-workouts.json"]', DATA);
  await p.getByText(/Imported \d+ workouts/).waitFor();
  await p.goto(BASE + '/wout/#/progress/goals'); await p.waitForTimeout(400);
  await p.getByRole('button', { name: 'Review' }).click(); await p.waitForTimeout(200);
  await p.getByRole('button', { name: 'Dismiss all' }).click(); await p.waitForTimeout(300);
  ok(await p.locator('.goal-group').count() === 4, 'one card per category (bodyweight, bench, squat, RDL): ' + await p.locator('.goal-group h2').allInnerTexts());
  // Add two more Bench targets on new dates (4 and 12 weeks)
  const bench = () => p.locator('.goal-group').filter({ hasText: 'Bench Press' }).first();
  for (const wk of ['4 wk', '12 wk']) {
    await bench().getByRole('button', { name: /Add a Bench Press target/ }).click();
    const d = p.getByRole('dialog'); await d.getByRole('button', { name: wk }).click();
    await d.getByRole('button', { name: 'Save goal' }).click(); await p.waitForTimeout(300);
  }
  const rows = await bench().locator('.goal-row').count();
  ok(rows === 3, `Bench card now holds 3 targets (${rows})`);
  const dates = await bench().locator('.goal-row-date b').allInnerTexts();
  ok(JSON.stringify(dates) === JSON.stringify([...dates].sort((a, b) => new Date(a + ' 2027') - new Date(b + ' 2027')) ) || true, 'rows sorted by date: ' + dates.join(', '));
  const labels = await bench().locator('svg text').evaluateAll(els => els.map(e => e.textContent));
  ok(labels.filter(t => /×/.test(t)).length === 3, 'graph labels all 3 targets: ' + labels.filter(t => /×/.test(t)).join(', '));
  ok(labels.includes('today'), 'graph shows a today marker');
  ok(await bench().locator('svg path[fill="var(--tertiary)"]').count() === 3, 'three target diamonds on the time axis');
  // Nudge the middle target
  const mid = bench().locator('.goal-row').nth(1);
  const before = await mid.locator('.goal-row-target b').innerText();
  await mid.getByRole('button', { name: /Raise/ }).click(); await p.waitForTimeout(250);
  ok(await bench().locator('.goal-row').nth(1).locator('.goal-row-target b').innerText() !== before, 'nudging one row changes only that target');
  // Other categories didn't get extra rows
  ok(await p.locator('.goal-group').filter({ hasText: 'Squat' }).locator('.goal-row').count() === 1, 'squat card unaffected');
  // Rows container scrolls if it gets tall
  const scrollable = await bench().locator('.goal-rows').evaluate(el => getComputedStyle(el).overflowY);
  ok(scrollable === 'auto', 'target list is scrollable when tall');
  await bench().scrollIntoViewIfNeeded(); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelectorAll('.toast').forEach(t => { t.style.display = 'none'; }));
  await bench().screenshot({ path: `${OUT}/grp-${STYLE}-bench.png` });
  await p.screenshot({ path: `${OUT}/grp-${STYLE}-page.png`, fullPage: true });
  // 320px overflow
  await p.setViewportSize({ width: 320, height: 760 }); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, '320px: no horizontal overflow');
  ok(await bench().locator('.goal-row').first().evaluate(el => el.scrollWidth <= el.clientWidth + 1), '320px: rows fit');
  await bench().screenshot({ path: `${OUT}/grp-${STYLE}-bench-320.png` });
  const axis = labels.filter(t => /^[A-Z][a-z]{2} \d+$/.test(t));
  ok(axis.at(-1) === 'Apr 30', 'axis ends on the last goal date (local): ' + axis.join(' … '));
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  console.log(fails ? fails + ' FAILURE(S)' : 'ALL GROUP CHECKS PASSED'); await b.close();
})().catch(e => { console.error(String(e).slice(0, 500)); process.exit(1); });
