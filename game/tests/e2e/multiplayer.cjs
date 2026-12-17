// Three browsers play online through a local PeerJS server:
//   node tests/e2e/peer-server.cjs & npx vite preview --port 4180 & node tests/e2e/multiplayer.cjs
const { chromium } = require('playwright');
const BASE = (process.env.GAME_URL || 'http://localhost:4180/') + '?peerHost=127.0.0.1&peerPort=9000';
const shots = __dirname + '/shots/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const errors = [];
  const open = async label => {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(label + ' pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(label + ' console: ' + m.text()); });
    await page.goto(BASE);
    return page;
  };
  const host = await open('host'), a = await open('alice'), b = await open('bob');

  await host.fill('#name', 'Host');
  await host.click('#host');
  await host.waitForSelector('.lobby .code', { timeout: 15000 });
  const code = (await host.textContent('.lobby .code')).trim();
  assert(/^[A-Z0-9]{5}$/.test(code), 'host got room code ' + code);

  for (const [p, n] of [[a, 'Alice'], [b, 'Bob']]) {
    await p.fill('#name', n);
    await p.fill('#code', code.toLowerCase());
    await p.click('#join');
    await p.waitForSelector('.lobby', { timeout: 20000 });
  }
  await host.waitForFunction(() => document.querySelectorAll('.seat').length === 3);
  assert(true, 'host lobby shows 3 players');
  // Joining with a wrong code fails with a message.
  const c = await open('carol');
  await c.fill('#code', 'ZZZZZ'); await c.click('#join');
  await c.waitForFunction(() => /No room|Could not/.test(document.querySelector('#menu .err')?.textContent || ''), null, { timeout: 20000 });
  assert(true, 'wrong code shows an error: ' + await c.textContent('#menu .err'));
  await c.context().close();

  // Host is hunter by default; Alice and Bob are survivors. Bob picks the Actress.
  await b.click('[data-char="magician"]');
  await host.waitForFunction(() => [...document.querySelectorAll('.seat')].some(s => s.textContent.includes('Bob') && s.textContent.includes('Magician')));
  assert(true, 'character pick from a client reaches the host');
  // A client cannot become hunter while a human hunter exists.
  await a.click('[data-role="hunter"]');
  await sleep(500);
  const aliceRole = await host.evaluate(() => window.__seat = [...document.querySelectorAll('.seat')].find(s => s.textContent.includes('Alice')).className);
  assert(aliceRole.includes('survivor'), 'second hunter is refused');
  await host.screenshot({ path: shots + 'mp-lobby-host.png' });

  await host.click('#start');
  for (const p of [host, a, b]) await p.waitForSelector('.view3d', { timeout: 10000 });
  assert(true, 'game started on all three');
  await sleep(1500);

  // --- Movement sync: Alice walks; the host sees her move to the same place.
  const ids = await host.evaluate(() => Object.fromEntries(window.__game.game.players.map(p => [p.name, p.id])));
  const posOnHost = name => host.evaluate(id => { const p = window.__game.game.players.find(x => x.id === id); return { x: p.x, y: p.y, hp: p.hp, state: p.state }; }, ids[name]);
  const before = await posOnHost('Alice');
  // Walk toward the middle of the map from wherever Alice started.
  const mid = await a.evaluate(() => ({ w: window.__game.map.w * 40, h: window.__game.map.h * 40 }));
  const vKey = before.y > mid.h / 2 ? 'KeyW' : 'KeyS', hKey = before.x > mid.w / 2 ? 'KeyA' : 'KeyD';
  await a.keyboard.down(vKey); await sleep(1500); await a.keyboard.up(vKey);
  await a.keyboard.down(hKey); await sleep(1200); await a.keyboard.up(hKey);
  await sleep(400);
  const aliceLocal = await a.evaluate(() => ({ ...window.__game.local }));
  const after = await posOnHost('Alice');
  console.log('alice local', aliceLocal, 'host sees', after);
  assert(Math.hypot(after.x - before.x, after.y - before.y) > 100, 'host saw Alice move');
  assert(Math.hypot(after.x - aliceLocal.x, after.y - aliceLocal.y) < 3, 'host and Alice agree on her position');

  // Bob sees Alice (teammates always visible) at the interpolated position.
  const bobSees = await b.evaluate(id => { const s = window.__game; const p = s.game.players.find(x => x.id === id); return s.posOf(p); }, ids.Alice);
  assert(Math.hypot(bobSees.x - after.x, bobSees.y - after.y) < 10, 'Bob sees Alice where she is');

  // Snapshot rate on a client.
  const rate = await a.evaluate(() => new Promise(r => { const g = window.__game.game; const t0 = g.tick; setTimeout(() => r((g.tick - t0) / 2), 2000); }));
  assert(rate > 50, 'client receives state about 60 ticks/s worth of updates (' + rate + ')');

  // --- Hunter hits Alice: move the host's hunter next to her and swing.
  await host.evaluate(([hid, aid]) => {
    const g = window.__game.game;
    const h = g.players.find(p => p.id === hid), s = g.players.find(p => p.id === aid);
    h.x = s.x - 40; h.y = s.y; h.f = 0;
  }, [ids.Host, ids.Alice]);
  await host.keyboard.press('Space');
  await sleep(700);
  const hit = await posOnHost('Alice');
  const aliceHp = await a.evaluate(() => window.__game.me.hp);
  assert(hit.hp === 1 && aliceHp === 1, 'hit on host reaches Alice (hp 1)');
  await a.screenshot({ path: shots + 'mp-alice-hit.png' });

  // --- Alice repairs a radio and passes a calibration check by pressing Space in the zone.
  await host.evaluate(aid => {
    const g = window.__game.game; const s = g.players.find(p => p.id === aid);
    const r = g.radios[0];
    const m = window.__game.map, solid = c => '#TRCGKOW '.includes(c);
    const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => !solid(m.tiles[(r.ty + dy) * m.w + r.tx + dx]));
    s.x = r.x + dx * 40; s.y = r.y + dy * 40; s.warp++;
    g.players.find(p => p.role === 'hunter').x = 100; // move the hunter away
  }, ids.Alice);
  await sleep(400);
  await a.keyboard.down('KeyE');
  // Answer a timing check from Alice's page with a value inside the zone. (The keyboard path is
  // covered by practice.cjs; three software-rendered browsers on one CPU make key timing unreliable here.)
  let ok = false;
  for (let attempt = 0; attempt < 4 && !ok; attempt++) {
    await a.evaluate(() => new Promise(resolve => {
      const tick = () => {
        const s = window.__game, c = s.me.calib;
        if (c) { s.input.calib = { id: c.id, v: c.zone + c.zlen / 2 }; resolve(); } else setTimeout(tick, 20);
      };
      tick();
    }));
    await sleep(800);
    ok = await host.evaluate(() => window.__game.game.events.some(e => e.kind === 'calibOk'));
  }
  const prog = await host.evaluate(() => window.__game.game.radios[0].prog);
  const progA = await a.evaluate(() => window.__game.game.radios[0].prog);
  assert(prog > 0.02 && Math.abs(prog - progA) < 0.02, `radio repairs on host (${prog.toFixed(3)}) and Alice sees it (${progA.toFixed(3)})`);
  assert(ok, 'Alice passed a calibration check over the network');
  await a.screenshot({ path: shots + 'mp-alice-decode.png' });
  await a.keyboard.up('KeyE');

  // --- Bob pulls a pallet down on the hunter.
  await host.evaluate(([hid, bid]) => {
    const g = window.__game.game; const pal = g.pallets[1];
    const h = g.players.find(p => p.id === hid), s = g.players.find(p => p.id === bid);
    const o = pal.axis === 'y' ? [0, 1] : [1, 0];
    s.x = pal.x - o[0] * 34; s.y = pal.y - o[1] * 34; s.warp++;
    h.x = pal.x + o[0] * 6; h.y = pal.y + o[1] * 6; h.act = null;
  }, [ids.Host, ids.Bob]);
  await sleep(400);
  await b.keyboard.press('KeyE');
  await sleep(400);
  const stunned = await host.evaluate(() => { const g = window.__game.game; return { pal: g.pallets[1].state, act: g.players.find(p => p.role === 'hunter').act?.kind }; });
  assert(stunned.pal === 'down' && stunned.act === 'stun', 'Bob\'s pallet stunned the hunter: ' + JSON.stringify(stunned));
  await host.screenshot({ path: shots + 'mp-host-stunned.png' });
  await b.screenshot({ path: shots + 'mp-bob.png' });

  // --- Bob (Magician) vanishes: the host (hunter) no longer draws him, Alice still sees him.
  await host.waitForFunction(id => { const p = window.__game.game.players.find(p => p.id === id); return p.act?.kind !== 'vault' && p.act?.kind !== 'palletVault'; }, ids.Bob);
  await b.keyboard.press('KeyQ');
  await sleep(500);
  const van = await host.evaluate(id => window.__game.game.players.find(p => p.id === id).vanishT, ids.Bob);
  assert(van > 1.5, 'Bob vanished for 3s (' + van.toFixed(2) + ' left)');
  const shown = await host.evaluate(id => window.__renderer.isDrawn(id), ids.Bob);
  const shownA = await a.evaluate(id => window.__renderer.isDrawn(id), ids.Bob);
  assert(!shown && shownA, 'the hunter cannot see Bob, Alice can');

  // --- Bob leaves: a bot takes over his survivor on the host.
  await b.context().close();
  await host.waitForFunction(id => window.__game.game.players.find(p => p.id === id).bot, ids.Bob, { timeout: 15000 });
  assert(true, 'disconnected player is replaced by a bot');

  // --- Host leaves: Alice is told.
  await host.context().close();
  await a.waitForSelector('#menu.active', { timeout: 15000 });
  const msg = await a.textContent('#menu .err');
  assert(/host left/i.test(msg), 'Alice is told the host left: ' + msg);

  const real = errors.filter(e => !/WebRTC|ICE|Could not connect to peer|Lost connection to server/i.test(e));
  if (real.length) { console.log(real.join('\n')); process.exitCode = 1; } else console.log('no page errors');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
