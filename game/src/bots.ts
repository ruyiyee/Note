// Simple computer players so a game works with any number of humans.
import { TILE, findPath, tileAt, Spot, onTrainWall } from './map';
import { Game, Player, Input, emptyInput, hunterOf, canSee, contextAction, solidFor, inPlay, T, trainLocked } from './sim';

interface Mem {
  inp: Input;
  path: Spot[];
  goalKey: string;
  replan: number;
  lastPos: { x: number; y: number; t: number };
  pressT: number;
  mashT: number;
  calibDone: number;
  wander: { x: number; y: number } | null;
  chase: { x: number; y: number; t: number } | null;
  fleeTo: { x: number; y: number } | null;
  fleeUntil: number;
  target: number;
  swingA: number;
  /** Station where the bot got on the roller coaster. */
  boardedAt: number;
  /** Seconds spent next to a wounded teammate without the heal starting, and who to leave alone until when. */
  mendStuck: number;
  skipMend: Map<number, number>;
}

const mems = new WeakMap<Game, Map<number, Mem>>();
export const debugMem = (g: Game, id: number) => mems.get(g)?.get(id);
function mem(g: Game, id: number): Mem {
  let m = mems.get(g);
  if (!m) { m = new Map(); mems.set(g, m); }
  let s = m.get(id);
  if (!s) {
    s = { inp: emptyInput(), path: [], goalKey: '', replan: 0, lastPos: { x: 0, y: 0, t: 0 }, pressT: 0, mashT: 0, calibDone: -1, wander: null, chase: null, fleeTo: null, fleeUntil: -1, target: -1, swingA: 0, boardedAt: -1, mendStuck: 0, skipMend: new Map() };
    m.set(id, s);
  }
  return s;
}

