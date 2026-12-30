const { chromium } = require('playwright');
const fs = require('fs');
const [OUT, BASE, DATA] = process.argv.slice(2);
const expected = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const N = expected.history.length, own = N === 10; // some counts below are known only for the original 10-workout export
const assert = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(BASE + '/wout/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.fill('#name', 'Sam Lee'); await page.fill('#email', 'sam@example.com'); await page.fill('#password', 'correct-horse');
  await page.getByRole('button', { name: 'Create account' }).last().click();
  await page.getByText('Coming from the old Wout?').waitFor({ timeout: 8000 });
  assert(true, 'sign up lands in app with import card');
  await page.screenshot({ path: OUT + '/sb-first-run.png' });

  // Import the real export through the first-run card
  await page.setInputFiles('input[aria-label="Import wout-workouts.json"]', DATA);
  await page.getByText(new RegExp(`Imported ${N} workouts`)).waitFor({ timeout: 5000 });
  assert(true, `import toast: ${N} workouts`);
  await page.waitForTimeout(2000);
  const rows = await (await page.request.get(BASE + '/__rows')).json();
  assert(rows.length === 1 && JSON.stringify(rows[0].data) === JSON.stringify(expected), 'server copy is byte-identical to the export');

  // Every screen renders the imported data
  await page.goto(BASE + '/wout/#/history');
  const historyRows = await page.locator('.group .list-row').count();
  assert(historyRows === N, `history shows all workouts (${historyRows})`);
  await page.screenshot({ path: OUT + '/sb-history.png' });
  await page.goto(BASE + '/wout/#/progress/strength'); await page.getByText('Top lift').waitFor();
  const lifts = await page.locator('.lift').count();
  assert(own ? lifts === 13 : lifts > 0, `strength ranks lifts (${lifts})`);
  await page.screenshot({ path: OUT + '/sb-strength.png' });
  await page.goto(BASE + '/wout/#/progress/goals'); await page.waitForTimeout(300);
  if (own) {
  const endedLabel = await page.locator('.goal-ended-title').innerText();
  assert(/4 goals wrapped up/i.test(endedLabel) && (await page.locator('.goal-group').count()) === 4 && (await page.locator('.goal-row').count()) === 4, 'both goals present: 4 ended targets (Dec 4) + 4 active (Apr 30)');
  }
  await page.screenshot({ path: OUT + '/sb-goals.png' });
  await page.goto(BASE + '/wout/#/progress/weight'); await page.waitForTimeout(300);
  await page.goto(BASE + '/wout/#/progress/muscles'); await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + '/sb-muscles.png' });

  // Stay signed in: brand-new tab/visit with the same browser storage → straight into the app
  const state = await ctx.storageState();
  await ctx.close();
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: state });
  const p2 = await ctx2.newPage();
  await p2.goto(BASE + '/wout/#/history');
  await p2.locator('.group .list-row').first().waitFor({ timeout: 8000 });
  assert(!(await p2.getByRole('button', { name: 'Sign in' }).count()), 'returning visit skips sign-in');

  // Log a new set on top of the imported history, confirm it syncs
  await p2.goto(BASE + '/wout/#/workout');
  await p2.getByRole('button', { name: 'Start workout' }).click();
  await p2.getByRole('button', { name: 'Add exercise' }).first().click();
  await p2.getByRole('dialog').getByRole('button', { name: /^Bench Press/ }).first().click();
  await p2.getByRole('button', { name: 'Complete set 1' }).click();
  await p2.waitForTimeout(1800);
  const after = (await (await p2.request.get(BASE + '/__rows')).json())[0];
  assert(after.data.active?.exercises[0]?.sets[0]?.done === true && after.data.history.length === N, 'new set syncs; imported history intact');

  // Conflict from another device
  await p2.request.get(BASE + '/__bump');
  await p2.getByRole('button', { name: 'Complete set 2' }).click();
  await p2.getByText('Workouts changed on another device.').waitFor({ timeout: 8000 });
  await p2.getByRole('button', { name: 'Keep this device' }).click();
  await p2.waitForTimeout(1500);
  assert(!(await p2.getByText('Workouts changed on another device.').isVisible()), 'conflict resolves with Keep this device');

  // Sign out → wrong password → sign in
  await p2.goto(BASE + '/wout/#/profile');
  await p2.getByRole('button', { name: 'Sign out' }).click();
  await p2.getByRole('button', { name: 'Sign in' }).last().waitFor();
  await p2.fill('#email', 'sam@example.com'); await p2.fill('#password', 'nope-nope');
  await p2.getByRole('button', { name: 'Sign in' }).last().click();
  const msg = await p2.getByRole('alert').textContent();
  assert(/incorrect/.test(msg), 'wrong password: ' + msg);
  await p2.fill('#password', 'correct-horse');
  await p2.getByRole('button', { name: 'Sign in' }).last().click();
  await p2.getByText('Profile').first().waitFor({ timeout: 8000 });
  const srv = (await (await p2.request.get(BASE + '/__rows')).json())[0];
  assert(srv.data.active.exercises[0].sets.filter(s => s.done).length === 2, 'kept-device edit (set 2) reached the server');
  await p2.goto(BASE + '/wout/#/workout');
  await p2.getByRole('button', { name: 'Set 2 completed' }).waitFor({ timeout: 8000 });
  assert(true, 'sign back in restores everything');

  // Duplicate account
  const p3 = await (await browser.newContext()).newPage();
  await p3.goto(BASE + '/wout/');
  await p3.getByRole('button', { name: 'Create an account' }).click();
  await p3.fill('#name', 'X'); await p3.fill('#email', 'sam@example.com'); await p3.fill('#password', 'whatever12');
  await p3.getByRole('button', { name: 'Create account' }).last().click();
  assert(/already exists/.test(await p3.getByRole('alert').textContent()), 'duplicate email rejected');
  assert(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error(String(e).slice(0, 600)); process.exit(1); });
