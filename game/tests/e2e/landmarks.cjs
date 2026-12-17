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
    // Every big prop (K or O block of 4+ tiles) and every coaster station, found on the map itself.
    const spots = await p.evaluate(() => {
      const m = window.__game.game.map, seen = new Set(), out = [];
      for (let ty = 0; ty < m.h; ty++) for (let tx = 0; tx < m.w; tx++) {
        const ch = m.tiles[ty * m.w + tx];
        if (!'KOY'.includes(ch) || seen.has(ty * m.w + tx)) continue;
        const st = [[tx, ty]], comp = [];
        while (st.length) { const [x, y] = st.pop(); const k = y * m.w + x; if (seen.has(k) || m.tiles[k] !== ch) continue; seen.add(k); comp.push([x, y]); st.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]); }
        if (ch !== 'Y' && comp.length < 4) continue;
        const cx = comp.reduce((a, c) => a + c[0], 0) / comp.length, cy = comp.reduce((a, c) => a + c[1], 0) / comp.length;
        out.push([cx + 0.5, cy + 0.5, `${ch}-${Math.round(cx)}-${Math.round(cy)}`]);
      }
      return out;
    });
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
