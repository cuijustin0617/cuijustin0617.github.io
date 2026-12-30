// iPhone widget: set up in Profile, live preview, style changes, copied script, summary after a workout, turn off.
const { chromium } = require('playwright');
const [BASE, DATA, OUT, STYLE, SCHEME] = process.argv.slice(2);
let failures = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) failures++; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: SCHEME || 'light', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(s => { try { if (s) localStorage.setItem('wout-theme', s); } catch {} }, STYLE ?? '');
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(BASE + '/wout/');
  await p.getByRole('button', { name: 'Create an account' }).click();
  await p.fill('#name', 'Sam Lee'); await p.fill('#email', 'w' + Date.now() + '@example.com'); await p.fill('#password', 'longenough1');
  await p.getByRole('button', { name: 'Create account' }).last().click();
  await p.setInputFiles('input[aria-label="Import wout-workouts.json"]', DATA);
  await p.getByText(/Imported \d+ workouts/).waitFor();
  const calls = []; p.on('request', r => { if (r.url().includes('wout_widgets')) calls.push(r.method()); });
  await p.goto(BASE + '/wout/#/profile');
  await p.getByRole('button', { name: /iPhone widget/ }).click();
  const sheet = p.getByRole('dialog', { name: 'iPhone widget' });
  if (process.env.NO_WIDGETS) { await sheet.getByText(/aren’t switched on/).waitFor(); ok(errs.length === 0, 'site without widget.sql explains itself'); await b.close(); process.exit(failures ? 1 : 0); }
  await sheet.locator('.wp-text').first().waitFor();
  ok(await sheet.getByRole('button', { name: 'Copy my script' }).count() === 0, 'no script before turning on');
  const shot = n => p.screenshot({ path: `${OUT}/widget-${n}-${STYLE || 'glacier'}-${SCHEME || 'light'}.png` });
  await shot('off');
  for (const s of ['Calendar', 'Strength', 'Minimal', 'Next up']) for (const f of ['Small', 'Large', 'Lock', 'Medium']) {
    await sheet.getByRole('radio', { name: s }).click(); await sheet.getByRole('radio', { name: f, exact: true }).click();
    const fits = await sheet.locator('.wd-stage').evaluate(e => { const h = e.firstElementChild.getBoundingClientRect(), r = e.getBoundingClientRect(); return h.left >= r.left && h.right <= r.right && h.bottom <= r.bottom && e.querySelectorAll('.wp-text').length > 0; });
    if (!fits) ok(false, `${s} ${f} preview fits`);
  }
  ok(true, 'all 16 style and size previews draw');
  ok(!calls.includes('PATCH') && !calls.includes('POST'), 'nothing is stored before turning on');
  await sheet.getByRole('button', { name: 'Turn on widget' }).click();
  await sheet.getByRole('button', { name: 'Copy my script' }).click();
  await sheet.getByRole('button', { name: 'Copied' }).waitFor();
  const script = await p.evaluate(() => navigator.clipboard.readText());
  const conf = JSON.parse(script.match(/const WOUT = (\{[\s\S]*?\});/)[1]);
  ok(script.startsWith('// Variables used by Scriptable.') && !script.includes('__WOUT__'), 'copied script is complete');
  ok(/^[0-9a-f]{64}$/.test(conf.link) && conf.code === BASE + '/wout/widget.min.js' && conf.api.endsWith('/rest/v1/rpc/wout_widget'), 'script has the private link and addresses');
  ok(!/eyJ|refresh_token|password/.test(script), 'script holds no login');
  const code = await (await fetch(conf.code)).text();
  ok(code.includes('const WoutWidget'), 'the design file is published');
  const read = async () => (await fetch(conf.api, { method: 'POST', headers: { apikey: conf.key, 'content-type': 'application/json' }, body: JSON.stringify({ p_token: conf.link }) })).json();
  const first = await read();
  ok(first.summary.groups.length === 5 && first.look.startsWith('next'), 'the link returns the summary: ' + first.look);
  await sheet.getByRole('radio', { name: 'Calendar' }).click(); await sheet.getByRole('radio', { name: 'Violet' }).click(); await sheet.getByRole('radio', { name: 'Dark', exact: true }).click();
  await p.waitForTimeout(400);
  ok((await read()).look === 'calendar violet dark', 'changing style in Wout changes the widget');
  await shot('on');
  await sheet.locator('.wd-off').scrollIntoViewIfNeeded(); await shot('steps');
  const wide = await sheet.evaluate(e => e.scrollWidth > e.clientWidth + 1); ok(!wide, 'no sideways scroll');
  await sheet.getByRole('button', { name: 'Close' }).click();

  // A finished workout reaches the widget without opening the setup again.
  await p.goto(BASE + '/wout/#/workout'); await p.reload();
  await p.getByRole('button', { name: /Empty workout|Start empty|Freestyle|Start workout/i }).first().click().catch(() => {});
  await p.locator('.fab').click();
  await p.getByRole('dialog').getByRole('searchbox').or(p.getByRole('dialog').locator('input').first()).first().fill('romanian deadlift');
  await p.getByRole('dialog').getByRole('button', { name: /Romanian Deadlift/ }).first().click();
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.getByRole('button', { name: /^(Complete|Mark|Log) set|set 1.*(done|complete)/i }).first().click();
  await p.waitForTimeout(1800);
  const after = await read();
  const ham = after.summary.groups.find(g => g.id === 'hamstrings');
  ok(ham.last > Date.now() - 120_000 && after.summary.groups[0].id !== 'hamstrings', 'a logged set moves that group to the end of the widget');
  ok(after.look === 'calendar violet dark', 'saving a workout keeps the chosen style');

  await p.goto(BASE + '/wout/#/profile'); await p.getByRole('button', { name: /iPhone widget/ }).click();
  ok(await sheet.getByRole('radio', { name: 'Calendar' }).getAttribute('aria-checked') === 'true', 'setup remembers the style');
  p.on('dialog', d => d.accept());
  await sheet.getByRole('button', { name: 'Turn off widget' }).click();
  await sheet.getByRole('button', { name: 'Turn on widget' }).waitFor();
  ok(await read() === null, 'turning off kills the link');
  ok(errs.length === 0, 'no page errors ' + errs.join(' '));
  await b.close(); console.log(failures ? `${failures} failed` : 'all passed'); process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FAIL', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
