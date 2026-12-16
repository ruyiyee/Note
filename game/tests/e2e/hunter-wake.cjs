// The hunter sees a black screen with red gothic text for the first 10 seconds, then the game.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 650 } });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(process.env.GAME_URL || 'http://localhost:4180/');
  await p.click('#practice'); await p.waitForSelector('.lobby');
  await p.click('[data-role="hunter"]');
  await p.click('#addS');
  await p.click('#start'); await p.waitForSelector('.view3d');
  await p.waitForTimeout(2500);
  const visible = await p.isVisible('.wake');
  const text = await p.textContent('.wake-line');
  const font = await p.$eval('.wake-line', e => getComputedStyle(e).fontFamily);
  await p.screenshot({ path: __dirname + '/shots/hunter-wake.png' });
  console.log('wake screen visible:', visible, '| text:', text, '| font:', font);
  await p.waitForFunction(() => window.__game.game.time > 10.5, null, { timeout: 30000 });
  await p.waitForTimeout(300);
  const gone = !(await p.isVisible('.wake'));
  console.log('gone after wake-up:', gone);
  await p.screenshot({ path: __dirname + '/shots/hunter-awake.png' });
  if (!visible || !gone || errors.length) { console.log(errors); process.exitCode = 1; }
  await b.close();
})();
