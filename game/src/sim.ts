// The game rules. Runs only on the host; clients receive snapshots of `Game`.
import { TILE, MapData, isSolidStatic, tileAt, moveCircle, pushOut, circleFits, lineOfSight, Passage, onTrainWall, SolidFn } from './map';
import { charById, Role } from './characters';

// ---------- Tuning ----------
export const T = {
  survivorR: 13, hunterR: 16,
  run: 170, walk: 95, crawl: 40, hunter: 190, hunterCarry: 160,
  boostMul: 1.5, hitBoost: 2,
  vision: 560, bushHide: 100, terror: 380,
  attackWindup: 0.3, attackRange: 62, attackArc: 1.05, wipe: 2.5, miss: 1.5,
  vaultWin: 0.55, vaultPallet: 0.75, hunterVault: 1.2, hunterVaultCarry: 1.5,
  palletDrop: 0.3, palletBreak: 2.0, palletStun: 2.5,
  pickup: 1, cageTime: 1, cageFirst: 90, cageSecond: 40, rescue: 3, borrowed: 6,
  healInjured: 8, healDowned: 10, decode: 70, gate: 18,
  // Computer hunters are a little slower so practice games are fair; against 3 or 4 survivors
  // they need more speed (index = survivors at the start).
  botHunterSpeed: [0.8, 0.8, 0.85, 0.98, 1.1],
  struggleFree: 2.5, mash: 0.035,
  calibDur: 1.4, calibZone: 0.14, calibFail: 0.03, calibBonus: 0.01,
  interactR: 58, noiseR: 900,
  // Pop quiz: every survivor is revealed for 2 s; radios being repaired within quizR take 1.5x as long for what is left.
  quizR: 600, quizReveal: 2, quizSlow: 1.5,
  vanish: 3, // Magician: seconds invisible
  ballast: 15, // Balloon Seller: seconds of slower cage, from when someone is put in
  hunterWake: 10, // survivors get a head start
  // Roller coaster: px per second along the track, seconds it waits at each station, seats.
  coasterSpeed: 330, coasterWait: 4, coasterSeats: 4,
  // Abandoned train: doors and windows open for 50-70 s (the first time 60 s), red lights flash
  // for 5 s, then every door and window is locked for 15 s.
  trainOpen: [50, 70], trainFirstOpen: 60, trainWarn: 5, trainLocked: 15,
} as const;

export type SState = 'free' | 'downed' | 'carried' | 'caged' | 'eliminated' | 'escaped';
export type ActKind =
  | 'vault' | 'palletDrop' | 'palletVault' | 'break' | 'pickup' | 'cage' | 'windup' | 'wipe' | 'miss' | 'stun'
  | 'decode' | 'heal' | 'rescue' | 'gate' | 'flinch' | 'selfHeal' | 'teleport';

/** Actions during which the player cannot steer (position comes from the host). */
export const LOCKED: ReadonlySet<ActKind> = new Set<ActKind>(['vault', 'palletDrop', 'palletVault', 'break', 'pickup', 'cage', 'stun', 'flinch', 'selfHeal', 'teleport']);
/** Channelled actions that last while the interact key is held and the player stands still. */
export const CHANNEL: ReadonlySet<ActKind> = new Set<ActKind>(['decode', 'heal', 'rescue', 'gate']);

export interface Act { kind: ActKind; t: number; dur: number; target: number; x0: number; y0: number; x1: number; y1: number }

export interface Calib { id: number; start: number; dur: number; zone: number; zlen: number }

export interface Player {
  id: number; name: string; role: Role; char: string; bot: boolean; connected: boolean;
  x: number; y: number; f: number; r: number;
  state: SState; hp: number;
  act: Act | null;
  boostT: number; invulnT: number; revealT: number; slowT: number; vanishT: number; ballastT: number;
  /** Seat on the roller coaster, or -1. */
  ride: number;
  carrying: number; carriedBy: number;
  cage: number; cageCount: number; cageProg: number;
  struggle: number; healProg: number;
  calib: Calib | null; nextCalib: number;
  running: boolean;
  cd: number[]; charges: number[];
  warp: number; seq: number;
}

export interface Radio { id: number; x: number; y: number; tx: number; ty: number; prog: number; done: boolean; quiz: boolean }
export interface Pallet { id: number; x: number; y: number; tx: number; ty: number; axis: 'x' | 'y'; state: 'up' | 'down' | 'broken' }
export interface Win { id: number; x: number; y: number; tx: number; ty: number; axis: 'x' | 'y'; /** In a train carriage wall (locks with the train). */ train: boolean }
export interface Cage { id: number; x: number; y: number; tx: number; ty: number; occ: number; ballast: boolean }
export interface Gate { id: number; lever: { x: number; y: number }; out: { x: number; y: number }; tiles: { tx: number; ty: number; x: number; y: number }[]; prog: number; open: boolean }
export interface Ping { id: number; x: number; y: number; kind: string; t: number; to: 'hunter' | 'survivors' | 'all' }
export interface Clock { id: number; x: number; y: number }
export interface Robot { id: number; x: number; y: number; radio: number; t: number; owner: number }
export interface GEvent { id: number; kind: string; x: number; y: number; who: number; time: number }

export interface Result { escaped: number; eliminated: number; winner: 'survivors' | 'hunter' | 'draw' }

export interface Game {
  map: MapData;
  time: number; tick: number;
  phase: 'play' | 'over';
  players: Player[];
  radios: Radio[]; pallets: Pallet[]; windows: Win[]; cages: Cage[]; gates: Gate[];
  required: number; decoded: number; powered: boolean;
  hatch: { x: number; y: number } | null;
  pings: Ping[]; clocks: Clock[]; robots: Robot[]; events: GEvent[];
  result: Result | null;
  nextId: number; seed: number; survivorsAtStart: number;
  coaster: Coaster | null;
  /** The abandoned train's lockdown cycle (null on maps without a train). `t` is seconds left in the phase. */
  train: TrainState | null;
}

export interface TrainState { phase: 'open' | 'warn' | 'locked'; t: number }

/** The roller coaster car. `pos` is the distance travelled along the loop of stations. */
export interface Coaster { pos: number; wait: number; at: number; seats: number[] }

