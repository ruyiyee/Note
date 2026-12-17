// Lobby + game session for the host, a joined client, or offline practice.
import { parseMap, MapData, moveCircle } from './map';
import { MAPS } from './maps';
import { charsFor, Role, charById } from './characters';
import {
  Game, Input, Seat, createGame, step, emptyInput, setConnected, byId, canMove, speedOf, walkMul, solidFor, Player,
} from './sim';
import { botInputs } from './bots';
import { hostRoom, joinRoom, Link, HostNet, PROTOCOL } from './net';

export interface LobbySeat extends Seat { human: boolean }
export interface Lobby { code: string; seats: LobbySeat[]; mapId: string; inGame: boolean }

export const MAX_PLAYERS = 5; // 1 hunter + 4 survivors
const TICK = 1 / 60;
const SNAP_EVERY = 3; // 20 snapshots per second
const INTERP_DELAY = 0.1;

type Mode = 'host' | 'client' | 'practice';

export interface PosSample { x: number; y: number; f: number }

const round = (v: any): any => {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v === Infinity ? 1e9 : 0;
  if (Array.isArray(v)) return v.map(round);
  if (v && typeof v === 'object') { const o: any = {}; for (const k in v) o[k] = round(v[k]); return o; }
  return v;
};

/** The part of the game state that is sent to clients. */
export function encodeSnap(g: Game) {
  return round({
    time: g.time, tick: g.tick, phase: g.phase, required: g.required, decoded: g.decoded, powered: g.powered,
    hatch: g.hatch, result: g.result, players: g.players, pings: g.pings, clocks: g.clocks, robots: g.robots, events: g.events,
    radios: g.radios.map(r => [r.prog, r.done ? 1 : 0, r.quiz ? 1 : 0]),
    pallets: g.pallets.map(p => p.state),
    gates: g.gates.map(gt => [gt.prog, gt.open ? 1 : 0]),
    cages: g.cages.map(c => [c.occ, c.ballast ? 1 : 0]),
    coaster: g.coaster,
    train: g.train,
  });
}
export type Snap = ReturnType<typeof encodeSnap>;

export function applySnap(g: Game, s: Snap) {
  g.time = s.time; g.tick = s.tick; g.phase = s.phase; g.required = s.required; g.decoded = s.decoded; g.powered = s.powered;
  g.hatch = s.hatch; g.result = s.result; g.pings = s.pings; g.clocks = s.clocks; g.robots = s.robots; g.events = s.events;
  s.radios.forEach(([prog, done, quiz]: number[], i: number) => { const r = g.radios[i]; if (r) { r.prog = prog; r.done = !!done; r.quiz = !!quiz; } });
  s.pallets.forEach((st: any, i: number) => { if (g.pallets[i]) g.pallets[i].state = st; });
  s.gates.forEach(([prog, open]: number[], i: number) => { const gt = g.gates[i]; if (gt) { gt.prog = prog; gt.open = !!open; } });
  if (s.coaster && g.coaster) Object.assign(g.coaster, s.coaster);
  if (s.train && g.train) Object.assign(g.train, s.train);
  s.cages.forEach(([occ, ballast]: number[], i: number) => { const c = g.cages[i]; if (c) { c.occ = occ; c.ballast = !!ballast; } });
  for (const sp of s.players as Player[]) {
    const p = byId(g, sp.id);
    if (!p) continue;
    if (sp.act && sp.act.dur >= 1e9) sp.act.dur = Infinity;
    Object.assign(p, sp);
  }
}

/** A ticker that keeps running when the tab is in the background (timers in workers are not throttled as hard). */
function makeTicker(fn: () => void): () => void {
  try {
    const src = 'let id=setInterval(()=>postMessage(0),1000/60);onmessage=()=>{clearInterval(id);close()}';
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = fn;
    return () => w.postMessage(0);
  } catch {
    const id = setInterval(fn, 1000 / 60);
    return () => clearInterval(id);
  }
}

