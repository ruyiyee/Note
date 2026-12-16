// Practice mode against bots: menu -> lobby -> 3D game. Run with `npx vite preview --port 4180` first.
const { chromium } = require('playwright');
const URL = process.env.GAME_URL || 'http://localhost:4180/';
const shots = __dirname + '/shots/';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.fill('#name', 'Ruyi');
  await page.screenshot({ path: shots + 'menu.png' });
  await page.click('#practice');
  await page.waitForSelector('.lobby');
  // Default: me as survivor + bot hunter. Add two bot survivors.
  await page.click('#addS');
  await page.click('#addS');
  await page.screenshot({ path: shots + 'lobby.png' });
  const seats = await page.$$eval('.seat', els => els.length);
  if (seats !== 4) throw new Error('expected 4 seats, got ' + seats);
  // Pick the Chameleon Actress and the map from MAP (default carnival).
  await page.click('[data-char="actress"]');
  await page.selectOption('#map', process.env.MAP || 'carnival');
  await page.click('#start');
  await page.waitForSelector('.view3d');
  await page.waitForTimeout(1500);
  await page.keyboard.press('KeyH');
  await page.screenshot({ path: shots + (process.env.MAP || 'carnival') + '-start.png' });
  // Walk right for a second and check we moved.
  const p0 = await page.evaluate(() => { const s = window.__game; const me = s.me; return { x: me.x, y: me.y }; });
  const mid = await page.evaluate(() => ({ w: window.__game.map.w * 40, h: window.__game.map.h * 40 }));
  const vKey = p0.y > mid.h / 2 ? 'KeyW' : 'KeyS', hKey = p0.x > mid.w / 2 ? 'KeyA' : 'KeyD';
  await page.keyboard.down(hKey); await page.waitForTimeout(1000); await page.keyboard.up(hKey);
  await page.keyboard.down(vKey); await page.waitForTimeout(700); await page.keyboard.up(vKey);
  const p1 = await page.evaluate(() => { const me = window.__game.me; return { x: me.x, y: me.y }; });
  console.log('moved', Math.round(p1.x - p0.x), Math.round(p1.y - p0.y));
  if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 80) throw new Error('player did not move');
  // Repair a radio and pass a timing check with the keyboard (Space pressed when the needle is in the zone).
  await page.evaluate(() => {
    const s = window.__game, g = s.game, me = s.me, m = s.map;
    const solid = c => '#TRCGKOW '.includes(c);
    const r = g.radios.find(r => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !solid(m.tiles[(r.ty + dy) * m.w + r.tx + dx])));
    const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => !solid(m.tiles[(r.ty + dy) * m.w + r.tx + dx]));
    me.x = r.x + dx * 40; me.y = r.y + dy * 40;
    const h = g.players.find(p => p.role === 'hunter'); h.x = 25 * 40; h.y = 18.5 * 40; g.time = Math.min(g.time, 1);
  });
  await page.keyboard.down('KeyE');
  // Watch the needle every frame (as a player would) and press Space once it is inside the zone.
  const calib = await page.evaluate(() => new Promise(resolve => {
    const t0 = performance.now();
    const frame = () => {
      const s = window.__game, c = s.me.calib;
      if (c) {
        const v = (s.serverNow() - c.start) / c.dur;
        if (v >= c.zone + 0.01 && v <= c.zone + c.zlen - 0.01) {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' }));
          window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ' }));
          setTimeout(() => resolve({ at: v, zone: [c.zone, c.zone + c.zlen], ok: s.game.events.some(e => e.kind === 'calibOk') }), 150);
          return;
        }
      }
      if (performance.now() - t0 > 20000) return resolve(null);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }));
  await page.keyboard.up('KeyE');
  console.log('calibration', JSON.stringify(calib));
  if (!calib || !calib.ok) throw new Error('keyboard calibration check failed');
  await page.screenshot({ path: shots + (process.env.MAP || 'carnival') + '-repair.png' });
  // Frame rate check
  const fps = await page.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / 2); }; requestAnimationFrame(f); }));
  console.log('fps (software GL in CI)', fps);
  // Let the bots play a while and take a picture.
  await page.waitForTimeout(8000);
  await page.screenshot({ path: shots + (process.env.MAP || 'carnival') + '-later.png' });
  const state = await page.evaluate(() => { const g = window.__game.game; return { t: g.time, radios: g.radios.map(r => +r.prog.toFixed(2)), players: g.players.map(p => p.name + ':' + p.state + ':' + p.hp) }; });
  console.log(JSON.stringify(state));
  if (errors.length) { console.log(errors.join('\n')); process.exitCode = 1; }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