/** Length of each track segment (station i to station i+1) and of the whole loop. */
export function coasterTrack(m: MapData): { seg: number[]; total: number; start: number[] } {
  const st = m.coaster;
  const seg = st.map((a, i) => { const b = st[(i + 1) % st.length]; return Math.hypot(b.x - a.x, b.y - a.y); });
  const start: number[] = [];
  let total = 0;
  for (const l of seg) { start.push(total); total += l; }
  return { seg, total, start };
}

/** Where the car is on the map (x, y) and which way it faces. */
export function coasterPoint(m: MapData, pos: number): { x: number; y: number; f: number } {
  const st = m.coaster;
  const { seg, total, start } = coasterTrack(m);
  let d = ((pos % total) + total) % total;
  let i = 0;
  while (i < seg.length - 1 && d >= start[i + 1]) i++;
  d -= start[i];
  const a = st[i], b = st[(i + 1) % st.length];
  const k = seg[i] ? d / seg[i] : 0;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, f: Math.atan2(b.y - a.y, b.x - a.x) };
}

/** Seat positions in the car: two rows of two. */
export function seatPoint(m: MapData, c: Coaster, seat: number): { x: number; y: number } {
  const p = coasterPoint(m, c.pos);
  const along = seat < 2 ? 12 : -12, side = seat % 2 ? 10 : -10;
  return { x: p.x + Math.cos(p.f) * along - Math.sin(p.f) * side, y: p.y + Math.sin(p.f) * along + Math.cos(p.f) * side };
}

export interface Input {
  mx: number; my: number;       // movement direction (local players and bots)
  px?: number; py?: number;     // reported position (remote clients move themselves)
  warp?: number;                // warp counter the reported position belongs to
  f?: number;                   // facing reported by a remote client
  moving?: boolean;
  walk: boolean; interact: boolean;
  nInteract: number; nAttack: number; nQ: number; nF: number; nMash: number;
  aimX: number; aimY: number;
  calib?: { id: number; v: number } | null;
  seq?: number;
}
export const emptyInput = (): Input => ({ mx: 0, my: 0, walk: false, interact: false, nInteract: 0, nAttack: 0, nQ: 0, nF: 0, nMash: 0, aimX: 0, aimY: 0 });

export interface Seat { id: number; name: string; role: Role; char: string; bot: boolean }