export class Session {
  mode: Mode;
  myId = 0;
  lobby: Lobby;
  game: Game | null = null;
  map: MapData | null = null;
  status = '';
  ended = false;

  onLobby: () => void = () => {};
  onStart: () => void = () => {};
  onEnd: (why: string) => void = () => {};

  /** The local player's input; the UI mutates it. */
  input: Input = emptyInput();

  // host
  private hostNet: HostNet | null = null;
  private links = new Map<number, Link>();
  private remoteInputs = new Map<number, Input>();
  private nextSeatId = 1;
  private stopTicker: (() => void) | null = null;
  private acc = 0;
  private lastTick = 0;
  private hostTicks = 0;

  // client
  private link: Link | null = null;
  private destroyClient: (() => void) | null = null;
  private buffer: { time: number; pos: Map<number, PosSample> }[] = [];
  private offset: number | null = null;
  private sentAt = 0;
  private seq = 0;
  /** Client-side position of the local player (predicted). */
  local: { x: number; y: number; warp: number } | null = null;
  private lastSent = '';

  private constructor(mode: Mode) {
    this.mode = mode;
    this.lobby = { code: '', seats: [], mapId: MAPS[0].id, inGame: false };
  }

  // ---------- creation ----------
  static practice(name: string): Session {
    const s = new Session('practice');
    s.myId = s.nextSeatId++;
    s.lobby.seats.push({ id: s.myId, name, role: 'survivor', char: charsFor('survivor')[0].id, bot: false, human: true });
    s.addBot('hunter');
    return s;
  }

  static async host(name: string): Promise<Session> {
    const s = new Session('host');
    s.hostNet = await hostRoom();
    s.lobby.code = s.hostNet.code;
    s.myId = s.nextSeatId++;
    s.lobby.seats.push({ id: s.myId, name, role: 'hunter', char: charsFor('hunter')[0].id, bot: false, human: true });
    s.hostNet.onJoin = link => s.acceptLink(link);
    return s;
  }

