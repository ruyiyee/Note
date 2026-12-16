// A model file in models/ replaces a character's built-in figure. Needs a test model in dist:
//   python3 tests/e2e/make-test-glb.py dist/models/doctor.glb && echo '["doctor"]' > dist/models/models.json
// (then start the preview server; remove both files again before deploying).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1000, height: 640 } });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('GL Driver')) errors.push(m.text()); });
  await p.goto(process.env.GAME_URL || 'http://localhost:4180/');
  await p.click('#practice'); await p.waitForSelector('.lobby');
  await p.click('[data-char="doctor"]');
  await p.click('#start'); await p.waitForSelector('.view3d');
  await p.waitForTimeout(2500);
  await p.keyboard.press('KeyH');
  const ids = await p.evaluate(() => window.__renderer.customIds());
  if (!ids.includes('doctor')) errors.push('doctor model not used, custom ids: ' + JSON.stringify(ids));
  await p.screenshot({ path: __dirname + '/shots/custom-model.png' });
  if (errors.length) { console.log(errors); process.exitCode = 1; } else console.log('loaded without errors (see shots/custom-model.png)');
  await b.close();
})();
