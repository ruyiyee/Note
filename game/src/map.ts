// Tile map: parsing, collision, line of sight and path finding.
//
// Legend for map rows:
//   ' ' void (outside the map, solid)    '#' wall          'T' tree
//   '.' floor     'b' bush (hides survivors from far away)
//   'W' window (climb through)           'P' pallet (can be pulled down)
//   'R' radio (decode these)             'C' cage (captured survivors go here)
//   'G' exit gate (opens once enough radios are decoded)
//   'E' exit zone (outside an exit gate) 'H' hunter start
//   'S' survivor start                   'X' possible hatch spot
//   'K' big prop (tent, crate stack)     'O' round landmark (carousel, water tower)
//   ',' path and '=' rails: floor, only painted differently
//   'Y' roller coaster station (floor; the elevated track joins the stations in a loop)
//   'D' train carriage door (open floor, solid while the train is locked). A carriage is a wall
//       box with a column of D at both ends; the windows in its long walls lock with it.

export const TILE = 40;

export type Axis = 'x' | 'y'; // direction a player moves when passing through

export interface Spot { tx: number; ty: number; x: number; y: number }
export interface Passage extends Spot { axis: Axis }
/** A walk-in train carriage: tile bounds including its walls, doors at tx0 and tx1. */
export interface TrainCar { tx0: number; ty0: number; tx1: number; ty1: number }
export interface GateDef { tiles: Spot[]; lever: { x: number; y: number }; out: { x: number; y: number } }

export interface MapData {
  id: string;
  name: string;
  theme: Theme;
  w: number;
  h: number;
  tiles: string[]; // one char per tile, row major
  windows: Passage[];
  pallets: Passage[];
  radios: Spot[];
  cages: Spot[];
  gates: GateDef[];
  hunterSpawn: Spot;
  survivorSpawns: Spot[];
  hatchSpots: Spot[];
  /** Roller coaster stations in loop order (empty when the map has none). */
  coaster: Spot[];
  /** Walk-in train carriages (empty when the map has none). */
  train: TrainCar[];
}

export type Theme = 'plain' | 'carnival' | 'train';
export interface MapSource { id: string; name: string; theme?: Theme; rows: string[] }

const center = (tx: number, ty: number): Spot => ({ tx, ty, x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });

export function parseMap(src: MapSource): MapData {
  const h = src.rows.length;
  const w = src.rows[0].length;
  const tiles: string[] = [];
  src.rows.forEach((r, i) => {
    if (r.length !== w) throw new Error(`Map row ${i} is ${r.length} wide, expected ${w}`);
    for (const c of r) tiles.push(c);
  });
  const at = (tx: number, ty: number) => (tx < 0 || ty < 0 || tx >= w || ty >= h ? ' ' : tiles[ty * w + tx]);
  const wallish = (c: string) => c === '#' || c === ' ' || c === 'T' || c === 'G' || c === 'K' || c === 'O';
  const passage = (tx: number, ty: number): Passage => {
    const lr = wallish(at(tx - 1, ty)) && wallish(at(tx + 1, ty));
    const ud = wallish(at(tx, ty - 1)) && wallish(at(tx, ty + 1));
    if (lr === ud) throw new Error(`Window/pallet at ${tx},${ty} must sit in a 1-tile gap of a straight wall`);
    return { ...center(tx, ty), axis: lr ? 'y' : 'x' };
  };
  const m: MapData = {
    id: src.id, name: src.name, theme: src.theme ?? 'plain', w, h, tiles,
    windows: [], pallets: [], radios: [], cages: [], gates: [],
    hunterSpawn: center(1, 1), survivorSpawns: [], hatchSpots: [], coaster: [], train: [],
  };
  const gateTiles: Spot[] = [];
  for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
    const c = at(tx, ty);
    if (c === 'W') m.windows.push(passage(tx, ty));
    else if (c === 'P') m.pallets.push(passage(tx, ty));
    else if (c === 'R') m.radios.push(center(tx, ty));
    else if (c === 'C') m.cages.push(center(tx, ty));
    else if (c === 'G') gateTiles.push(center(tx, ty));
    else if (c === 'H') m.hunterSpawn = center(tx, ty);
    else if (c === 'S') m.survivorSpawns.push(center(tx, ty));
    else if (c === 'X') m.hatchSpots.push(center(tx, ty));
    else if (c === 'Y') m.coaster.push(center(tx, ty));
  }
  // Group touching gate tiles into gates. The lever is on the floor side, the exit on the 'E' side.
  const used = new Set<number>();
  for (const g of gateTiles) {
    const key = g.ty * w + g.tx;
    if (used.has(key)) continue;
    const group: Spot[] = [];
    const stack = [g];
    while (stack.length) {
      const s = stack.pop()!;
      const k = s.ty * w + s.tx;
      if (used.has(k)) continue;
      used.add(k);
      group.push(s);
      for (const o of gateTiles) if (Math.abs(o.tx - s.tx) + Math.abs(o.ty - s.ty) === 1) stack.push(o);
    }
    let inside: Spot | null = null;
    let out: Spot | null = null;
    for (const s of group) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c = at(s.tx + dx, s.ty + dy);
      if (c === 'E' && !out) out = center(s.tx + dx, s.ty + dy);
      if (!inside && c !== 'G' && c !== 'E' && !wallish(c) && !isSolidStatic(c)) inside = center(s.tx + dx, s.ty + dy);
    }
    if (!inside || !out) throw new Error(`Gate at ${g.tx},${g.ty} needs floor on one side and E on the other`);
    m.gates.push({ tiles: group, lever: { x: inside.x, y: inside.y }, out: { x: out.x, y: out.y } });
  }
  if (m.survivorSpawns.length === 0) throw new Error('Map needs at least one S');
  // Coaster stations go round the map centre in order, so the track is a loop that never crosses itself.
  const cx = (w * TILE) / 2, cy = (h * TILE) / 2;
  m.coaster.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  if (m.coaster.length === 1) throw new Error('A roller coaster needs at least two stations');
  m.train = findCars(w, h, at);
  return m;
}