  static async join(name: string, code: string): Promise<Session> {
    const s = new Session('client');
    const { link, destroy } = await joinRoom(code);
    s.link = link;
    s.destroyClient = destroy;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('The host did not answer.')), 10000);
      link.onMessage = msg => {
        if (msg.t === 'welcome') { clearTimeout(t); s.myId = msg.you; s.lobby = msg.lobby; resolve(); }
        else if (msg.t === 'reject') { clearTimeout(t); reject(new Error(msg.reason)); }
      };
      link.onClose = () => { clearTimeout(t); reject(new Error('The host closed the connection.')); };
      link.send({ t: 'hello', name, v: PROTOCOL });
    }).catch(e => { destroy(); throw e; });
    link.onMessage = msg => s.onClientMessage(msg);
    link.onClose = () => { if (!s.ended) s.finish('The host left the game.'); };
    return s;
  }

  get isHost() { return this.mode !== 'client'; }
  get me(): Player | undefined { return this.game ? byId(this.game, this.myId) : undefined; }

  // ---------- lobby (host side) ----------
  private acceptLink(link: Link) {
    let id = 0;
    link.onMessage = msg => {
      if (msg.t === 'hello') {
        if (msg.v !== PROTOCOL) { link.send({ t: 'reject', reason: 'The host has a different version of the game. Both of you should reload the page.' }); setTimeout(() => link.close(), 500); return; }
        if (this.lobby.inGame) { link.send({ t: 'reject', reason: 'That game has already started.' }); setTimeout(() => link.close(), 500); return; }
        // Free a seat by removing a bot if the room is full of bots.
        if (this.lobby.seats.length >= MAX_PLAYERS) {
          const bot = [...this.lobby.seats].reverse().find(x => x.bot && x.role === 'survivor');
          if (bot) this.lobby.seats = this.lobby.seats.filter(x => x !== bot);
        }
        if (this.lobby.seats.length >= MAX_PLAYERS) { link.send({ t: 'reject', reason: `That room is full (${MAX_PLAYERS} players).` }); setTimeout(() => link.close(), 500); return; }
        id = this.nextSeatId++;
        const hasHunter = this.lobby.seats.some(x => x.role === 'hunter');
        const role: Role = hasHunter ? 'survivor' : 'hunter';
        const name = String(msg.name || 'Player').slice(0, 16);
        this.lobby.seats.push({ id, name, role, char: this.freeChar(role), bot: false, human: true });
        this.links.set(id, link);
        link.send({ t: 'welcome', you: id, lobby: this.lobby });
        this.broadcastLobby();
      } else if (msg.t === 'pick' && id) {
        this.pick(id, msg.role, msg.char);
      } else if (msg.t === 'in' && id) {
        this.remoteInputs.set(id, msg.inp);
      }
    };
    link.onClose = () => {
      if (!id) return;
      this.links.delete(id);
      this.remoteInputs.delete(id);
      if (this.lobby.inGame && this.game) {
        setConnected(this.game, id, false);
        const seat = this.lobby.seats.find(x => x.id === id);
        if (seat) seat.bot = true;
      } else {
        this.lobby.seats = this.lobby.seats.filter(x => x.id !== id);
        this.broadcastLobby();
      }
    };
  }

  private freeChar(role: Role): string {
    const used = new Set(this.lobby.seats.filter(s => s.role === role).map(s => s.char));
    const list = charsFor(role);
    return (list.find(c => !used.has(c.id)) ?? list[0]).id;
  }

  private broadcastLobby() {
    for (const l of this.links.values()) l.send({ t: 'lobby', lobby: this.lobby });
    this.onLobby();
  }

  /** Change a seat's role or character. Returns an error message or ''. */
  pick(id: number, role: Role, char: string): string {
    if (!this.isHost) {
      const other = this.lobby.seats.find(s => s.role === 'hunter' && s.id !== id);
      if (role === 'hunter' && other && !other.bot) return 'There is already a hunter.';
      this.link?.send({ t: 'pick', role, char });
      return '';
    }
    const seat = this.lobby.seats.find(s => s.id === id);
    if (!seat || this.lobby.inGame) return '';
    if (role !== 'hunter' && role !== 'survivor') return '';
    if (role === 'hunter' && seat.role !== 'hunter') {
      const other = this.lobby.seats.find(s => s.role === 'hunter');
      if (other && !other.bot) { this.broadcastLobby(); return 'There is already a hunter.'; }
      if (other) this.lobby.seats = this.lobby.seats.filter(s => s !== other); // replace the bot hunter
    }
    const def = charById(char);
    seat.role = role;
    seat.char = def.role === role ? def.id : this.freeChar(role);
    this.broadcastLobby();
    return '';
  }

  addBot(role: Role): string {
    if (!this.isHost || this.lobby.inGame) return '';
    if (this.lobby.seats.length >= MAX_PLAYERS) return 'The room is full.';
    if (role === 'hunter' && this.lobby.seats.some(s => s.role === 'hunter')) return 'There is already a hunter.';
    const id = this.nextSeatId++;
    const char = this.freeChar(role);
    this.lobby.seats.push({ id, name: `${charById(char).name} (bot)`, role, char, bot: true, human: false });
    this.broadcastLobby();
    return '';
  }

  removeBot(id: number) {
    if (!this.isHost) return;
    this.lobby.seats = this.lobby.seats.filter(s => !(s.id === id && s.bot));
    this.broadcastLobby();
  }

  setBotChar(id: number, char: string) {
    const seat = this.lobby.seats.find(s => s.id === id && s.bot);
    if (!seat) return;
    const def = charById(char);
    if (def.role !== seat.role) return;
    seat.char = def.id;
    seat.name = `${def.name} (bot)`;
    this.broadcastLobby();
  }

  setMap(mapId: string) {
    if (!this.isHost || this.lobby.inGame || !MAPS.some(m => m.id === mapId)) return;
    this.lobby.mapId = mapId;
    this.broadcastLobby();
  }

  canStart(): string {
    const h = this.lobby.seats.filter(s => s.role === 'hunter').length;
    const sv = this.lobby.seats.filter(s => s.role === 'survivor').length;
    if (h !== 1) return 'Needs exactly one hunter (add a bot hunter if nobody wants to be it).';
    if (sv < 1) return 'Needs at least one survivor.';
    if (sv > MAX_PLAYERS - 1) return 'At most four survivors.';
    return '';
  }

  start(): string {
    const err = this.canStart();
    if (err || !this.isHost) return err;
    const seed = (Math.random() * 1e9) | 0;
    this.lobby.inGame = true;
    const seats = this.lobby.seats.map(({ id, name, role, char, bot }) => ({ id, name, role, char, bot }));
    for (const l of this.links.values()) l.send({ t: 'start', seats, seed, mapId: this.lobby.mapId, lobby: this.lobby });
    this.beginGame(seats, seed, this.lobby.mapId);
    this.acc = 0;
    this.lastTick = performance.now();
    this.hostTicks = 0;
    this.stopTicker = makeTicker(() => this.hostTick());
    return '';
  }

  private beginGame(seats: Seat[], seed: number, mapId: string) {
    this.map = parseMap(MAPS.find(m => m.id === mapId) ?? MAPS[0]);
    this.game = createGame(this.map, seats, seed);
    this.input = emptyInput();
    this.buffer = [];
    this.offset = null;
    this.local = null;
    this.onStart();
  }

  backToLobby() {
    if (!this.isHost) return;
    this.stopTicker?.(); this.stopTicker = null;
    this.game = null;
    this.lobby.inGame = false;
    // Players who left during the game were turned into bots; drop them now.
    this.lobby.seats = this.lobby.seats.filter(s => !s.bot || !s.human);
    for (const s of this.lobby.seats) s.human = !s.bot;
    for (const l of this.links.values()) l.send({ t: 'toLobby', lobby: this.lobby });
    this.onLobby();
  }

  // ---------- host loop ----------
  private hostTick() {
    const g = this.game;
    if (!g) return;
    const now = performance.now();
    this.acc += Math.min(1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const inputs = new Map<number, Input>();
    while (this.acc >= TICK) {
      this.acc -= TICK;
      inputs.clear();
      for (const [id, inp] of this.remoteInputs) { const p = byId(g, id); if (p && !p.bot) inputs.set(id, inp); }
      inputs.set(this.myId, this.input);
      botInputs(g, TICK, inputs);
      step(g, inputs, TICK);
      this.hostTicks++;
      if (this.hostTicks % SNAP_EVERY === 0 && this.links.size) {
        const snap = encodeSnap(g);
        for (const l of this.links.values()) l.send({ t: 's', s: snap });
      }
    }
  }

  // ---------- client ----------
  private onClientMessage(msg: any) {
    switch (msg.t) {
      case 'lobby': this.lobby = msg.lobby; this.onLobby(); break;
      case 'start': this.lobby = msg.lobby; this.beginGame(msg.seats, msg.seed, msg.mapId); break;
      case 'toLobby': this.game = null; this.lobby = msg.lobby; this.onLobby(); break;
      case 's': this.onSnap(msg.s); break;
    }
  }

  private onSnap(s: Snap) {
    const g = this.game;
    if (!g) return;
    const nowS = performance.now() / 1000;
    const o = s.time - nowS;
    // Track the smallest observed delay; let it drift slowly so clock skew cannot accumulate.
    this.offset = this.offset === null || o > this.offset ? o : this.offset + (o - this.offset) * 0.02;
    applySnap(g, s);
    const pos = new Map<number, PosSample>();
    for (const p of g.players) pos.set(p.id, { x: p.x, y: p.y, f: p.f });
    this.buffer.push({ time: s.time, pos });
    while (this.buffer.length > 30) this.buffer.shift();
  }

  /** Current server time as best known here. */
  serverNow(): number {
    if (this.isHost) return this.game?.time ?? 0;
    return this.offset === null ? (this.game?.time ?? 0) : performance.now() / 1000 + this.offset;
  }

  /** Where to draw a player. Clients interpolate others and predict themselves. */
  posOf(p: Player): PosSample {
    if (this.isHost) return { x: p.x, y: p.y, f: p.f };
    if (p.id === this.myId && this.local && this.me && this.game && canMove(this.me, this.game)) {
      return { x: this.local.x, y: this.local.y, f: this.localF };
    }
    const t = this.serverNow() - INTERP_DELAY;
    const b = this.buffer;
    if (!b.length) return { x: p.x, y: p.y, f: p.f };
    let i = b.length - 1;
    while (i > 0 && b[i - 1].time > t) i--;
    const a = b[Math.max(0, i - 1)], c = b[i];
    const pa = a.pos.get(p.id), pc = c.pos.get(p.id);
    if (!pa || !pc) return { x: p.x, y: p.y, f: p.f };
    if (c.time <= a.time || t >= c.time) return pc;
    const k = Math.max(0, Math.min(1, (t - a.time) / (c.time - a.time)));
    // Teleports (vault ends, rescues...) should not slide across the map.
    if (Math.hypot(pc.x - pa.x, pc.y - pa.y) > 120) return k < 0.5 ? pa : pc;
    let df = pc.f - pa.f;
    while (df > Math.PI) df -= Math.PI * 2;
    while (df < -Math.PI) df += Math.PI * 2;
    return { x: pa.x + (pc.x - pa.x) * k, y: pa.y + (pc.y - pa.y) * k, f: pa.f + df * k };
  }

  private localF = 0;

  /** Called every animation frame on clients: move the local player and send input. */
  clientFrame(dt: number) {
    const g = this.game, me = this.me;
    if (this.isHost || !g || !me || !this.link) return;
    const inp = this.input;
    if (!this.local || this.local.warp !== me.warp || !canMove(me, g)) {
      this.local = { x: me.x, y: me.y, warp: me.warp };
      this.localF = me.f;
    }
    let moving = false;
    if (canMove(me, g) && g.phase === 'play') {
      let mx = inp.mx, my = inp.my;
      const len = Math.hypot(mx, my);
      if (len > 1) { mx /= len; my /= len; }
      if (len > 0.01) {
        const v = speedOf(g, me) * (inp.walk ? walkMul(me) : 1);
        const res = moveCircle(this.local.x, this.local.y, me.r, mx * v * dt, my * v * dt, solidFor(g, me));
        moving = Math.hypot(res.x - this.local.x, res.y - this.local.y) > 0.01;
        this.local.x = res.x; this.local.y = res.y;
        this.localF = Math.atan2(my, mx);
      }
      // If the host disagrees by a lot (blocked by a pallet we had not seen yet), take its position.
      if (Math.hypot(me.x - this.local.x, me.y - this.local.y) > 160) { this.local.x = me.x; this.local.y = me.y; }
    }
    const now = performance.now();
    const msg = {
      ...inp, px: this.local.x, py: this.local.y, warp: this.local.warp, f: this.localF, moving,
    };
    const key = JSON.stringify({ ...msg, px: Math.round(msg.px), py: Math.round(msg.py), f: Math.round(msg.f * 10) });
    if (now - this.sentAt > 33 || (key !== this.lastSent && now - this.sentAt > 8)) {
      this.sentAt = now;
      this.lastSent = key;
      this.link.send({ t: 'in', inp: round({ ...msg, seq: ++this.seq }) });
    }
  }

  // ---------- teardown ----------
  private finish(why: string) {
    if (this.ended) return;
    this.ended = true;
    this.stopTicker?.();
    this.onEnd(why);
  }

  leave() {
    this.ended = true;
    this.stopTicker?.(); this.stopTicker = null;
    for (const l of this.links.values()) l.close();
    this.links.clear();
    this.hostNet?.destroy();
    this.link?.close();
    this.destroyClient?.();
  }
}

