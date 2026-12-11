// AI coach: bottom-right button, chat, Markdown answers, follow-ups, model choice, errors.
// Run the mock with MOCK_AI=1 so the stand-in AI endpoint is configured.
const { chromium } = require('playwright');
const [BASE, DATA, OUT, STYLE, SCHEME] = process.argv.slice(2);
let failures = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) failures++; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, timezoneId: 'America/New_York', colorScheme: SCHEME || 'light', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(s => { try { if (s) localStorage.setItem('wout-style', s); } catch {} }, STYLE ?? '');
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(BASE + '/wout/');
  await p.getByRole('tab', { name: 'Create account' }).click();
  const email = 'c' + Date.now() + '@x.com';
  await p.fill('#name', 'Sam Lee'); await p.fill('#email', email); await p.fill('#password', 'longenough1');
  await p.getByRole('button', { name: 'Create account' }).last().click();
  await p.setInputFiles('input[aria-label="Import wout-workouts.json"]', DATA);
  await p.getByText(/Imported 10 workouts/).waitFor();

  // Bottom-right button: add exercise on Workout, coach elsewhere; library moved to the top bar.
  ok(await p.locator('.fab').getAttribute('aria-label') === 'Add exercise', 'Workout keeps the add/search exercise button');
  await p.goto(BASE + '/wout/#/progress/strength'); await p.waitForTimeout(200);
  ok(await p.locator('.fab').getAttribute('aria-label') === 'AI coach', 'Progress shows the AI coach button');
  await p.getByRole('link', { name: 'Exercise library' }).click(); await p.waitForTimeout(200);
  ok(p.url().endsWith('#/exercises'), 'top-bar search opens the exercise library');
  ok(await p.locator('.fab').getAttribute('aria-label') === 'AI coach', 'Exercises shows the AI coach button');
  await p.goto(BASE + '/wout/#/history'); await p.waitForTimeout(200);

  await p.locator('.fab').click();
  const coach = p.getByRole('dialog', { name: 'AI coach' });
  await coach.waitFor();
  ok(await coach.locator('.coach-suggest button').count() >= 3, 'empty chat shows suggested questions');
  ok(/Claude Opus 5\.5/.test(await coach.locator('.coach-model').innerText()), 'header shows the current model');
  await p.screenshot({ path: `${OUT}/coach-empty-${STYLE || 'expr'}-${SCHEME || 'light'}.png` });

  // First question via suggestion → Markdown answer
  await coach.locator('.coach-suggest button').first().click();
  await coach.locator('.msg.ai .md').first().waitFor();
  const md = coach.locator('.msg.ai .md').first();
  ok(await md.locator('strong').count() >= 1, 'bold rendered');
  ok(await md.locator('h3, h4, h5, h6').count() === 1, 'heading rendered');
  ok(await md.locator('ol > li').count() === 2, 'numbered list rendered');
  ok(await md.locator('ol li ul li').count() === 1, 'nested bullet rendered');
  ok(await md.locator('table tr').count() === 3, 'table rendered');
  ok(await md.locator('code').count() === 1 && await md.locator('blockquote').count() === 1, 'inline code and quote rendered');
  ok(!(await md.innerText()).includes('**'), 'no raw Markdown markers visible');
  ok(/Claude Opus 5\.5/.test(await coach.locator('.msg-meta').first().innerText()), 'answer shows which model replied');

  // Follow-up: history is sent, data only once
  await coach.getByLabel('Message the coach').fill('And next week?');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.querySelectorAll('.msg.ai .md').length === 2);
  ok(/Turn 2/.test(await coach.locator('.msg.ai .md').nth(1).innerText()), 'follow-up answered');
  const log = await (await p.request.get(BASE + '/__ai')).json();
  const mine = log.slice(-2);
  ok(mine[0].count === 2 && mine[1].count === 4, `requests carry history (${mine.map(x => x.count)})`);
  ok(/Recent workouts/.test(mine[0].first) && /Strength \(best/.test(mine[0].first) && !mine[0].first.includes(email) && !/Sam Lee/.test(mine[0].first), 'context has workouts + strength, no name or email');
  await p.screenshot({ path: `${OUT}/coach-chat-${STYLE || 'expr'}-${SCHEME || 'light'}.png` });

  // Copy answer
  await coach.locator('.msg-meta button').first().click(); await p.waitForTimeout(150);
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  ok(/Short answer/.test(clip) && !clip.includes('**'), 'copy gives clean text');

  // Model picker in the header → next request uses it, Profile reflects it
  await coach.locator('.coach-model').click();
  await coach.getByRole('radio', { name: /Claude Haiku 5\.5/ }).click();
  await coach.getByLabel('Message the coach').fill('Quick check');
  await coach.getByRole('button', { name: 'Send' }).click();
  await p.waitForFunction(() => document.querySelectorAll('.msg.ai .md').length === 3);
  const log2 = await (await p.request.get(BASE + '/__ai')).json();
  ok(log2.at(-1).model === 'claude-haiku-5-5', 'chosen model sent to the server');
  ok(/Haiku/.test(await coach.locator('.msg-meta').nth(2).innerText()), 'answer labelled with the new model');

  // Error + retry
  await coach.getByLabel('Message the coach').fill('please fail');
  await p.keyboard.press('Enter');
  await coach.getByRole('alert').waitFor();
  ok(/529/.test(await coach.getByRole('alert').innerText()), 'server error shown with Retry');
  // New chat resets
  await coach.getByRole('button', { name: 'New chat' }).click();
  ok(await coach.locator('.msg').count() === 0 && await coach.locator('.coach-suggest').count() === 1, 'New chat clears the conversation');
  // 320px: no overflow inside the sheet
  await p.setViewportSize({ width: 320, height: 640 });
  await coach.locator('.coach-suggest button').nth(1).click();
  await coach.locator('.msg.ai .md').first().waitFor();
  const over = await p.evaluate(() => { const s = document.querySelector('.coach-scroll'); return s.scrollWidth - s.clientWidth; });
  ok(over <= 0, '320px: chat has no horizontal overflow (tables scroll inside their own box)');
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  ok(await p.getByRole('dialog', { name: 'AI coach' }).count() === 0, 'Escape closes the coach');
  await p.setViewportSize({ width: 390, height: 844 });

  // Profile model list
  await p.goto(BASE + '/wout/#/profile'); await p.waitForTimeout(250);
  ok(await p.getByRole('radio', { name: /Claude Haiku 5\.5/ }).getAttribute('aria-checked') === 'true', 'Profile shows the chosen model');
  await p.getByRole('radio', { name: /Claude Opus 5\.5/ }).click();
  await p.reload(); await p.waitForTimeout(400);
  ok(await p.getByRole('radio', { name: /Claude Opus 5\.5/ }).getAttribute('aria-checked') === 'true', 'model choice persists');
  await p.getByRole('radio', { name: /Claude Opus 5\.5/ }).scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${OUT}/coach-profile-${STYLE || 'expr'}-${SCHEME || 'light'}.png` });

  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close();
  console.log(failures ? `${failures} FAILED` : 'all passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