const rngs = new WeakMap<Game, () => number>();
/** Seeded randomness per game, so bot games can be replayed in tests. */
function rnd(g: Game): number {
  let r = rngs.get(g);
  if (!r) {
    let t = g.seed ^ 0x9e3779b9;
    r = () => { t = (t + 0x6d2b79f5) | 0; let x = Math.imul(t ^ (t >>> 15), t | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    rngs.set(g, r);
  }
  return r();
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

function pathCost(g: Game, p: Player) {
  const solid = solidFor(g, p);
  const locked = trainLocked(g);
  return (tx: number, ty: number) => {
    const c = tileAt(g.map, tx, ty);
    if (c === 'W') {
      if (locked && onTrainWall(g.map, tx, ty)) return Infinity;
      return p.role === 'hunter' ? 4 : 1;
    }
    // Train doors: shut while locked (solid); avoided while the red lights flash.
    if (c === 'D' && g.train?.phase === 'warn') return 20;
    if (c === 'P') {
      const pal = g.pallets.find(x => x.tx === tx && x.ty === ty);
      if (pal?.state === 'down') return p.role === 'hunter' ? 6 : 2;
      return 0;
    }
    return solid(tx, ty) ? Infinity : 0;
  };
}

/** A walkable point next to a solid object such as a radio or cage. */
function besideOf(g: Game, p: Player, o: { x: number; y: number }): { x: number; y: number } {
  const tx = Math.floor(o.x / TILE), ty = Math.floor(o.y / TILE);
  const solid = solidFor(g, p);
  if (!solid(tx, ty)) return o;
  let best = o, bd = Infinity;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (solid(tx + dx, ty + dy)) continue;
    const c = { x: (tx + dx + 0.5) * TILE, y: (ty + dy + 0.5) * TILE };
    const d = dist(c, p);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

function goTo(g: Game, p: Player, m: Mem, goal: { x: number; y: number }, key: string) {
  const inp = m.inp;
  if (m.goalKey !== key || m.replan <= 0) {
    m.goalKey = key;
    m.replan = 0.5;
    m.path = findPath(g.map, p.x, p.y, goal.x, goal.y, pathCost(g, p)) ?? [];
  }
  while (m.path.length && dist(m.path[0], p) < 12) m.path.shift();
  const wp = m.path[0] ?? goal;
  const dx = wp.x - p.x, dy = wp.y - p.y;
  const d = Math.hypot(dx, dy);
  if (d > 3) { inp.mx = dx / d; inp.my = dy / d; } else { inp.mx = 0; inp.my = 0; }
  // Climb through windows and over pallets that are in the way.
  const c = m.path[0] ? tileAt(g.map, m.path[0].tx, m.path[0].ty) : '';
  if ((c === 'W' || c === 'P') && d < 52 && m.pressT <= 0) {
    const ctx = contextAction(g, p);
    if (ctx && (ctx.kind === 'vault' || ctx.kind === 'palletVault' || ctx.kind === 'break')) { inp.nInteract++; m.pressT = 0.5; }
  }
  return dist(goal, p);
}

function stop(m: Mem) { m.inp.mx = 0; m.inp.my = 0; }

export function botInput(g: Game, p: Player, dt: number): Input {
  const m = mem(g, p.id);
  m.replan -= dt; m.pressT -= dt; m.mashT -= dt;
  const inp = m.inp;
  inp.interact = false; inp.walk = false; inp.calib = null;
  if (!inPlay(p)) { stop(m); return inp; }
  // Unstick: if we wanted to move but did not, re-plan with a small random detour.
  if (g.time - m.lastPos.t > 1) {
    if (dist(m.lastPos, p) < 6 && (inp.mx || inp.my) && !p.act) { m.replan = 0; m.wander = null; m.fleeTo = null; }
    m.lastPos = { x: p.x, y: p.y, t: g.time };
  }
  if (p.role === 'hunter') hunterBot(g, p, m);
  else survivorBot(g, p, m);
  return inp;
}

function survivorBot(g: Game, p: Player, m: Mem) {
  const inp = m.inp;
  const h = hunterOf(g);
  if (p.state === 'carried') {
    stop(m);
    if (m.mashT <= 0) { inp.nMash++; m.mashT = 0.22; }
    return;
  }
  if (p.state === 'caged') { stop(m); return; }
  if (p.state === 'downed') {
    if (p.char === 'doctor' && p.charges[0] !== 0 && (!h || dist(h, p) > 300)) { inp.nQ++; stop(m); return; }
    if (h) flee(g, p, m, h);
    return;
  }
  // Answer calibration checks: usually in the zone, sometimes late.
  if (p.calib && m.calibDone !== p.calib.id) {
    const c = p.calib;
    const want = c.zone + c.zlen / 2;
    if ((g.time - c.start) / c.dur >= want) {
      m.calibDone = c.id;
      inp.calib = { id: c.id, v: rnd(g) < 0.85 ? want : Math.min(1, want + 0.3) };
    }
  }
  // Run when the hunter is close, or a bit further away but heading this way.
  const toward = h ? Math.cos(Math.atan2(p.y - h.y, p.x - h.x) - h.f) > 0.6 : false;
  // Survivors feel the heartbeat when the hunter is near, even without seeing it.
  if (h && h.state === 'free' && g.time > T.hunterWake && (dist(h, p) < 220 || (dist(h, p) < 330 && toward && (canSee(g, p, h) || dist(h, p) < T.terror)))) m.fleeUntil = g.time + 2.5;
  // Keep running for a moment once started, so the bot does not flip between running and working.
  const seesHunter = h && h.state === 'free' && g.time < m.fleeUntil && dist(h, p) < 420;
  // Roller coaster: ride to the next station, then get off.
  const c = g.coaster;
  if (c && p.ride >= 0) {
    stop(m);
    if (c.wait > 0 && c.at !== m.boardedAt && m.pressT <= 0) { inp.nInteract++; m.pressT = 0.5; }
    return;
  }
  // Running from the hunter past a waiting car: jump on.
  if (c && seesHunter && h && c.wait > 0.6 && c.seats.includes(-1) && dist(g.map.coaster[c.at], p) < 70 && dist(h, p) > 60 && m.pressT <= 0) {
    stop(m); inp.nInteract++; m.pressT = 0.5; m.boardedAt = c.at; return;
  }
  if (seesHunter && h) {
    // The Magician vanishes when the hunter gets close.
    if (p.char === 'magician' && p.cd[0] <= 0 && p.charges[0] !== 0 && p.vanishT <= 0 && dist(h, p) < 200) inp.nQ++;
    flee(g, p, m, h);
    return;
  }
  m.fleeTo = null;
  // Rescue a caged teammate when the hunter is not camping the cage.
  const caged = g.players.find(o => o.state === 'caged' && o.id !== p.id && (!h || dist(h, o) > 220) && o.cageProg > 0.15);
  // Balloon Seller: sandbag a cage with a teammate in it, or the empty cage the hunter is carrying someone to.
  if (p.char === 'balloon' && p.cd[0] <= 0) {
    const anyCaged = g.players.find(o => o.state === 'caged' && o.id !== p.id && dist(o, p) < 250 && o.ballastT <= 0);
    const carrying = h && h.carrying >= 0;
    const near = g.cages.filter(c => !c.ballast && c.occ < 0 && dist(c, p) < 250).sort((a, b) => dist(a, p) - dist(b, p))[0];
    if (anyCaged || (carrying && near && !g.cages.some(c => c.occ < 0 && dist(c, p) < dist(near, p)))) inp.nQ++;
  }
  if (caged && !g.players.some(o => o.id !== p.id && o.act?.kind === 'rescue')) {
    goTo(g, p, m, besideOf(g, p, caged), 'rescue' + caged.id);
    if (dist(caged, p) < T.interactR) { stop(m); inp.interact = true; }
    return;
  }
  const downed = g.players.find(o => o.state === 'downed' && o.id !== p.id && (!h || dist(h, o) > 260));
  if (downed) {
    if (goTo(g, p, m, downed, 'heal' + downed.id) < 40) { stop(m); inp.interact = true; }
    return;
  }
  // Someone is healing me: stand still until it is done.
  if (p.hp === 1 && g.players.some(o => o.id !== p.id && o.act?.kind === 'heal' && o.act.target === p.id)) { stop(m); return; }
  // Heal a wounded teammate nearby when the hunter is far away (one healer each).
  const hunterFar = (o: { x: number; y: number }) => !h || h.state !== 'free' || dist(h, o) > 320;
  const wounded = g.players
    .filter(o => o.role === 'survivor' && o.id !== p.id && o.state === 'free' && o.hp === 1 && o.ride < 0 && dist(o, p) < 520 && hunterFar(o) && hunterFar(p)
      && !g.players.some(x => x.id !== p.id && x.act?.kind === 'heal' && x.act.target === o.id) && (m.skipMend.get(o.id) ?? 0) < g.time)
    .sort((a, b) => dist(a, p) - dist(b, p))[0];
  if (wounded && !(p.hp === 1 && p.char !== 'doctor')) {
    if (goTo(g, p, m, wounded, 'mend' + wounded.id) < 40) {
      stop(m); inp.interact = true;
      // Something else (a window, say) is taking the key press: give up on this one for a while.
      if (p.act?.kind !== 'heal') { m.mendStuck += 1 / 60; if (m.mendStuck > 3) { m.skipMend.set(wounded.id, g.time + 15); m.mendStuck = 0; } }
      else m.mendStuck = 0;
    }
    return;
  }
  if (g.powered) {
    const open = g.gates.find(gt => gt.open);
    if (open) { goTo(g, p, m, open.out, 'out' + open.id); return; }
    const gate = [...g.gates].sort((a, b) => dist(a.lever, p) - dist(b.lever, p))[0];
    if (gate && goTo(g, p, m, gate.lever, 'gate' + gate.id) < T.interactR) { stop(m); inp.interact = true; }
    return;
  }
  if (g.hatch) { goTo(g, p, m, g.hatch, 'hatch'); return; }
  // Decode the nearest radio that is not crowded.
  const radios = g.radios.filter(r => !r.done)
    .map(r => ({ r, n: g.players.filter(o => o.id !== p.id && o.act?.kind === 'decode' && o.act.target === r.id).length }))
    .sort((a, b) => a.n - b.n || dist(a.r, p) - dist(b.r, p));
  const pick = radios[0]?.r;
  if (pick) {
    const spot = besideOf(g, p, pick);
    if (dist(pick, p) < T.interactR - 6) {
      stop(m);
      inp.interact = true;
      if (p.char === 'toymaker' && p.cd[0] <= 0 && !g.robots.some(r => r.radio === pick.id)) inp.nQ++;
    } else goTo(g, p, m, spot, 'radio' + pick.id);
  }
}

/** Run to a window or upright pallet that the hunter is not closer to, and use it when the hunter is near. */
function loop(g: Game, p: Player, m: Mem, h: Player): boolean {
  const dh = dist(h, p);
  const ctx = contextAction(g, p);
  if (ctx && dh < 150 && m.pressT <= 0) {
    // Only use it if it puts the obstacle between us and the hunter.
    const it = ctx.kind === 'vault' ? g.windows[ctx.target] : (ctx.kind === 'palletDrop' || ctx.kind === 'palletVault') ? g.pallets[ctx.target] : null;
    if (it) {
      const mySide = it.axis === 'x' ? Math.sign(p.x - it.x) : Math.sign(p.y - it.y);
      const hSide = it.axis === 'x' ? Math.sign(h.x - it.x) : Math.sign(h.y - it.y);
      const hunterNearIt = dist(h, it) < 110;
      if (ctx.kind === 'palletDrop' ? (hunterNearIt || mySide !== hSide) : mySide === hSide) {
        m.inp.nInteract++; m.pressT = 0.6; m.fleeTo = null; return true;
      }
    }
  }
  if (dh > 260) return false;
  let best: { x: number; y: number } | null = null, bd = 380;
  for (const it of [...g.windows, ...g.pallets.filter(x => x.state !== 'broken')]) {
    const d = dist(it, p);
    if (d > bd || dist(it, h) < d + 40) continue;
    best = it; bd = d;
  }
  if (!best) return false;
  goTo(g, p, m, best, 'loop' + best.x + ',' + best.y);
  return true;
}

/** Walking distance (in tiles) from a point to every tile, using a player's movement costs. */
function distField(g: Game, who: Player, x: number, y: number, maxCost: number): Float32Array {
  const W = g.map.w, N = W * g.map.h;
  const out = new Float32Array(N).fill(Infinity);
  const cost = pathCost(g, who);
  const s0 = Math.floor(y / TILE) * W + Math.floor(x / TILE);
  out[s0] = 0;
  const open: number[] = [s0];
  while (open.length) {
    // Small grid: a linear scan for the cheapest open node is fast enough.
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (out[open[i]] < out[open[bi]]) bi = i;
    const n = open[bi];
    open[bi] = open[open.length - 1]; open.pop();
    const d = out[n];
    if (d > maxCost) continue;
    const tx = n % W, ty = (n / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = tx + dx, ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= g.map.h) continue;
      const c = cost(nx, ny);
      if (c === Infinity) continue;
      const nn = ny * W + nx;
      const nd = d + 1 + c;
      if (nd < out[nn]) { if (out[nn] === Infinity) open.push(nn); out[nn] = nd; }
    }
  }
  return out;
}

function flee(g: Game, p: Player, m: Mem, h: Player) {
  if (p.state === 'free' && loop(g, p, m, h)) return;
  if (!m.fleeTo || dist(m.fleeTo, p) < 30 || m.replan <= 0) {
    // Pick the reachable tile that is furthest ahead of the hunter (hunter distance minus our distance).
    const mine = distField(g, p, p.x, p.y, 14);
    const theirs = distField(g, h, h.x, h.y, 40);
    const W = g.map.w;
    let best = -1, bs = -Infinity;
    for (let n = 0; n < mine.length; n++) {
      const dm = mine[n];
      if (dm === Infinity || dm < 2) continue;
      const c = tileAt(g.map, n % W, (n / W) | 0);
      if (c === 'W' || c === 'P' || c === 'E') continue;
      const dh = Math.min(theirs[n], 40);
      const score = dh * 1.0 - dm * 0.7 + (rnd(g) * 0.5);
      if (score > bs) { bs = score; best = n; }
    }
    m.fleeTo = best >= 0 ? { x: (best % W + 0.5) * TILE, y: (((best / W) | 0) + 0.5) * TILE } : null;
    m.replan = 0;
  }
  if (m.fleeTo) goTo(g, p, m, m.fleeTo, 'flee' + m.fleeTo.x + ',' + m.fleeTo.y);
}

function hunterBot(g: Game, p: Player, m: Mem) {
  const inp = m.inp;
  if (p.act && (p.act.kind === 'stun' || p.act.kind === 'teleport' || p.act.kind === 'break' || p.act.kind === 'pickup' || p.act.kind === 'cage')) { stop(m); return; }
  if (p.act?.kind === 'windup') { inp.mx = Math.cos(m.swingA); inp.my = Math.sin(m.swingA); return; }
  if (p.carrying >= 0) {
    const cage = g.cages.filter(c => c.occ < 0).sort((a, b) => dist(a, p) - dist(b, p))[0];
    if (cage) {
      goTo(g, p, m, besideOf(g, p, cage), 'cage' + cage.id);
      if (dist(cage, p) < T.interactR && m.pressT <= 0) { stop(m); inp.nInteract++; m.pressT = 0.5; }
    } else stop(m);
    return;
  }
  const downed = g.players.filter(o => o.state === 'downed').sort((a, b) => dist(a, p) - dist(b, p))[0];
  const seen = g.players.filter(o => o.role === 'survivor' && o.state === 'free' && o.ride < 0 && canSee(g, p, o)).sort((a, b) => dist(a, p) - dist(b, p));
  // Stick with the current target unless another survivor is much closer.
  const current = seen.find(o => o.id === m.target);
  const visible = current && !(seen[0] && dist(seen[0], p) < dist(current, p) * 0.6) ? current : seen[0];
  m.target = visible ? visible.id : (m.chase && g.time - m.chase.t < 4 ? m.target : -1);
  if (visible && (!downed || dist(visible, p) < 150)) {
    m.chase = { x: visible.x, y: visible.y, t: g.time };
    const d = dist(visible, p);
    if (d < 140 || !m.path.length) {
      const dx = visible.x - p.x, dy = visible.y - p.y;
      goTo(g, p, m, visible, 'chase' + visible.id);
      if (d < 140) { inp.mx = dx / d; inp.my = dy / d; }
    } else goTo(g, p, m, visible, 'chase' + visible.id);
    if (d < T.attackRange + visible.r - 4 && !p.act && m.pressT <= 0) {
      // Bots are not perfect: they sometimes swing a little off target or hesitate.
      m.pressT = 0.15 + rnd(g) * 0.35;
      m.swingA = Math.atan2(inp.my, inp.mx) + (rnd(g) - 0.5) * 1.4;
      inp.nAttack++;
    }
    return;
  }
  if (downed) {
    if (goTo(g, p, m, downed, 'down' + downed.id) < 45 && m.pressT <= 0) { inp.nInteract++; m.pressT = 0.4; }
    return;
  }
  // Professor: quiz when survivors are repairing nearby.
  if (p.char === 'professor' && p.cd[0] <= 0 && g.players.some(o => o.role === 'survivor' && o.act?.kind === 'decode' && dist(o, p) < T.quizR)) inp.nQ++;
  // Clockmaker: leave clocks around and jump to far-away noises.
  const noise = g.pings.filter(pg => pg.to === 'hunter' || pg.to === 'all').sort((a, b) => b.t - a.t)[0];
  if (p.char === 'clockmaker') {
    if (p.cd[0] <= 0 && g.clocks.length < 3 && !g.clocks.some(c => dist(c, p) < 500)) inp.nQ++;
    if (noise && p.cd[1] <= 0 && g.clocks.length && dist(noise, p) > 700) {
      const c = [...g.clocks].sort((a, b) => dist(a, noise) - dist(b, noise))[0];
      if (dist(c, noise) < dist(p, noise) - 300) { inp.aimX = c.x; inp.aimY = c.y; inp.nF++; }
    }
  }
  if (m.chase && g.time - m.chase.t < 4) {
    if (goTo(g, p, m, m.chase, 'last') < 30) m.chase = null;
    return;
  }
  if (noise) { m.chase = { x: noise.x, y: noise.y, t: g.time }; goTo(g, p, m, noise, 'noise' + noise.id); return; }
  // Patrol between radios.
  if (!m.wander || dist(m.wander, p) < 60) {
    const rs = g.radios.filter(r => !r.done);
    const r = rs[Math.floor(rnd(g) * rs.length)] ?? g.radios[0];
    m.wander = r ? besideOf(g, p, r) : null;
  }
  if (m.wander) goTo(g, p, m, m.wander, 'wander' + m.wander.x + ',' + m.wander.y);
}

/** Inputs for every bot this tick. */
export function botInputs(g: Game, dt: number, into: Map<number, Input>) {
  for (const p of g.players) if (p.bot) into.set(p.id, botInput(g, p, dt));
}

