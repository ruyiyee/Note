// Fly the camera over each district of both maps (practice game, hunter view) and screenshot.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const map of ['carnival', 'train-yard']) {
    const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto('http://localhost:4180/');
    await p.click('#practice'); await p.waitForSelector('.lobby');
    await p.selectOption('#map', map);
    await p.click('#start'); await p.waitForSelector('.view3d');
    await p.waitForTimeout(1500);
    const spots = map === 'carnival' ? [[24.5, 18.5, 'carousel'], [75, 18, 'ferris'], [24, 54, 'bigtop'], [75, 54, 'haunted'], [50, 36, 'center']]
      : [[25, 5, 'station'], [56, 15, 'loco'], [40, 66, 'shed'], [88, 66, 'signal'], [50, 36, 'center']];
    for (const [tx, ty, name] of spots) {
      await p.evaluate(([x, y]) => { const s = window.__game; const me = s.game.players.find(q => q.id === s.myId); me.x = x * 40; me.y = (y + 4) * 40; if (s.local) { s.local.x = me.x; s.local.y = me.y; s.local.warp++; } }, [tx, ty]);
      await p.waitForTimeout(1200);
      await p.screenshot({ path: __dirname + `/shots/${map}-${name}.png` });
    }
    console.log(map, errs.length ? errs : 'no errors');
    await p.close();
  }
  await b.close();
})();
