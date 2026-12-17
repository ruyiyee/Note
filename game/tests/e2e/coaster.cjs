// Roller coaster on the carnival map: walk up to a station while the car waits, press E,
// ride (the camera follows), and get off at the next station.
//   npx vite preview --port 4180 & node tests/e2e/coaster.cjs
const { chromium } = require('playwright');
const assert = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(process.env.GAME_URL || 'http://localhost:4180/');
  await p.click('#practice'); await p.waitForSelector('.lobby');
  await p.selectOption('#map', 'carnival');
  await p.click('#start'); await p.waitForSelector('.view3d');
  await p.waitForTimeout(1000);
  // Stand at the station where the car is waiting (or will stop next).
  await p.waitForFunction(() => window.__game.game.coaster.wait > 1.5, null, { timeout: 60000 });
  await p.evaluate(() => {
    const s = window.__game, g = s.game, c = g.coaster, st = g.map.coaster[c.at];
    const me = g.players.find(q => q.id === s.myId);
    me.x = st.x + 20; me.y = st.y; if (s.local) { s.local.x = me.x; s.local.y = me.y; s.local.warp++; }
  });
  await p.waitForTimeout(300);
  const prompt = await p.textContent('.hud-prompt').catch(() => '');
  assert(/roller coaster/i.test(prompt || ''), 'prompt offers the ride: ' + prompt);
  await p.keyboard.press('KeyE');
  await p.waitForTimeout(300);
  const seat = await p.evaluate(() => window.__game.game.players.find(q => q.id === window.__game.myId).ride);
  assert(seat >= 0, 'on the coaster in seat ' + seat);
  await p.waitForFunction(() => window.__game.game.coaster.wait === 0, null, { timeout: 10000 });
  await p.waitForTimeout(1800);
  await p.screenshot({ path: __dirname + '/shots/coaster-ride.png' });
  const moved = await p.evaluate(() => { const g = window.__game.game; return g.coaster.at; });
  await p.waitForFunction(at => window.__game.game.coaster.at !== at && window.__game.game.coaster.wait > 0, moved, { timeout: 30000 });
  await p.keyboard.press('KeyE');
  await p.waitForTimeout(400);
  const after = await p.evaluate(() => { const g = window.__game.game, me = g.players.find(q => q.id === window.__game.myId), st = g.map.coaster[g.coaster.at]; return { ride: me.ride, d: Math.hypot(me.x - st.x, me.y - st.y) }; });
  assert(after.ride === -1 && after.d < 60, 'got off at the next station ' + JSON.stringify(after));
  await p.screenshot({ path: __dirname + '/shots/coaster-station.png' });
  if (errors.length) { console.log(errors); process.exitCode = 1; } else console.log('no page errors');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