// ---------- RNG ----------
function rand(g: Game): number {
  let t = (g.seed = (g.seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------- Setup ----------
export function createGame(map: MapData, seats: Seat[], seed = Date.now() & 0xffffff): Game {
  const g: Game = {
    map, time: 0, tick: 0, phase: 'play', players: [],
    radios: map.radios.map((s, i) => ({ id: i, x: s.x, y: s.y, tx: s.tx, ty: s.ty, prog: 0, done: false, quiz: false })),
    pallets: map.pallets.map((s, i) => ({ id: i, x: s.x, y: s.y, tx: s.tx, ty: s.ty, axis: s.axis, state: 'up' })),
    windows: map.windows.map((s, i) => ({ id: i, x: s.x, y: s.y, tx: s.tx, ty: s.ty, axis: s.axis, train: onTrainWall(map, s.tx, s.ty) })),
    cages: map.cages.map((s, i) => ({ id: i, x: s.x, y: s.y, tx: s.tx, ty: s.ty, occ: -1, ballast: false })),
    gates: map.gates.map((d, i) => ({ id: i, lever: d.lever, out: d.out, tiles: d.tiles, prog: 0, open: false })),
    required: 0, decoded: 0, powered: false, hatch: null,
    pings: [], clocks: [], robots: [], events: [], result: null,
    coaster: map.coaster.length >= 2 ? { pos: 0, wait: T.coasterWait, at: 0, seats: Array(T.coasterSeats).fill(-1) } : null,
    train: map.train.length ? { phase: 'open', t: T.trainFirstOpen } : null,
    nextId: 1, seed, survivorsAtStart: 0,
  };
  const survivors = seats.filter(s => s.role === 'survivor');
  const spawns = [...map.survivorSpawns];
  for (let i = spawns.length - 1; i > 0; i--) { const j = Math.floor(rand(g) * (i + 1)); [spawns[i], spawns[j]] = [spawns[j], spawns[i]]; }
  let si = 0;
  for (const s of seats) {
    const def = charById(s.char);
    const sp = s.role === 'hunter' ? map.hunterSpawn : spawns[si++ % spawns.length];
    g.players.push({
      id: s.id, name: s.name, role: s.role, char: def.id, bot: s.bot, connected: true,
      x: sp.x, y: sp.y, f: 0, r: s.role === 'hunter' ? T.hunterR : T.survivorR,
      state: 'free', hp: 2, act: null,
      boostT: 0, invulnT: 0, revealT: 0, slowT: 0, vanishT: 0, ballastT: 0, ride: -1,
      carrying: -1, carriedBy: -1, cage: -1, cageCount: 0, cageProg: 0,
      struggle: 0, healProg: 0, calib: null, nextCalib: 5,
      running: false,
      cd: def.abilities.map(() => 0), charges: def.abilities.map(a => a.charges ?? -1),
      warp: 0, seq: 0,
    });
  }
  g.survivorsAtStart = survivors.length;
  // A lone survivor has no teammates to share the work, so needs fewer radios.
  g.required = Math.min(g.radios.length, survivors.length + 1);
  return g;
}

// ---------- Queries shared with the client ----------
export const byId = (g: Game, id: number) => g.players.find(p => p.id === id);
export const hunterOf = (g: Game) => g.players.find(p => p.role === 'hunter');
export const inPlay = (p: Player) => p.state !== 'eliminated' && p.state !== 'escaped';
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export function solidFor(g: Game, p: Player | null) {
  const map = g.map;
  return (tx: number, ty: number): boolean => {
    const c = tileAt(map, tx, ty);
    if (isSolidStatic(c)) return true;
    if (c === 'G') {
      const gate = g.gates.find(gt => gt.tiles.some(t => t.tx === tx && t.ty === ty));
      return !gate?.open;
    }
    if (c === 'P') {
      const pal = g.pallets.find(pl => pl.tx === tx && pl.ty === ty);
      return pal?.state === 'down';
    }
    if (c === 'D') return g.train?.phase === 'locked';
    if (c === 'E' && p && p.role === 'hunter') return true;
    return false;
  };
}

export const trainLocked = (g: Game) => g.train?.phase === 'locked';
/** Windows that can be climbed through right now (train windows are shut while it is locked). */
const openWindows = (g: Game) => (trainLocked(g) ? g.windows.filter(w => !w.train) : g.windows);
/** Extra tiles that block sight: the train's shut doors and shutters while it is locked. */
function sightBlock(g: Game): SolidFn | undefined {
  if (!trainLocked(g)) return undefined;
  return (tx, ty) => tileAt(g.map, tx, ty) === 'D' || (tileAt(g.map, tx, ty) === 'W' && onTrainWall(g.map, tx, ty));
}
/** Line of sight that also respects the locked train. */
export function sight(g: Game, x0: number, y0: number, x1: number, y1: number): boolean {
  return lineOfSight(g.map, x0, y0, x1, y1, sightBlock(g));
}

export function speedOf(g: Game, p: Player): number {
  if (p.role === 'hunter') {
    let s = p.carrying >= 0 ? T.hunterCarry : T.hunter;
    const k = p.act?.kind;
    if (p.bot) s *= T.botHunterSpeed[Math.min(g.survivorsAtStart, T.botHunterSpeed.length - 1)];
    if (k === 'windup') s *= 1.25;
    else if (k === 'wipe') s *= 0.3;
    else if (k === 'miss') s *= 0.5;
    return s;
  }
  if (p.state === 'downed') return T.crawl;
  if (p.state !== 'free') return 0;
  let s = T.run;
  if (p.boostT > 0) s *= T.boostMul;
  if (p.slowT > 0) s *= 0.75;
  return s;
}
export const walkMul = (p: Player) => (p.role === 'survivor' && p.state === 'free' && p.boostT <= 0 ? T.walk / T.run : 1);

export function canMove(p: Player, g?: Game): boolean {
  if (g && p.role === 'hunter' && g.time < T.hunterWake) return false;
  if (p.state === 'carried' || p.state === 'caged' || p.state === 'eliminated' || p.state === 'escaped') return false;
  if (p.ride >= 0) return false;
  if (p.act && LOCKED.has(p.act.kind)) return false;
  return true;
}

function nearPassage<P extends Passage | Pallet | Win>(list: P[], p: Player, r: number): P | null {
  let best: P | null = null, bd = r;
  for (const it of list) {
    const d = dist(it, p);
    if (d < bd) {
      // Must be standing on one side of it, not beside the wall.
      const off = it.axis === 'x' ? Math.abs(p.y - it.y) : Math.abs(p.x - it.x);
      if (off > TILE * 0.55) continue;
      bd = d; best = it;
    }
  }
  return best;
}

export interface Ctx { kind: string; label: string; target: number }

/** What pressing interact would do right now. Used by the host and for the on-screen prompt. */
export function contextAction(g: Game, p: Player): Ctx | null {
  if (p.act && LOCKED.has(p.act.kind)) return null;
  if (p.role === 'hunter') {
    if (p.carrying >= 0) {
      const cage = g.cages.filter(c => c.occ < 0 && dist(c, p) < T.interactR + 12).sort((a, b) => dist(a, p) - dist(b, p))[0];
      if (cage) return { kind: 'cage', label: 'Lock in cage', target: cage.id };
    } else {
      const down = g.players.filter(o => o.role === 'survivor' && o.state === 'downed' && dist(o, p) < 52).sort((a, b) => dist(a, p) - dist(b, p))[0];
      if (down) return { kind: 'pickup', label: 'Pick up', target: down.id };
    }
    const w = nearPassage(openWindows(g), p, 46);
    if (w) return { kind: 'vault', label: 'Climb through window', target: w.id };
    if (p.carrying < 0) {
      const pal = nearPassage(g.pallets.filter(x => x.state === 'down'), p, 50);
      if (pal) return { kind: 'break', label: 'Break pallet', target: pal.id };
    }
    return null;
  }
  if (p.state !== 'free') return null;
  const c = g.coaster;
  if (c && p.ride >= 0) {
    // On the coaster: get off at a station, or heal someone riding with you.
    if (c.wait > 0) return { kind: 'leave', label: 'Get off the roller coaster', target: c.at };
    const mate = g.players.find(o => o.id !== p.id && o.ride >= 0 && o.hp === 1 && o.state === 'free');
    return mate ? { kind: 'heal', label: `Heal ${mate.name}`, target: mate.id } : null;
  }
  if (c && c.wait > 0 && dist(g.map.coaster[c.at], p) < 70 && c.seats.includes(-1)) return { kind: 'board', label: 'Ride the roller coaster', target: c.at };
  const caged = g.players.find(o => o.state === 'caged' && o.id !== p.id && dist(o, p) < T.interactR + 12);
  if (caged) return { kind: 'rescue', label: `Rescue ${caged.name}`, target: caged.id };
  const w = nearPassage(openWindows(g), p, 46);
  if (w) return { kind: 'vault', label: 'Climb through window', target: w.id };
  const up = nearPassage(g.pallets.filter(x => x.state === 'up'), p, 52);
  if (up) return { kind: 'palletDrop', label: 'Pull down pallet', target: up.id };
  const down = nearPassage(g.pallets.filter(x => x.state === 'down'), p, 50);
  if (down) return { kind: 'palletVault', label: 'Vault pallet', target: down.id };
  const mate = g.players.filter(o => o.role === 'survivor' && o.id !== p.id && (o.state === 'downed' || (o.state === 'free' && o.hp === 1)) && dist(o, p) < 52)
    .sort((a, b) => dist(a, p) - dist(b, p))[0];
  if (mate) return { kind: 'heal', label: `Heal ${mate.name}`, target: mate.id };
  if (g.powered) {
    const gate = g.gates.find(gt => !gt.open && dist(gt.lever, p) < T.interactR + 10);
    if (gate) return { kind: 'gate', label: 'Open exit gate', target: gate.id };
  } else {
    const r = g.radios.filter(x => !x.done && dist(x, p) < T.interactR).sort((a, b) => dist(a, p) - dist(b, p))[0];
    if (r) return { kind: 'decode', label: 'Decode radio', target: r.id };
  }
  return null;
}

/** Can `viewer` see `target`? Teammates always see each other. */
export function canSee(g: Game, viewer: Player, target: Player): boolean {
  if (viewer.id === target.id) return true;
  if (target.state === 'caged' || target.state === 'carried') return true;
  if (target.state === 'eliminated' || target.state === 'escaped') return false;
  if (viewer.role === target.role) return true;
  if (viewer.role === 'hunter' && target.vanishT > 0) return false;
  if (viewer.role === 'hunter' && target.revealT > 0) return true;
  const d = dist(viewer, target);
  if (d > T.vision) return false;
  if (target.role === 'survivor' && tileAt(g.map, Math.floor(target.x / TILE), Math.floor(target.y / TILE)) === 'b' && d > T.bushHide) return false;
  return sight(g, viewer.x, viewer.y, target.x, target.y);
}

// ---------- Step ----------
interface Seen { nInteract: number; nAttack: number; nQ: number; nF: number; nMash: number; calibId: number; div: number }
const seenMap = new WeakMap<Game, Map<number, Seen>>();
function seen(g: Game, id: number): Seen {
  let m = seenMap.get(g);
  if (!m) { m = new Map(); seenMap.set(g, m); }
  let s = m.get(id);
  if (!s) { s = { nInteract: -1, nAttack: -1, nQ: -1, nF: -1, nMash: -1, calibId: -1, div: 0 }; m.set(id, s); }
  return s;
}

function event(g: Game, kind: string, x: number, y: number, who = -1) {
  g.events.push({ id: g.nextId++, kind, x, y, who, time: g.time });
}
function ping(g: Game, kind: string, x: number, y: number, to: Ping['to'], t = 3) {
  g.pings.push({ id: g.nextId++, kind, x, y, t, to });
}
function setAct(p: Player, kind: ActKind, dur: number, target = -1, x1 = p.x, y1 = p.y): void {
  p.act = { kind, t: 0, dur, target, x0: p.x, y0: p.y, x1, y1 };
}
function warpTo(g: Game, p: Player, x: number, y: number) {
  p.x = x; p.y = y; p.warp++;
  void g;
}

export function step(g: Game, inputs: Map<number, Input>, dt: number): void {
  if (g.phase !== 'play') return;
  g.time += dt;
  g.tick++;
  g.events = g.events.filter(e => g.time - e.time < 1.5);
  for (const pg of g.pings) pg.t -= dt;
  g.pings = g.pings.filter(pg => pg.t > 0);

  for (const p of g.players) {
    p.boostT = Math.max(0, p.boostT - dt);
    p.invulnT = Math.max(0, p.invulnT - dt);
    p.revealT = Math.max(0, p.revealT - dt);
    p.slowT = Math.max(0, p.slowT - dt);
    p.vanishT = Math.max(0, p.vanishT - dt);
    p.ballastT = Math.max(0, p.ballastT - dt);
    for (let i = 0; i < p.cd.length; i++) p.cd[i] = Math.max(0, p.cd[i] - dt);
  }

  for (const p of g.players) {
    const inp = inputs.get(p.id) ?? emptyInput();
    if (!inPlay(p)) continue;
    stepPlayer(g, p, inp, dt);
  }

  stepCoaster(g, dt);
  stepTrain(g, dt);

  // Carried survivors ride on the hunter.
  for (const p of g.players) {
    if (p.state === 'carried') {
      const h = byId(g, p.carriedBy);
      if (h) { p.x = h.x; p.y = h.y; }
    }
    if (p.state === 'caged') {
      // First time caged: 90s until the balloon floats away. Second time: 40s. Third time: at once.
      p.cageProg += (dt / (p.cageCount >= 2 ? T.cageSecond : T.cageFirst)) * (p.ballastT > 0 ? 0.5 : 1);
      if (p.cageProg >= 1) eliminate(g, p);
    }
  }

  // Robots decode by themselves.
  for (const rb of g.robots) {
    rb.t -= dt;
    const r = g.radios[rb.radio];
    if (r && !r.done && !g.powered) r.prog += (0.5 / T.decode) * dt * (r.quiz ? 1 / T.quizSlow : 1);
  }
  g.robots = g.robots.filter(rb => rb.t > 0 && !g.radios[rb.radio]?.done && !g.powered);

  for (const r of g.radios) if (!r.done && r.prog >= 1) finishRadio(g, r);

  // Hatch for the last survivor.
  const left = g.players.filter(p => p.role === 'survivor' && inPlay(p));
  if (!g.hatch && g.survivorsAtStart > 1 && left.length === 1 && g.map.hatchSpots.length) {
    const s = g.map.hatchSpots[Math.floor(rand(g) * g.map.hatchSpots.length)];
    g.hatch = { x: s.x, y: s.y };
    ping(g, 'hatch', s.x, s.y, 'all', 6);
    event(g, 'hatch', s.x, s.y);
  }
  for (const p of g.players) {
    if (p.role !== 'survivor' || (p.state !== 'free' && p.state !== 'downed')) continue;
    const c = tileAt(g.map, Math.floor(p.x / TILE), Math.floor(p.y / TILE));
    if (c === 'E' || (g.hatch && p.state === 'free' && dist(p, g.hatch) < 26)) {
      p.state = 'escaped'; p.act = null; p.calib = null;
      event(g, 'escape', p.x, p.y, p.id);
    }
  }

  if (g.survivorsAtStart > 0 && !g.players.some(p => p.role === 'survivor' && inPlay(p))) {
    const escaped = g.players.filter(p => p.state === 'escaped').length;
    const eliminated = g.players.filter(p => p.state === 'eliminated').length;
    g.phase = 'over';
    g.result = { escaped, eliminated, winner: escaped > eliminated ? 'survivors' : escaped < eliminated ? 'hunter' : 'draw' };
  }
}

/** The train's lockdown cycle: open, red lights flash, locked, open again. */
function stepTrain(g: Game, dt: number) {
  const tr = g.train;
  if (!tr) return;
  tr.t -= dt;
  if (tr.t > 0) return;
  const c = g.map.train;
  const x = ((Math.min(...c.map(k => k.tx0)) + Math.max(...c.map(k => k.tx1)) + 1) / 2) * TILE;
  const y = ((Math.min(...c.map(k => k.ty0)) + Math.max(...c.map(k => k.ty1)) + 1) / 2) * TILE;
  if (tr.phase === 'open') {
    tr.phase = 'warn'; tr.t += T.trainWarn;
    event(g, 'trainWarn', x, y);
  } else if (tr.phase === 'warn') {
    tr.phase = 'locked'; tr.t += T.trainLocked;
    event(g, 'trainLock', x, y);
    // Anyone standing in a doorway is pushed out of it, to whichever side is nearer.
    for (const p of g.players) {
      if (!inPlay(p) || p.state === 'carried' || p.state === 'caged' || p.ride >= 0) continue;
      if (p.act && (p.act.kind === 'vault' || p.act.kind === 'palletVault')) continue;
      const solid = solidFor(g, p);
      if (circleFits(p.x, p.y, p.r, solid)) continue;
      const res = pushOut(p.x, p.y, p.r, solid);
      warpTo(g, p, res.x, res.y);
    }
  } else {
    tr.phase = 'open';
    tr.t += T.trainOpen[0] + rand(g) * (T.trainOpen[1] - T.trainOpen[0]);
    event(g, 'trainOpen', x, y);
  }
}

function eliminate(g: Game, p: Player) {
  if (p.cage >= 0) { const c = g.cages[p.cage]; if (c) c.occ = -1; }
  p.cage = -1; p.state = 'eliminated'; p.act = null; p.calib = null;
  event(g, 'eliminated', p.x, p.y, p.id);
  ping(g, 'eliminated', p.x, p.y, 'all', 3);
}

function finishRadio(g: Game, r: Radio) {
  r.done = true; r.prog = 1;
  g.decoded++;
  event(g, 'radio', r.x, r.y);
  ping(g, 'radio', r.x, r.y, 'all', 3);
  for (const p of g.players) if (p.act?.kind === 'decode' && p.act.target === r.id) { p.act = null; p.calib = null; }
  if (g.decoded >= g.required && !g.powered) {
    g.powered = true;
    for (const p of g.players) if (p.act?.kind === 'decode') { p.act = null; p.calib = null; }
    for (const gt of g.gates) ping(g, 'gate', gt.lever.x, gt.lever.y, 'all', 8);
    event(g, 'powered', 0, 0);
  }
}

function stepPlayer(g: Game, p: Player, inp: Input, dt: number) {
  const s = seen(g, p.id);
  const press = (k: 'nInteract' | 'nAttack' | 'nQ' | 'nF' | 'nMash') => {
    const fresh = s[k] >= 0 && inp[k] > s[k];
    const n = s[k] < 0 ? 0 : Math.max(0, inp[k] - s[k]);
    s[k] = inp[k];
    return fresh ? n : 0;
  };
  const pInteract = press('nInteract'), pAttack = press('nAttack'), pQ = press('nQ'), pF = press('nF'), pMash = press('nMash');
  if (inp.seq !== undefined) p.seq = inp.seq;

  // --- advance the current action ---
  if (p.act) {
    const a = p.act;
    a.t += dt;
    if (a.kind === 'vault' || a.kind === 'palletVault') {
      const k = Math.min(1, a.t / a.dur);
      p.x = a.x0 + (a.x1 - a.x0) * k;
      p.y = a.y0 + (a.y1 - a.y0) * k;
    }
    if (CHANNEL.has(a.kind)) {
      const moved = inp.px !== undefined ? !!inp.moving : (inp.mx !== 0 || inp.my !== 0);
      if (!inp.interact || moved) { p.act = null; p.calib = null; }
      else channel(g, p, a, inp, dt, s);
    } else if (a.t >= a.dur) {
      finishAct(g, p, a);
    }
  }

  // --- carried: struggle ---
  if (p.state === 'carried') {
    if (pMash) p.struggle += pMash * T.mash;
    if (p.struggle >= 1) {
      const h = byId(g, p.carriedBy);
      breakFree(g, p, h);
    }
    return;
  }
  if (p.state === 'caged') return;

  // --- movement ---
  if (canMove(p, g)) {
    const sp = speedOf(g, p);
    const solid = solidFor(g, p);
    if (inp.px !== undefined && inp.py !== undefined) {
      // Remote client reports its own position. Accept it if it belongs to the
      // current warp and is reachable at this speed; slide along walls either way.
      if (inp.warp === p.warp) {
        const dx = inp.px - p.x, dy = inp.py - p.y;
        const d = Math.hypot(dx, dy);
        const max = T.run * T.boostMul * 1.3 * dt + 6;
        const k = d > max ? max / d : 1;
        const res = moveCircle(p.x, p.y, p.r, dx * k, dy * k, solid);
        p.running = d > 0.5 && !inp.walk;
        p.x = res.x; p.y = res.y;
        if (inp.f !== undefined) p.f = inp.f;
        // The client went somewhere the host could not follow (for example through a pallet
        // that had just been pulled down): after a moment, make it jump back to the host's position.
        s.div = Math.hypot(inp.px - p.x, inp.py - p.y) > 64 ? s.div + dt : 0;
        if (s.div > 0.4) { p.warp++; s.div = 0; }
      }
    } else {
      let mx = inp.mx, my = inp.my;
      const len = Math.hypot(mx, my);
      if (len > 1) { mx /= len; my /= len; }
      const v = sp * (inp.walk ? walkMul(p) : 1);
      if (len > 0.01) {
        const res = moveCircle(p.x, p.y, p.r, mx * v * dt, my * v * dt, solid);
        p.x = res.x; p.y = res.y;
        p.f = Math.atan2(my, mx);
        p.running = !inp.walk;
      } else p.running = false;
    }
  } else p.running = false;
  if (p.vanishT > 0 && p.state !== 'free') endVanish(g, p);

  if (p.state === 'downed') {
    if (pQ) useAbility(g, p, 0, inp);
    return;
  }

  if (p.role === 'hunter' && g.time < T.hunterWake) return;

  // --- presses ---
  if (pInteract && (!p.act || CHANNEL.has(p.act.kind) || p.act.kind === 'wipe' || p.act.kind === 'miss')) {
    const ctx = contextAction(g, p);
    if (ctx && !(p.role === 'hunter' && p.act && (p.act.kind === 'wipe' || p.act.kind === 'miss'))) startContext(g, p, ctx);
  }
  if (pAttack && p.role === 'hunter' && !p.act && p.carrying < 0) setAct(p, 'windup', T.attackWindup);
  if (pQ) useAbility(g, p, 0, inp);
  if (pF) useAbility(g, p, 1, inp);
  // Holding interact next to something channelled starts it too (no need to re-press).
  if (!p.act && inp.interact && p.role === 'survivor') {
    const ctx = contextAction(g, p);
    if (ctx && (ctx.kind === 'decode' || ctx.kind === 'heal' || ctx.kind === 'rescue' || ctx.kind === 'gate')) startContext(g, p, ctx);
  }
}

function startContext(g: Game, p: Player, ctx: Ctx) {
  switch (ctx.kind) {
    case 'vault': {
      const w = g.windows[ctx.target];
      const dur = p.role === 'hunter' ? (p.carrying >= 0 ? T.hunterVaultCarry : T.hunterVault) : T.vaultWin;
      startVault(g, p, w, 'vault', dur);
      break;
    }
    case 'palletVault': startVault(g, p, g.pallets[ctx.target], 'palletVault', T.vaultPallet); break;
    case 'palletDrop': dropPallet(g, p, g.pallets[ctx.target]); break;
    case 'break': setAct(p, 'break', T.palletBreak, ctx.target); break;
    case 'pickup': setAct(p, 'pickup', T.pickup, ctx.target); break;
    case 'cage': setAct(p, 'cage', T.cageTime, ctx.target); break;
    case 'board': {
      const c = g.coaster!;
      const seat = c.seats.indexOf(-1);
      if (seat < 0 || p.ride >= 0) break;
      c.seats[seat] = p.id; p.ride = seat; p.act = null; p.calib = null;
      const sp = seatPoint(g.map, c, seat); warpTo(g, p, sp.x, sp.y);
      event(g, 'board', p.x, p.y, p.id);
      break;
    }
    case 'leave': leaveCoaster(g, p); break;
    case 'decode': case 'heal': case 'rescue': case 'gate':
      if (p.act?.kind === ctx.kind && p.act.target === ctx.target) return;
      setAct(p, ctx.kind, Infinity, ctx.target);
      if (ctx.kind === 'decode') p.nextCalib = 3 + rand(g) * 5;
      break;
  }
}

function sideOf(p: { x: number; y: number }, it: { x: number; y: number; axis: 'x' | 'y' }) {
  return it.axis === 'x' ? Math.sign(p.x - it.x) || 1 : Math.sign(p.y - it.y) || 1;
}

function startVault(g: Game, p: Player, it: { x: number; y: number; axis: 'x' | 'y' }, kind: ActKind, dur: number) {
  const side = sideOf(p, it);
  const reach = TILE * 0.5 + p.r + 2;
  const x1 = it.axis === 'x' ? it.x - side * reach : it.x;
  const y1 = it.axis === 'y' ? it.y - side * reach : it.y;
  if (!circleFits(x1, y1, p.r, solidFor(g, p))) return;
  // Start lined up in front of the opening.
  const x0 = it.axis === 'x' ? it.x + side * reach : it.x;
  const y0 = it.axis === 'y' ? it.y + side * reach : it.y;
  p.act = { kind, t: 0, dur, target: -1, x0, y0, x1, y1 };
  p.f = it.axis === 'x' ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI / 2 : Math.PI / 2);
  p.warp++;
  if (p.role === 'survivor') noise(g, it.x, it.y, kind);
}

function noise(g: Game, x: number, y: number, kind: string) {
  event(g, kind, x, y);
  const h = hunterOf(g);
  if (h && dist(h, { x, y }) < T.noiseR) ping(g, 'noise', x, y, 'hunter', 2);
}

function dropPallet(g: Game, p: Player, pal: Pallet) {
  if (pal.state !== 'up') return;
  pal.state = 'down';
  setAct(p, 'palletDrop', T.palletDrop);
  noise(g, pal.x, pal.y, 'pallet');
  const side = sideOf(p, pal);
  // Anyone standing in the pallet's tile is pushed out; a hunter there is stunned.
  for (const o of g.players) {
    if (!inPlay(o) || o.state === 'caged' || o.state === 'carried') continue;
    const inX = Math.abs(o.x - pal.x) < TILE / 2 + o.r * 0.8;
    const inY = Math.abs(o.y - pal.y) < TILE / 2 + o.r * 0.8;
    if (!(inX && inY)) continue;
    if (o.role === 'hunter') {
      stun(g, o, T.palletStun);
      event(g, 'palletStun', o.x, o.y, o.id);
    }
    const oside = o.role === 'hunter' ? -side : (o.id === p.id ? side : sideOf(o, pal));
    const reach = TILE / 2 + o.r + 1;
    const nx = pal.axis === 'x' ? pal.x + oside * reach : o.x;
    const ny = pal.axis === 'y' ? pal.y + oside * reach : o.y;
    const res = pushOut(nx, ny, o.r, solidFor(g, o));
    warpTo(g, o, res.x, res.y);
  }
  p.act!.x0 = p.x; p.act!.y0 = p.y;
}

function stun(g: Game, h: Player, dur: number) {
  if (h.carrying >= 0) {
    const s = byId(g, h.carrying);
    if (s) breakFree(g, s, h, false);
  }
  setAct(h, 'stun', dur);
}

function breakFree(g: Game, s: Player, h: Player | undefined, stunHunter = true) {
  s.state = 'free'; s.hp = 1; s.carriedBy = -1; s.struggle = 0;
  s.boostT = 1.5; s.invulnT = 1;
  if (h) {
    h.carrying = -1;
    const res = pushOut(h.x + Math.cos(h.f + Math.PI) * 24, h.y + Math.sin(h.f + Math.PI) * 24, s.r, solidFor(g, s));
    warpTo(g, s, res.x, res.y);
    if (stunHunter) setAct(h, 'stun', T.struggleFree);
  }
  event(g, 'struggleFree', s.x, s.y, s.id);
}

function stepCoaster(g: Game, dt: number) {
  const c = g.coaster;
  if (!c) return;
  const { start, total } = coasterTrack(g.map);
  if (c.wait > 0) c.wait = Math.max(0, c.wait - dt);
  else {
    const next = (c.at + 1) % start.length;
    const target = next === 0 ? total : start[next];
    const from = c.pos % total;
    let to = from + T.coasterSpeed * dt;
    if (to >= target) { to = target % total; c.at = next; c.wait = T.coasterWait; }
    c.pos = to;
  }
  // Riders sit in their seats; anyone who is no longer free (or left the game) gives the seat back.
  c.seats.forEach((id, i) => {
    if (id < 0) return;
    const p = byId(g, id);
    if (!p || p.state !== 'free' || p.ride !== i) { c.seats[i] = -1; if (p) p.ride = -1; return; }
    const sp = seatPoint(g.map, c, i);
    p.x = sp.x; p.y = sp.y;
  });
}

function leaveCoaster(g: Game, p: Player) {
  const c = g.coaster;
  if (!c || p.ride < 0) return;
  const st = g.map.coaster[c.at];
  c.seats[p.ride] = -1;
  const a = (p.ride / T.coasterSeats) * Math.PI * 2;
  const res = pushOut(st.x + Math.cos(a) * 24, st.y + Math.sin(a) * 24, p.r, solidFor(g, p));
  p.ride = -1;
  warpTo(g, p, res.x, res.y);
  event(g, 'leave', p.x, p.y, p.id);
}

function endVanish(g: Game, p: Player) {
  p.vanishT = 0;
  event(g, 'reappear', p.x, p.y, p.id);
}

function hitSurvivor(g: Game, h: Player, s: Player) {
  if (s.vanishT > 0) endVanish(g, s);
  s.act = null; s.calib = null;
  s.healProg = 0;
  if (s.invulnT > 0 && s.invulnT < T.borrowed + 1) {
    s.invulnT = 0;
    s.boostT = T.hitBoost;
    event(g, 'block', s.x, s.y, s.id);
    return;
  }
  s.hp = g.powered ? 0 : s.hp - 1;
  event(g, 'hit', s.x, s.y, s.id);
  if (s.hp <= 0) {
    s.hp = 0; s.state = 'downed'; s.boostT = 0;
    event(g, 'down', s.x, s.y, s.id);
  } else s.boostT = T.hitBoost;
  void h;
}

function finishAct(g: Game, p: Player, a: Act) {
  p.act = null;
  switch (a.kind) {
    case 'vault': case 'palletVault':
      p.x = a.x1; p.y = a.y1; p.warp++;
      break;
    case 'windup': {
      // Hit the closest survivor (or robot) in front of the hunter.
      const fx = Math.cos(p.f), fy = Math.sin(p.f);
      let best: Player | null = null, bd = Infinity;
      for (const s of g.players) {
        if (s.role !== 'survivor' || s.state !== 'free' || s.ride >= 0) continue;
        const dx = s.x - p.x, dy = s.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d > T.attackRange + s.r) continue;
        const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dy * fy) / (d || 1))));
        if (d > p.r + s.r && ang > T.attackArc) continue;
        if (!sight(g, p.x, p.y, s.x, s.y)) continue;
        if (d < bd) { bd = d; best = s; }
      }
      let hit = false;
      if (best) { hitSurvivor(g, p, best); hit = true; }
      for (const rb of g.robots) {
        const d = Math.hypot(rb.x - p.x, rb.y - p.y);
        if (d < T.attackRange + 10) { rb.t = 0; hit = true; event(g, 'robotBroken', rb.x, rb.y); }
      }
      event(g, hit ? 'swingHit' : 'swing', p.x + fx * 30, p.y + fy * 30, p.id);
      setAct(p, hit ? 'wipe' : 'miss', hit ? T.wipe : T.miss);
      break;
    }
    case 'break': {
      const pal = g.pallets[a.target];
      if (pal && pal.state === 'down') { pal.state = 'broken'; event(g, 'palletBroken', pal.x, pal.y); }
      break;
    }
    case 'pickup': {
      const s = byId(g, a.target);
      if (s && s.state === 'downed' && dist(s, p) < 80 && p.carrying < 0) {
        s.state = 'carried'; s.carriedBy = p.id; s.struggle = 0; s.act = null; s.healProg = 0;
        p.carrying = s.id;
        event(g, 'pickup', p.x, p.y, s.id);
      }
      break;
    }
    case 'cage': {
      const c = g.cages[a.target];
      const s = byId(g, p.carrying);
      if (c && s && c.occ < 0 && dist(c, p) < T.interactR + 30) {
        p.carrying = -1;
        s.carriedBy = -1; s.state = 'caged'; s.cage = c.id; s.cageCount++;
        s.x = c.x; s.y = c.y; s.warp++;
        c.occ = s.id;
        if (s.cageCount >= 3) eliminate(g, s);
        else {
          s.cageProg = 0;
          if (c.ballast) { c.ballast = false; s.ballastT = T.ballast; event(g, 'ballastOn', c.x, c.y, s.id); }
          event(g, 'caged', c.x, c.y, s.id);
          ping(g, 'caged', c.x, c.y, 'all', 3);
        }
      }
      break;
    }
    case 'selfHeal':
      if (p.state === 'downed') { p.state = 'free'; p.hp = 1; }
      else if (p.state === 'free') p.hp = 2;
      event(g, 'healed', p.x, p.y, p.id);
      break;
    case 'teleport': {
      const c = g.clocks.find(k => k.id === a.target);
      if (c && p.carrying < 0) { warpTo(g, p, c.x, c.y); event(g, 'teleport', c.x, c.y, p.id); }
      break;
    }
  }
}

