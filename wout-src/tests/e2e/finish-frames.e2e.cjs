const { chromium, devices } = require('playwright');
const [BASE, DATA, OUT] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], timezoneId: 'America/New_York' });
  await ctx.addInitScript(() => { try { localStorage.setItem('wout-theme', 'violet'); } catch {} });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(BASE + '/wout/');
  await p.getByRole('button', { name: 'Create an account' }).tap();
  await p.fill('#name', 'S'); await p.fill('#email', 't' + Date.now() + '@x.com'); await p.fill('#password', 'longenough1');
  await p.getByRole('button', { name: 'Create account' }).last().tap();
  await p.setInputFiles('input[aria-label="Import wout-workouts.json"]', DATA);
  await p.getByText(/Imported \d+ workouts/).waitFor();
  await p.getByRole('button', { name: 'Repeat' }).first().tap();
  await p.getByRole('button', { name: 'Complete set 1' }).first().tap();
  await p.getByRole('button', { name: 'Complete set 2' }).first().tap();
  // Record what the screen shows in the first frames after tapping Finish.
  await p.evaluate(() => { window.__frames = []; const tick = () => { window.__frames.push((document.querySelector('.recap h1')?.textContent) || (document.body.innerText.includes('Workout not found') ? 'NOT FOUND' : document.querySelector('h1')?.textContent || '?')); if (window.__frames.length < 40) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await p.getByRole('button', { name: 'Finish' }).tap();
  await p.waitForTimeout(900);
  const frames = await p.evaluate(() => window.__frames);
  console.log('frames after Finish:', [...new Set(frames)].join(' → '), '| url:', p.url().split('#')[1]);
  console.log('errors:', errs); await b.close();
})().catch(e => { console.error(String(e).slice(0, 400)); process.exit(1); });
