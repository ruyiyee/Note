// A full room: host (hunter) + 4 survivors in five browsers through a local PeerJS server.
// A sixth player is turned away. Everyone starts the game and sees all five players move.
//   node tests/e2e/peer-server.cjs & npx vite preview --port 4180 & node tests/e2e/five-players.cjs
const { chromium } = require('playwright');
const BASE = (process.env.GAME_URL || 'http://localhost:4180/') + '?peerHost=127.0.0.1&peerPort=9000';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok -', m); };

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const errors = [];
  const open = async label => {
    const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(label + ' pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(label + ' console: ' + m.text()); });
    await page.goto(BASE);
    return page;
  };
  const host = await open('host');
  await host.fill('#name', 'Host');
  await host.click('#host');
  await host.waitForSelector('.lobby .code', { timeout: 15000 });
  const code = (await host.textContent('.lobby .code')).trim();
  const names = ['Ann', 'Ben', 'Cat', 'Dan'];
  const clients = [];
  for (const n of names) {
    const p = await open(n);
    await p.fill('#name', n); await p.fill('#code', code); await p.click('#join');
    await p.waitForSelector('.lobby', { timeout: 20000 });
    clients.push(p);
  }
  await host.waitForFunction(() => document.querySelectorAll('.seat').length === 5);
  assert((await host.textContent('.lobby h3')).includes('5/5'), 'lobby shows 5/5 players');
  const extra = await open('Eve');
  await extra.fill('#code', code); await extra.click('#join');
  await extra.waitForFunction(() => /full/.test(document.querySelector('#menu .err')?.textContent || ''), null, { timeout: 20000 });
  assert(true, 'sixth player is turned away: ' + await extra.textContent('#menu .err'));
  await extra.context().close();
  // Each survivor picks a different character.
  const chars = ['doctor', 'toymaker', 'magician', 'balloon'];
  for (let i = 0; i < 4; i++) await clients[i].click(`[data-char="${chars[i]}"]`);
  await sleep(800);
  assert(!(await host.$eval('#start', b => b.disabled)), 'host can start with 4 survivors');
  await host.selectOption('#map', 'train-yard'); // the carnival is covered by multiplayer.cjs
  await sleep(500);
  await host.click('#start');
  for (const p of [host, ...clients]) await p.waitForSelector('.view3d', { timeout: 15000 });
  assert(true, 'game started in all five browsers');
  const req = await host.evaluate(() => window.__game.game.required);
  assert(req === 5, 'five radios needed with four survivors (got ' + req + ')');
  // Every survivor walks right for a moment; each one's move shows up on the host and on another client.
  const before = await host.evaluate(() => Object.fromEntries(window.__game.game.players.map(p => [p.name, p.x])));
  for (const p of clients) { await p.bringToFront(); await p.keyboard.down('KeyD'); }
  await sleep(1500);
  for (const p of clients) { await p.bringToFront(); await p.keyboard.up('KeyD'); }
  await sleep(1000);
  const after = await host.evaluate(() => Object.fromEntries(window.__game.game.players.map(p => [p.name, p.x])));
  for (const n of names) assert(Math.abs(after[n] - before[n]) > 20, `${n} moved on the host (${before[n].toFixed(0)} → ${after[n].toFixed(0)})`);
  const onAnn = await clients[0].evaluate(() => Object.fromEntries(window.__game.game.players.map(p => [p.name, p.x])));
  for (const n of names.slice(1)) assert(Math.abs(onAnn[n] - after[n]) < 60, `Ann sees ${n} where the host has them`);
  await host.screenshot({ path: __dirname + '/shots/five-host.png' });
  // The train's lockdown reaches every client: skip ahead on the host, then Ann sees it lock.
  assert((await clients[0].evaluate(() => window.__game.game.map.id)) === 'train-yard', 'clients are on the train yard');
  await host.evaluate(() => { const t = window.__game.game.train; t.phase = 'warn'; t.t = 0.3; });
  await clients[0].bringToFront();
  await clients[0].waitForFunction(() => window.__game.game.train.phase === 'locked', null, { timeout: 5000 });
  await sleep(800);
  const shut = await clients[0].evaluate(() => window.__renderer.trainDebug().every(x => x.shut > 0.9));
  assert(shut, 'Ann sees the train locked with its doors shut');
  if (errors.length) { console.log(errors); process.exitCode = 1; } else console.log('no page errors');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
