// Past workouts (date picker), import from notes (photo → questions → review → editor → Finish), assisted pull-ups.
// Run the mock with MOCK_AI=1. Args: BASE DATA OUT PHOTO [bento]
process.env.TZ = 'America/New_York'; // match the browser so dates line up
const { chromium } = require('playwright');
const [BASE, DATA, OUT, PHOTO, STYLE] = process.argv.slice(2);
let failures = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) failures++; };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, timezoneId: 'America/New_York' });
  await ctx.addInitScript(s => { try { if (s) localStorage.setItem('wout-theme', s === 'bento' ? 'violet' : s); } catch {} }, STYLE ?? '');
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(BASE + '/wout/');
  await p.getByRole('button', { name: 'Create an account' }).click();
  await p.fill('#name', 'Sam Lee'); await p.fill('#email', 'i' + Date.now() + '@x.com'); await p.fill('#password', 'longenough1');
  await p.getByRole('button', { name: 'Create account' }).last().click();
  await p.setInputFiles('input[aria-label="Import wout-workouts.json"]', DATA);
  await p.getByText(/Imported \d+ workouts/).waitFor();
  const today = await p.evaluate(() => Date.now());
  const day = n => ymd(new Date(today - n * 86400000));
  const historyCount = async () => (await (await p.request.get(BASE + '/__rows')).json()).map(r => r.data.history.length).at(-1);

  // ---- Past workout from the idle screen
  let before; for (let i = 0; i < 40 && !before; i++) { before = await historyCount().catch(() => undefined); if (!before) await p.waitForTimeout(250); }
  await p.getByLabel('Log a past workout: choose its date').fill(day(3));
  await p.waitForTimeout(200);
  const chip = p.getByLabel('Workout date');
  ok(await chip.inputValue() === day(3), 'Past workout starts a workout on the picked date');
  ok(/^\w{3}, \w{3} \d+$/.test((await p.locator('.date-chip').innerText()).trim()), 'date chip shows the day: ' + (await p.locator('.date-chip').innerText()).trim());
  await p.screenshot({ path: `${OUT}/imp-past-${STYLE || 'expr'}.png` });
  // change the date with the chip; future dates are refused
  await chip.fill(day(1)); await p.waitForTimeout(150);
  ok(/Yesterday/.test(await p.locator('.date-chip').innerText()), 'chip moves the workout to yesterday');
  ok(await chip.getAttribute('max') === day(0), 'future dates blocked by the picker');
  // log a set and finish
  await p.getByRole('button', { name: 'Add exercise' }).first().click();
  const dlg = p.getByRole('dialog');
  await dlg.locator('input').first().fill('Assisted Pull');
  await dlg.getByRole('button', { name: /Assisted Pull Ups/ }).first().click();
  await p.waitForTimeout(200);
  const card = p.locator('.ex-card', { hasText: 'Assisted Pull Ups' });
  ok(/assist/i.test(await card.locator('.set-head').innerText()) && /assistance/.test(await card.innerText()), 'assisted pull-ups explain the weight is assistance');
  await card.getByLabel('Set 1 assistance in pounds').fill('40'); await card.getByLabel('Set 1 assistance in pounds').blur();
  await card.locator('button[aria-label^="Complete set 1"], button[aria-label^="Mark set 1"]').first().click();
  await p.waitForTimeout(150);
  await p.screenshot({ path: `${OUT}/imp-assisted-${STYLE || 'expr'}.png` });
  await p.getByRole('button', { name: 'Finish' }).click(); await p.waitForTimeout(500);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  const rows = await (await p.request.get(BASE + '/__rows')).json();
  const saved = rows.at(-1).data.history.find(h => h.exercises.some(e => e.exerciseId === 'assisted-pull-ups'));
  ok(saved && ymd(new Date(saved.finishedAt)) === day(1) && saved.exercises[0].sets.every(s => !s.completedAt || ymd(new Date(s.completedAt)) === day(1)), 'finished past workout saved on that date (sets too)');

  // ---- Import from notes
  await p.goto(BASE + '/wout/#/workout'); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Import notes' }).click();
  const sheet = p.getByRole('dialog', { name: 'Import from notes' });
  await sheet.waitFor();
  await p.setInputFiles('input[aria-label="Add photos of your notes"]', PHOTO);
  await sheet.locator('.import-photo img').waitFor();
  await sheet.getByLabel('Workout notes text').fill('pull ups 1 band 5x, 3');
  await p.screenshot({ path: `${OUT}/imp-input-${STYLE || 'expr'}.png` });
  await sheet.getByRole('button', { name: 'Read my notes' }).click();
  const qs = p.getByRole('dialog', { name: 'A few questions' });
  await qs.waitFor();
  let log = (await (await p.request.get(BASE + '/__ai')).json()).filter(x => x.task === 'import');
  const first = log.at(-1);
  ok(first.images === 1 && first.imageBytes[0] < 900_000, `photo sent once, downscaled (${Math.round(first.imageBytes[0] / 1024)} KB base64)`);
  ok(/Exercises this lifter logs/.test(first.context) && /bench-press \| Bench Press/.test(first.context) && /pull ups 1 band/.test(first.context) && !/@x\.com|Sam Lee/.test(first.context), 'context: your exercises + typed notes, no name/email');
  ok(/Reply only with JSON/.test(first.system), 'import instructions sent');
  ok(await qs.locator('.import-q').count() === 2, 'questions shown');
  await p.screenshot({ path: `${OUT}/imp-questions-${STYLE || 'expr'}.png` });
  await qs.getByRole('button', { name: 'About 40 lb' }).click();
  await qs.getByLabel(/Answer: "bench press 15s"/).fill('dumbbells, per hand');
  await qs.getByRole('button', { name: 'Continue' }).click();
  const review = p.getByRole('dialog', { name: 'Review import' });
  await review.waitFor();
  log = (await (await p.request.get(BASE + '/__ai')).json()).filter(x => x.task === 'import');
  ok(/How much does your pull-up band assist\? → About 40 lb/.test(log.at(-1).last) && /dumbbells, per hand/.test(log.at(-1).last), 'answers sent back to Claude');
  const drafts = review.locator('.import-draft');
  ok(await drafts.count() === 2, 'two workouts proposed');
  const push = await drafts.first().innerText();
  ok(/Dumbbell Bench Press/.test(push) && /15×6 ×3, 12\.5×6/.test(push), 'sets merged and summarized: ' + push.split('\n').slice(1, 3).join(' | '));
  ok(/single arm guy 5/.test(push) && /Unmatched/.test(push), 'unknown exercise kept aside, not guessed');
  const pull = await drafts.nth(1).innerText();
  ok(/Assisted Pull Ups/.test(pull) && /40×5 ×3/.test(pull) && /Today/.test(pull), 'assistance positive, reps rounded, future date refused');
  ok(/Assumed 15s are 15 lb dumbbells/.test(await review.innerText()), 'assumptions listed');
  await drafts.first().getByLabel('Date for Arms push').fill(day(2));
  await drafts.nth(1).getByLabel('Date for Arms pull').fill(day(1));
  await p.screenshot({ path: `${OUT}/imp-review-${STYLE || 'expr'}.png`, fullPage: false });
  await review.getByRole('button', { name: /Review & log \(1 of 2\)/ }).click();
  await p.waitForTimeout(400);
  // The first draft is now the workout being edited
  ok(await p.getByLabel('Workout date').inputValue() === day(2), 'opened in the editor on its date');
  ok(await p.locator('.ex-card').count() === 2, 'editor shows the matched exercises');
  ok(/Not matched: single arm guy/.test(await p.getByLabel(/Workout notes/).inputValue()), 'unmatched text kept in the note');
  // edit: remove the shoulder press, change a weight
  const sp = p.locator('.ex-card', { hasText: 'Dumbbell Shoulder Press' });
  await sp.getByRole('button', { name: /options|More/i }).first().click();
  await p.getByRole('menuitem', { name: /Remove/ }).click().catch(async () => { await p.getByRole('button', { name: /Remove exercise/ }).click(); });
  await p.waitForTimeout(200);
  ok(await p.locator('.ex-card').count() === 1, 'exercise removed in the editor');
  await p.screenshot({ path: `${OUT}/imp-editor-${STYLE || 'expr'}.png` });
  await p.getByRole('button', { name: 'Finish' }).click(); await p.waitForTimeout(500);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await p.goto(BASE + '/wout/#/workout'); await p.waitForTimeout(300);
  const queue = p.getByRole('region', { name: 'Imported workouts to review' });
  ok(await queue.count() === 1 && /Arms pull/.test(await queue.innerText()) && /Yesterday/.test(await queue.innerText()), 'second workout waits in the review list with its date');
  await p.screenshot({ path: `${OUT}/imp-queue-${STYLE || 'expr'}.png` });
  await p.reload(); await p.waitForTimeout(500);
  ok(await p.getByRole('region', { name: 'Imported workouts to review' }).count() === 1, 'review list survives a reload');
  await p.getByRole('region', { name: 'Imported workouts to review' }).getByRole('button', { name: 'Review' }).click(); await p.waitForTimeout(300);
  await p.getByRole('button', { name: 'Finish' }).click(); await p.waitForTimeout(500);
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  const after = await (await p.request.get(BASE + '/__rows')).json();
  const hist = after.at(-1).data.history;
  const armsPush = hist.find(h => h.exercises.some(e => e.exerciseId === 'dumbbell-bench-press') && ymd(new Date(h.finishedAt)) === day(2));
  const armsPull = hist.filter(h => h.exercises.some(e => e.exerciseId === 'assisted-pull-ups') && ymd(new Date(h.finishedAt)) === day(1)).find(h => h.exercises.some(e => e.exerciseId === 'romanian-deadlift'));
  ok(armsPush && armsPush.exercises.length === 1 && armsPush.exercises[0].sets.length === 4, 'Arms push saved on its date with the edit');
  ok(armsPull && armsPull.exercises.find(e => e.exerciseId === 'assisted-pull-ups').sets.every(s => s.weight === 40 && s.reps === 5), 'Arms pull saved with 40 lb assistance');
  ok(hist.length === 13, `three workouts added to the 10 imported (${hist.length})`);
  await p.goto(BASE + '/wout/#/workout'); await p.waitForTimeout(300);
  ok(await p.getByRole('region', { name: 'Imported workouts to review' }).count() === 0, 'review list empties');
  // Strength shows assisted pull-ups with assist wording
  await p.goto(BASE + '/wout/#/progress/strength'); await p.waitForTimeout(400);
  const body = await p.locator('main, body').first().innerText();
  ok(/Assisted Pull Ups/.test(body) && /lb assist/.test(body), 'strength list ranks assisted pull-ups with "lb assist"');
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close();
  console.log(failures ? `${failures} FAILED` : 'all passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
