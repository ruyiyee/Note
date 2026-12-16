// Screenshot of every character's outfit: node tests/e2e/showcase.cjs (with vite preview on 4180).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1200, height: 520 }, deviceScaleFactor: 2 });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto((process.env.GAME_URL || 'http://localhost:4180/') + '?showcase=still');
  await p.waitForTimeout(2500);
  await p.screenshot({ path: __dirname + '/shots/characters.png' });
  if (errors.length) { console.log(errors); process.exitCode = 1; }
  await b.close();
})();
