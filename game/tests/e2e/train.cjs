// Abandoned train on the Snowy Train Yard: walk into a carriage (its roof fades away), the red
// lights flash, every door and window locks, then everything opens again.
//   npx vite preview --port 4180 & node tests/e2e/train.cjs
const { chromium } = require('playwright');
const assert = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: Number(process.env.DSF || 1) });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(process.env.GAME_URL || 'http://localhost:4180/');
  await p.click('#practice'); await p.waitForSelector('.lobby');
  await p.selectOption('#map', 'train-yard');
  await p.click('#start'); await p.waitForSelector('.view3d');
  await p.waitForTimeout(1000);
  const put = (x, y) => p.evaluate(([x, y]) => {
    const s = window.__game, me = s.game.players.find(q => q.id === s.myId);
    me.x = x; me.y = y; if (s.local) { s.local.x = x; s.local.y = y; s.local.warp++; }
  }, [x, y]);
  const info = await p.evaluate(() => ({ cars: window.__game.game.map.train, phase: window.__game.game.train.phase }));
  assert(info.cars.length === 4 && info.phase === 'open', '4 carriages, open at the start');
  const c = info.cars[1]; // the one with the radio
  const inside = { x: (c.tx0 + 3.5) * 40, y: (c.ty0 + 2.5) * 40 };
  const outside = { x: (c.tx0 + 3.5) * 40, y: (c.ty1 + 2.5) * 40 };
  // Outside: roof on.
  await put(outside.x, outside.y); await p.waitForTimeout(800);
  let d = await p.evaluate(() => window.__renderer.trainDebug());
  assert(d[1].fade === 1, 'roof on while outside');
  await p.screenshot({ path: __dirname + '/shots/train-outside.png' });
  // Inside: roof cut away.
  await put(inside.x, inside.y); await p.waitForTimeout(1000);
  d = await p.evaluate(() => window.__renderer.trainDebug());
  assert(d[1].fade === 0 && d[0].fade === 1, 'roof of this carriage cut away, others kept: ' + JSON.stringify(d.map(x => x.fade)));
  await p.screenshot({ path: __dirname + '/shots/train-inside.png' });
  // Skip ahead to the warning.
  await p.evaluate(() => { const t = window.__game.game.train; t.t = 0.2; });
  await p.waitForFunction(() => window.__game.game.train.phase === 'warn', null, { timeout: 5000 });
  await p.waitForTimeout(400);
  const toast = await p.evaluate(() => document.body.innerText);
  assert(/red lights are flashing/i.test(toast), 'warning toast shown');
  await p.screenshot({ path: __dirname + '/shots/train-warning.png' });
  await p.waitForFunction(() => window.__game.game.train.phase === 'locked', null, { timeout: 8000 });
  await p.waitForTimeout(800);
  d = await p.evaluate(() => window.__renderer.trainDebug());
  assert(d.every(x => x.shut > 0.95), 'doors shut on every carriage');
  await p.screenshot({ path: __dirname + '/shots/train-locked-inside.png' });
  // Try to walk out of the left door: blocked.
  const before = await p.evaluate(() => { const s = window.__game; return s.game.players.find(q => q.id === s.myId).x; });
  await p.keyboard.down('KeyA'); await p.waitForTimeout(1800); await p.keyboard.up('KeyA');
  const after = await p.evaluate(() => { const s = window.__game; return s.game.players.find(q => q.id === s.myId).x; });
  assert(after < before && after > (c.tx0 + 1) * 40, `walked left but stayed inside (x ${before.toFixed(0)} -> ${after.toFixed(0)})`);
  // Locked from outside, next to a window: no climb prompt.
  const win = await p.evaluate(ci => window.__game.game.windows.find(w => w.train && w.ty === window.__game.game.map.train[ci].ty1 && w.tx > window.__game.game.map.train[ci].tx0 && w.tx < window.__game.game.map.train[ci].tx1), 1);
  await put(win.x, win.y + 36); await p.waitForTimeout(600);
  let prompt = await p.textContent('.hud-prompt').catch(() => '');
  assert(!/climb/i.test(prompt || ''), 'no climb prompt at a shut window: "' + prompt + '"');
  await p.screenshot({ path: __dirname + '/shots/train-locked-outside.png' });
  // Open again.
  await p.evaluate(() => { window.__game.game.train.t = 0.2; });
  await p.waitForFunction(() => window.__game.game.train.phase === 'open', null, { timeout: 5000 });
  await p.waitForTimeout(1200);
  prompt = await p.textContent('.hud-prompt').catch(() => '');
  assert(/climb/i.test(prompt || ''), 'climb prompt back once open: "' + prompt + '"');
  d = await p.evaluate(() => window.__renderer.trainDebug());
  assert(d.every(x => x.shut < 0.05), 'doors open again');
  if (errors.length) { console.log(errors); process.exitCode = 1; } else console.log('no page errors');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