/**
 * Pair up the door columns of each carriage: a column of D tiles, floor to its right on the
 * same rows, then another column of D tiles on exactly those rows.
 */
function findCars(w: number, h: number, at: (tx: number, ty: number) => string): TrainCar[] {
  const cars: TrainCar[] = [];
  const used = new Set<number>();
  for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
    if (at(tx, ty) !== 'D' || used.has(ty * w + tx)) continue;
    let ty1 = ty;
    while (at(tx, ty1 + 1) === 'D') ty1++;
    let ex = tx + 1;
    while (ex < w && at(ex, ty) !== 'D') {
      if (isSolidStatic(at(ex, ty)) && at(ex, ty) !== 'R') throw new Error(`Train door at ${tx},${ty} has no matching door to its right`);
      ex++;
    }
    for (let y = ty; y <= ty1; y++) {
      if (at(ex, y) !== 'D') throw new Error(`Train doors at ${tx},${ty} and ${ex},${ty} must span the same rows`);
      used.add(y * w + tx); used.add(y * w + ex);
    }
    if (at(ex, ty1 + 1) === 'D' || at(tx, ty - 1) === 'D' || at(ex, ty - 1) === 'D') throw new Error(`Train doors at ${tx},${ty} and ${ex},${ty} must span the same rows`);
    cars.push({ tx0: tx, ty0: ty - 1, tx1: ex, ty1: ty1 + 1 });
  }
  return cars;
}

/** Index of the carriage whose inside (not its walls) holds this tile, or -1. */
export function carAt(m: MapData, tx: number, ty: number): number {
  return m.train.findIndex(c => tx > c.tx0 && tx < c.tx1 && ty > c.ty0 && ty < c.ty1);
}
/** True for the wall, door and window tiles of a carriage. */
export function onTrainWall(m: MapData, tx: number, ty: number): boolean {
  return m.train.some(c => tx >= c.tx0 && tx <= c.tx1 && ty >= c.ty0 && ty <= c.ty1 && (tx === c.tx0 || tx === c.tx1 || ty === c.ty0 || ty === c.ty1));
}

/** Tiles that always block movement. Windows and pallets are handled by the game state. */
export function isSolidStatic(c: string): boolean {
  return c === '#' || c === ' ' || c === 'T' || c === 'R' || c === 'C' || c === 'W' || c === 'K' || c === 'O';
}
/** Tiles that block sight. */
export function blocksSight(c: string): boolean {
  return c === '#' || c === ' ' || c === 'T' || c === 'K' || c === 'O';
}

export function tileAt(m: MapData, tx: number, ty: number): string {
  if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return ' ';
  return m.tiles[ty * m.w + tx];
}

export type SolidFn = (tx: number, ty: number) => boolean;

/**
 * Move a circle by (dx, dy), sliding along solid tiles. Steps are small so fast
 * movement can never tunnel through a one-tile wall.
 */
export function moveCircle(x: number, y: number, r: number, dx: number, dy: number, solid: SolidFn): { x: number; y: number } {
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / (r * 0.5)));
  const sx = dx / steps, sy = dy / steps;
  for (let i = 0; i < steps; i++) {
    x += sx;
    ({ x, y } = pushOut(x, y, r, solid));
    y += sy;
    ({ x, y } = pushOut(x, y, r, solid));
  }
  return { x, y };
}