function channel(g: Game, p: Player, a: Act, inp: Input, dt: number, s: Seen) {
  const def = charById(p.char);
  if (a.kind === 'decode') {
    const r = g.radios[a.target];
    if (!r || r.done || g.powered || dist(r, p) > T.interactR + 8) { p.act = null; p.calib = null; return; }
    const n = g.players.filter(o => o.act?.kind === 'decode' && o.act.target === r.id).length;
    // A pop quiz makes the rest of this radio take half as long again.
    r.prog += (dt / T.decode) * (def.decodeMul ?? 1) / (1 + 0.15 * (n - 1)) * (r.quiz ? 1 / T.quizSlow : 1);
    // Calibration checks.
    if (!p.calib) {
      p.nextCalib -= dt;
      if (p.nextCalib <= 0) {
        p.calib = { id: g.nextId++, start: g.time, dur: T.calibDur, zone: 0.4 + rand(g) * 0.42, zlen: T.calibZone };
      }
    } else {
      const c = p.calib;
      if (inp.calib && inp.calib.id === c.id && s.calibId !== c.id) {
        s.calibId = c.id;
        const ok = inp.calib.v >= c.zone - 0.01 && inp.calib.v <= c.zone + c.zlen + 0.01;
        resolveCalib(g, p, r, ok);
      } else if (g.time > c.start + c.dur + 0.3) {
        resolveCalib(g, p, r, false);
      }
    }
    return;
  }
  if (a.kind === 'heal') {
    const t = byId(g, a.target);
    if (!t || dist(t, p) > 60 || !(t.state === 'downed' || (t.state === 'free' && t.hp === 1)) || (t.act && t.state === 'free' && !CHANNEL.has(t.act.kind))) { p.act = null; return; }
    t.healProg += dt / (t.state === 'downed' ? T.healDowned : T.healInjured) * (def.healOthersMul ?? 1);
    if (t.healProg >= 1) {
      t.healProg = 0;
      if (t.state === 'downed') { t.state = 'free'; t.hp = 1; } else t.hp = 2;
      event(g, 'healed', t.x, t.y, t.id);
      p.act = null;
    }
    return;
  }
  if (a.kind === 'rescue') {
    const t = byId(g, a.target);
    if (!t || t.state !== 'caged') { p.act = null; return; }
    if (a.t >= T.rescue / (def.rescueMul ?? 1)) {
      const c = g.cages[t.cage];
      if (c) c.occ = -1;
      t.cage = -1; t.state = 'free'; t.hp = 1; t.invulnT = T.borrowed; t.boostT = 1.5;
      const res = pushOut(p.x + (c ? (p.x - c.x) * 0.1 : 0), p.y + 4, t.r, solidFor(g, t));
      warpTo(g, t, res.x, res.y);
      p.boostT = 1.5;
      p.act = null;
      event(g, 'rescued', t.x, t.y, t.id);
    }
    return;
  }
  if (a.kind === 'gate') {
    const gt = g.gates[a.target];
    if (!gt || gt.open || !g.powered) { p.act = null; return; }
    // Several survivors at one lever do not stack: only the first one counts each tick.
    const first = g.players.find(o => o.act?.kind === 'gate' && o.act.target === gt.id);
    if (first === p) gt.prog += dt / T.gate;
    if (gt.prog >= 1) {
      gt.prog = 1; gt.open = true;
      event(g, 'gateOpen', gt.lever.x, gt.lever.y);
      ping(g, 'gateOpen', gt.lever.x, gt.lever.y, 'all', 4);
      for (const o of g.players) if (o.act?.kind === 'gate' && o.act.target === gt.id) o.act = null;
    }
  }
}

