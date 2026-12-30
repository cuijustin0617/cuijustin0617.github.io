const { chromium } = require('playwright');
const [BASE, DATA, OUT] = process.argv.slice(2);
let failures = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) failures++; };
async function setup(b, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: opts.width ?? 390, height: 844 }, deviceScaleFactor: 1, timezoneId: 'America/New_York', colorScheme: opts.dark ? 'dark' : 'light', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(s => { try { if (s) localStorage.setItem('wout-theme', s === 'bento' ? 'violet' : s); } catch {} }, opts.style ?? '');
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(String(e)));
  await p.goto(BASE + '/wout/');
  await p.getByRole('button', { name: 'Create an account' }).click();
  await p.fill('#name', 'Sam Lee'); await p.fill('#email', 't' + Date.now() + Math.random() + '@x.com'); await p.fill('#password', 'longenough1');
  await p.getByRole('button', { name: 'Create account' }).last().click();
  await p.setInputFiles('input[aria-label="Import wout-workouts.json"]', DATA);
  await p.getByText(/Imported \d+ workouts/).waitFor();
  return p;
}
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
async function logWorkout(p, weight, reps) {
  await p.goto(BASE + '/wout/#/workout');
  await p.getByRole('button', { name: 'Start workout' }).click();
  await p.getByRole('button', { name: 'Add exercise' }).first().click();
  await p.getByRole('dialog').getByRole('button', { name: /^Bench Press/ }).first().click();
  await p.getByLabel('Set 1 weight in pounds').fill(String(weight)); await p.keyboard.press('Enter');
  await p.getByLabel('Set 1 reps').fill(String(reps)); await p.keyboard.press('Enter');
  await p.getByRole('button', { name: 'Complete set 1' }).click();
  await p.getByRole('button', { name: 'Finish' }).click();
  await p.locator('.recap').waitFor();
}
(async () => {
  const b = await chromium.launch();
  // 1) Near miss: best bench est. 1RM in the data ≈ 174 lb (155×5 Brzycki). 150×5 ≈ 168.8 → within 10%, below best.
  let p = await setup(b, { style: 'bento' });
  await logWorkout(p, 150, 5);
  const kinds1 = await p.locator('.rc .rc-kicker').allInnerTexts();
  ok((await p.locator('.recap h1').innerText()) === 'Nice work', 'no-record workout heading is "Nice work"');
  ok(kinds1.includes('So close'), 'near-miss card shown: ' + kinds1.join(', '));
  const sugg = await p.locator('.rc.dashed').innerText();
  ok(/Beat it next time/.test(sugg), 'near miss shows a set to beat');
  // dots + share fallback
  const dots = await p.locator('.recap-dots button').count();
  if (dots > 1) { await p.locator('.recap-dots button').nth(dots - 1).click(); await p.waitForTimeout(700); ok(await p.locator('.recap-dots button').nth(dots - 1).getAttribute('aria-selected') === 'true', 'dot navigation moves to the last card'); }
  await p.evaluate(() => { delete navigator.share; });
  await p.getByRole('button', { name: 'Share card' }).click(); await p.waitForTimeout(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  ok(/Wout/.test(clip), 'share falls back to clipboard text: ' + JSON.stringify(clip.slice(0, 60)));
  await p.getByRole('button', { name: 'Done' }).click(); await p.waitForTimeout(200);
  ok(p.url().endsWith('#/history'), 'Done goes to History');

  // 2) Record, then edit the workout down → record disappears; badge updates.
  await logWorkout(p, 175, 5);
  ok(/record/.test(await p.locator('.recap h1').innerText()), 'heavier set breaks records: ' + await p.locator('.recap h1').innerText());
  const recapUrl = p.url();
  await p.goto(BASE + '/wout/#/history'); await p.waitForTimeout(200);
  const firstBadge = await p.locator('.group .list-row').first().locator('.rec-badges').count();
  ok(firstBadge === 1, 'newest workout has a record badge');
  await p.locator('.group .list-row').first().click();
  await p.getByRole('button', { name: 'Edit', exact: true }).click();
  const w = p.getByRole('dialog').getByLabel('Set 1 weight in pounds');
  await w.fill('100'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(await p.locator('.group .list-row').first().locator('.rec-badges').count() === 0, 'editing the set down removes the record badge');
  await p.goto(recapUrl); await p.locator('.recap').waitFor();
  ok(!/record/.test(await p.locator('.recap h1').innerText()), 'recap recomputes after edit: ' + await p.locator('.recap h1').innerText());

  // 3) Broken deep link
  await p.goto(BASE + '/wout/#/recap/does-not-exist'); await p.waitForTimeout(300);
  ok(await p.getByText('Workout not found').count() === 1, 'unknown recap id shows "Workout not found"');

  // 4) Goals controls
  await p.goto(BASE + '/wout/#/progress/goals'); await p.waitForTimeout(400);
  const firstCard = p.locator('.goal-row').first();
  const before = await firstCard.locator('.goal-row-target b').innerText();
  await firstCard.getByRole('button', { name: /Raise/ }).click(); await p.waitForTimeout(200);
  const after = await p.locator('.goal-row').first().locator('.goal-row-target b').innerText();
  ok(before !== after, `+ nudges the target: ${before} → ${after}`);
  await p.locator('.goal-row').first().getByRole('button', { name: /Lower/ }).click(); await p.waitForTimeout(200);
  ok(await p.locator('.goal-row').first().locator('.goal-row-target b').innerText() === before, '− restores it');
  // Adjust sheet on a lift goal
  const liftCard = p.locator('.goal-group').filter({ hasText: 'Bench Press' }).first();
  await liftCard.locator('.goal-row-target').first().click();
  const d = p.getByRole('dialog');
  await d.getByRole('button', { name: '8 reps' }).click();
  await d.getByRole('button', { name: '4 wk' }).click();
  for (let i = 0; i < 12; i++) await d.getByRole('button', { name: 'Raise target' }).click();
  const hard = await d.locator('.goal-meter strong').innerText();
  await d.getByRole('button', { name: 'Suggest for me' }).click(); await p.waitForTimeout(200);
  const soft = await d.locator('.goal-meter strong').innerText();
  ok(['Stretch', 'Unlikely'].includes(hard) && ['Easy', 'Realistic'].includes(soft), `realism meter reacts: raised → ${hard}, suggested → ${soft}`);
  await d.getByRole('button', { name: 'Save goal' }).click(); await p.waitForTimeout(300);
  ok(await p.getByRole('dialog').count() === 0, 'save closes the sheet');
  ok((await p.locator('.goal-group').allInnerTexts()).some(t => /Bench Press[\s\S]*× 8/.test(t)), 'saved goal shows × 8');
  // Ended goal: Set this goal
  const endedCount = async () => { const t = await p.locator('.goal-ended-title').count() ? await p.locator('.goal-ended-title').innerText() : ''; const m = /(\d+) goals? wrapped up/i.exec(t); return m ? Number(m[1]) : 0; };
  const openReview = async () => { const r = p.getByRole('button', { name: 'Review', exact: true }); if (await r.count()) { await r.first().click(); await p.waitForTimeout(200); } };
  await openReview();
  const firstRecapTitle = await p.locator('.goal-recap .goal-recap-title').first().innerText();
  const e0 = await endedCount();
  await p.getByRole('button', { name: 'Set this goal' }).first().click(); await p.waitForTimeout(400);
  const e1 = await endedCount();
  ok(e1 === e0 - 1, `"Set this goal" clears that ended goal (${e0} → ${e1}, was "${firstRecapTitle}")`);
  ok((p.errs.length === 0), 'no errors after setting suggested goal');
  // Fill all 3 dates, then one-tap add must still work by reusing an existing date
  const ideas = await p.getByRole('button', { name: /^Add goal/ }).count();
  if (ideas) { const g0 = (await p.locator('.goal-row').count()); await p.getByRole('button', { name: /^Add goal/ }).first().click(); await p.waitForTimeout(400); ok(await p.locator('.goal-row').count() === g0 + 1, '+ Add suggestion works even when goal dates are limited'); }
  // Remove a goal via sheet
  const n0 = await p.locator('.goal-row').count();
  await p.locator('.goal-row').last().locator('.goal-row-target').click();
  await p.getByRole('dialog').getByRole('button', { name: 'Remove goal' }).click(); await p.waitForTimeout(300);
  ok(await p.locator('.goal-row').count() === n0 - 1, 'remove goal works');
  ok(p.errs.length === 0, 'no page errors (bento) ' + JSON.stringify(p.errs));

  // 5) Narrow phone (320px), Expressive dark: no horizontal overflow on key screens
  p = await setup(b, { width: 320, dark: true });
  for (const route of ['history', 'progress/goals', 'progress/strength', 'progress/muscles', 'workout']) {
    await p.goto(BASE + '/wout/#/' + route); await p.waitForTimeout(350);
    ok(await overflow(p) <= 0, `320px no horizontal overflow: ${route}`);
  }
  await p.goto(BASE + '/wout/#/history'); await p.waitForTimeout(200);
  await p.locator('.group .list-row').first().click(); await p.getByRole('button', { name: 'Open cards' }).click(); await p.locator('.rc').first().waitFor();
  ok(await overflow(p) <= 0, '320px recap page has no page-level overflow');
  const cardFits = await p.locator('.rc').first().evaluate(el => el.scrollWidth <= el.clientWidth + 1);
  ok(cardFits, 'card content fits inside the card at 320px');
  await p.screenshot({ path: OUT + '/rig-320-dark-recap.png' });
  await p.goto(BASE + '/wout/#/progress/goals'); await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/rig-320-dark-goals.png', fullPage: true });
  ok(p.errs.length === 0, 'no page errors (expressive dark 320) ' + JSON.stringify(p.errs));
  console.log(failures ? `${failures} FAILURE(S)` : 'ALL E2E CHECKS PASSED');
  await b.close();
})().catch(e => { console.error(String(e).slice(0, 600)); process.exit(1); });