export function pushOut(x: number, y: number, r: number, solid: SolidFn): { x: number; y: number } {
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    const tx0 = Math.floor((x - r) / TILE), tx1 = Math.floor((x + r) / TILE);
    const ty0 = Math.floor((y - r) / TILE), ty1 = Math.floor((y + r) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      if (!solid(tx, ty)) continue;
      const left = tx * TILE, top = ty * TILE;
      const cx = Math.max(left, Math.min(x, left + TILE));
      const cy = Math.max(top, Math.min(y, top + TILE));
      let ddx = x - cx, ddy = y - cy;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 >= r * r) continue;
      if (d2 < 1e-6) {
        // Centre is inside the tile: push out along the shortest side.
        const opts = [
          { d: x - left, nx: -1, ny: 0 }, { d: left + TILE - x, nx: 1, ny: 0 },
          { d: y - top, nx: 0, ny: -1 }, { d: top + TILE - y, nx: 0, ny: 1 },
        ].sort((a, b) => a.d - b.d)[0];
        x += opts.nx * (opts.d + r);
        y += opts.ny * (opts.d + r);
      } else {
        const d = Math.sqrt(d2);
        ddx /= d; ddy /= d;
        x += ddx * (r - d);
        y += ddy * (r - d);
      }
      moved = true;
    }
    if (!moved) break;
  }
  return { x, y };
}

export function circleFits(x: number, y: number, r: number, solid: SolidFn): boolean {
  const tx0 = Math.floor((x - r) / TILE), tx1 = Math.floor((x + r) / TILE);
  const ty0 = Math.floor((y - r) / TILE), ty1 = Math.floor((y + r) / TILE);
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    if (!solid(tx, ty)) continue;
    const left = tx * TILE, top = ty * TILE;
    const cx = Math.max(left, Math.min(x, left + TILE));
    const cy = Math.max(top, Math.min(y, top + TILE));
    if ((x - cx) ** 2 + (y - cy) ** 2 < r * r - 0.01) return false;
  }
  return true;
}

/** True when nothing that blocks sight lies between the two points. */
export function lineOfSight(m: MapData, x0: number, y0: number, x1: number, y1: number, extraBlock?: SolidFn): boolean {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.ceil(dist / (TILE / 4));
  let lastTx = -1, lastTy = -1;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const tx = Math.floor((x0 + (x1 - x0) * t) / TILE), ty = Math.floor((y0 + (y1 - y0) * t) / TILE);
    if (tx === lastTx && ty === lastTy) continue;
    lastTx = tx; lastTy = ty;
    if (blocksSight(tileAt(m, tx, ty))) return false;
    if (extraBlock && extraBlock(tx, ty)) return false;
  }
  return true;
}

/**
 * Grid A* with 8-way moves (no corner cutting). cost(tx,ty) returns Infinity
 * for blocked tiles, otherwise the extra cost of entering the tile (0 for plain floor).
 */
export function findPath(m: MapData, sx: number, sy: number, gx: number, gy: number, cost: (tx: number, ty: number) => number): Spot[] | null {
  const W = m.w, N = m.w * m.h;
  const s = Math.floor(sy / TILE) * W + Math.floor(sx / TILE);
  const g = Math.floor(gy / TILE) * W + Math.floor(gx / TILE);
  if (s === g) return [];
  const gTx = g % W, gTy = (g / W) | 0;
  const gs = new Float64Array(N).fill(Infinity);
  const from = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const heap: [number, number][] = [];
  const push = (f: number, n: number) => {
    heap.push([f, n]);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let b = i;
        if (l < heap.length && heap[l][0] < heap[b][0]) b = l;
        if (r < heap.length && heap[r][0] < heap[b][0]) b = r;
        if (b === i) break;
        [heap[b], heap[i]] = [heap[i], heap[b]]; i = b;
      }
    }
    return top;
  };
  const hfn = (n: number) => { const dx = Math.abs(n % W - gTx), dy = Math.abs(((n / W) | 0) - gTy); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
  gs[s] = 0;
  push(hfn(s), s);
  let expanded = 0;
  while (heap.length) {
    const [, n] = pop();
    if (closed[n]) continue;
    closed[n] = 1;
    if (n === g) break;
    if (++expanded > 6000) return null;
    const x = n % W, y = (n / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= m.h) continue;
      const c = cost(nx, ny);
      if (c === Infinity) continue;
      if (dx && dy && (cost(x + dx, y) === Infinity || cost(x, y + dy) === Infinity)) continue;
      // Diagonal moves through windows/pallets are not allowed: they must be crossed straight.
      if (dx && dy && c > 0) continue;
      const nn = ny * W + nx;
      const ng = gs[n] + (dx && dy ? 1.414 : 1) + c;
      if (ng < gs[nn]) { gs[nn] = ng; from[nn] = n; push(ng + hfn(nn), nn); }
    }
  }
  if (from[g] === -1) return null;
  const out: Spot[] = [];
  for (let n = g; n !== s; n = from[n]) out.push(center(n % W, (n / W) | 0));
  return out.reverse();
}