function resolveCalib(g: Game, p: Player, r: Radio, ok: boolean) {
  p.calib = null;
  p.nextCalib = 3 + rand(g) * 6;
  if (ok) { r.prog += T.calibBonus; event(g, 'calibOk', r.x, r.y, p.id); return; }
  r.prog = Math.max(0, r.prog - T.calibFail);
  event(g, 'calibFail', r.x, r.y, p.id);
  ping(g, 'noise', r.x, r.y, 'hunter', 3);
  setAct(p, 'flinch', 0.8);
}

function useAbility(g: Game, p: Player, slot: number, inp: Input) {
  const def = charById(p.char);
  const ab = def.abilities[slot];
  if (!ab || p.cd[slot] > 0 || p.charges[slot] === 0) return;
  if (p.act && !CHANNEL.has(p.act.kind)) return;
  let used = false;
  switch (ab.id) {
    case 'placeClock':
      g.clocks.push({ id: g.nextId++, x: p.x, y: p.y });
      while (g.clocks.length > 3) g.clocks.shift();
      event(g, 'clock', p.x, p.y, p.id);
      used = true;
      break;
    case 'windBack': {
      if (p.carrying >= 0 || !g.clocks.length) break;
      const c = [...g.clocks].sort((a, b) => Math.hypot(a.x - inp.aimX, a.y - inp.aimY) - Math.hypot(b.x - inp.aimX, b.y - inp.aimY))[0];
      setAct(p, 'teleport', 1.2, c.id);
      ping(g, 'chime', c.x, c.y, 'survivors', 2.5);
      event(g, 'chime', c.x, c.y, p.id);
      used = true;
      break;
    }
    case 'popQuiz': {
      for (const o of g.players) {
        if (o.role !== 'survivor' || !inPlay(o)) continue;
        o.revealT = Math.max(o.revealT, T.quizReveal);
        if (dist(o, p) <= T.quizR && o.act?.kind === 'decode') { const r = g.radios[o.act.target]; if (r && !r.done) r.quiz = true; }
      }
      for (const rb of g.robots) if (dist(rb, p) < T.quizR) { const r = g.radios[rb.radio]; if (r && !r.done) r.quiz = true; }
      event(g, 'quiz', p.x, p.y, p.id);
      used = true;
      break;
    }
    case 'selfHeal':
      if (p.state === 'downed') { setAct(p, 'selfHeal', 6); used = true; }
      else if (p.state === 'free' && p.hp === 1) { setAct(p, 'selfHeal', 3); used = true; }
      break;
    case 'vanish': {
      if (p.state !== 'free' || p.vanishT > 0) break;
      p.vanishT = T.vanish;
      event(g, 'vanish', p.x, p.y, p.id);
      used = true;
      break;
    }
    case 'ballast': {
      // Tie a sandbag to the nearest cage: the next survivor put in it (or the one in it now) rises at half speed.
      if (p.state !== 'free') break;
      const c = g.cages.filter(x => !x.ballast && dist(x, p) < 260).sort((a, b) => dist(a, p) - dist(b, p))[0];
      if (!c) break;
      const t = c.occ >= 0 ? byId(g, c.occ) : undefined;
      if (t && t.state === 'caged') { t.ballastT = T.ballast; event(g, 'ballastOn', c.x, c.y, t.id); }
      else { c.ballast = true; event(g, 'ballast', c.x, c.y, p.id); }
      used = true;
      break;
    }
    case 'robot': {
      if (p.state !== 'free' || g.powered) break;
      const r = g.radios.filter(x => !x.done && dist(x, p) < 90 && !g.robots.some(rb => rb.radio === x.id)).sort((a, b) => dist(a, p) - dist(b, p))[0];
      if (!r) break;
      g.robots = g.robots.filter(rb => rb.owner !== p.id);
      const ang = Math.atan2(p.y - r.y, p.x - r.x);
      g.robots.push({ id: g.nextId++, x: r.x + Math.cos(ang) * 30, y: r.y + Math.sin(ang) * 30, radio: r.id, t: 25, owner: p.id });
      event(g, 'robot', r.x, r.y, p.id);
      used = true;
      break;
    }
  }
  if (used) {
    p.cd[slot] = ab.cd;
    if (p.charges[slot] > 0) p.charges[slot]--;
  }
}

/** Drop a player (who left) out of any interaction so nothing stays stuck. */
export function setConnected(g: Game, id: number, connected: boolean) {
  const p = byId(g, id);
  if (!p) return;
  p.connected = connected;
  if (!connected) p.bot = true;
}
