import { describe, it, expect } from 'vitest';
import { parseMap, findPath, TILE, tileAt, isSolidStatic } from '../src/map';
import { MAPS } from '../src/maps';
import { carnival } from '../src/maps/carnival';
import { createGame, step, Input, emptyInput, Seat, byId, contextAction, Game } from '../src/sim';
import { botInputs } from '../src/bots';

const map = parseMap(carnival);
/** An open spot of floor in the carnival map. */
const OPEN = { x: 10.5 * TILE, y: 20.5 * TILE };
/** Centre of a walkable tile next to a solid object, and its distance. */
const beside = (o: { tx: number; ty: number; x: number; y: number }) => {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (!isSolidStatic(tileAt(map, o.tx + dx, o.ty + dy))) return { x: o.x + dx * TILE, y: o.y + dy * TILE };
  }
  throw new Error('no free side');
};
const seats = (n: number, bots = true): Seat[] => [
  { id: 1, name: 'H', role: 'hunter', char: 'clockmaker', bot: bots },
  ...Array.from({ length: n }, (_, i) => ({ id: 2 + i, name: 'S' + i, role: 'survivor' as const, char: i % 2 ? 'toymaker' : 'doctor', bot: bots })),
];
const DT = 1 / 60;
function run(g: Game, secs: number, inputs = new Map<number, Input>()) {
  for (let i = 0; i < secs * 60 && g.phase === 'play'; i++) { botInputs(g, DT, inputs); step(g, inputs, DT); }
}

describe('maps', () => {
  for (const src of MAPS) {
    describe(src.name, () => {
      const m = parseMap(src);
      it('has the pieces a game needs', () => {
        expect(m.radios.length).toBe(11);
        expect(m.gates.length).toBe(2);
        expect(m.cages.length).toBeGreaterThanOrEqual(3);
        expect(m.survivorSpawns.length).toBeGreaterThanOrEqual(4);
        expect(m.hatchSpots.length).toBeGreaterThan(0);
        expect(m.windows.length).toBeGreaterThan(5);
        expect(m.pallets.length).toBeGreaterThan(5);
      });
      it('every radio, cage, gate and spawn is reachable from the hunter start', () => {
        const cost = (tx: number, ty: number) => { const c = tileAt(m, tx, ty); return '#TRCGKO '.includes(c) ? Infinity : 0; };
        const targets = [...m.survivorSpawns, ...m.hatchSpots, ...m.gates.map(g => g.lever)];
        for (const t of targets) expect(findPath(m, m.hunterSpawn.x, m.hunterSpawn.y, t.x, t.y, cost), JSON.stringify(t)).not.toBeNull();
        for (const r of [...m.radios, ...m.cages]) {
          const ok = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => cost(r.tx + dx, r.ty + dy) === 0 &&
            findPath(m, m.hunterSpawn.x, m.hunterSpawn.y, (r.tx + dx + .5) * TILE, (r.ty + dy + .5) * TILE, cost));
          expect(ok, JSON.stringify(r)).toBe(true);
        }
      });
      it('windows and pallets have room on both sides', () => {
        for (const p of [...m.windows, ...m.pallets]) {
          const [dx, dy] = p.axis === 'x' ? [1, 0] : [0, 1];
          for (const sgn of [1, -1]) expect(isSolidStatic(tileAt(m, p.tx + dx * sgn, p.ty + dy * sgn)), `${p.tx},${p.ty}`).toBe(false);
        }
      });
    });
  }
  it('rejects a window that is not in a wall gap', () => {
    expect(() => parseMap({ id: 'x', name: 'x', rows: ['####', '#SW#', '#..#', '####'] })).toThrow();
  });
});

describe('rules', () => {
  it('needs 2 radios for one survivor, survivors+2 otherwise', () => {
    expect(createGame(map, seats(1)).required).toBe(2);
    expect(createGame(map, seats(2)).required).toBe(4);
    expect(createGame(map, seats(3)).required).toBe(5);
    expect(createGame(map, seats(4)).required).toBe(6);
  });

  it('four survivors start in four different places', () => {
    for (const src of MAPS) {
      const g = createGame(parseMap(src), seats(4), 3);
      const spots = new Set(g.players.filter(p => p.role === 'survivor').map(p => `${p.x},${p.y}`));
      expect(spots.size).toBe(4);
    }
  });

  it('two hits knock a survivor down, then pickup and cage', () => {
    const g = createGame(map, seats(1, false), 1);
    g.time = 11; // past the hunter's wake-up delay
    const h = byId(g, 1)!, s = byId(g, 2)!;
    s.x = OPEN.x; s.y = OPEN.y; h.x = OPEN.x - 40; h.y = OPEN.y; h.f = 0;
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    const hi = inp.get(1)!;
    step(g, inp, DT); // establish counters
    hi.nAttack++; run(g, 0.5, inp);
    expect(s.hp).toBe(1);
    expect(h.act?.kind).toBe('wipe');
    run(g, 2.5, inp);
    s.x = OPEN.x; s.y = OPEN.y; s.boostT = 0;
    hi.nAttack++; run(g, 0.5, inp);
    expect(s.state).toBe('downed');
    run(g, 2.5, inp);
    expect(contextAction(g, h)?.kind).toBe('pickup');
    hi.nInteract++; run(g, 1.2, inp);
    expect(s.state).toBe('carried');
    const cage = g.cages[0];
    ({ x: h.x, y: h.y } = beside(cage));
    expect(contextAction(g, h)?.kind).toBe('cage');
    hi.nInteract++; run(g, 1.2, inp);
    expect(s.state).toBe('caged');
    expect(cage.occ).toBe(s.id);
    run(g, 89, inp);
    expect(s.state).toBe('caged');
    run(g, 2, inp);
    expect(s.state).toBe('eliminated');
    expect(g.phase).toBe('over');
    expect(g.result?.winner).toBe('hunter');
  });

  it('pallet drop stuns a hunter standing in it and blocks the gap', () => {
    const g = createGame(map, seats(1, false), 1);
    g.time = 11; // past the hunter's wake-up delay
    const h = byId(g, 1)!, s = byId(g, 2)!;
    const pal = g.pallets[0];
    const off = pal.axis === 'y' ? [0, 1] : [1, 0];
    s.x = pal.x - off[0] * 34; s.y = pal.y - off[1] * 34;
    h.x = pal.x + off[0] * 8; h.y = pal.y + off[1] * 8;
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    step(g, inp, DT);
    expect(contextAction(g, s)?.kind).toBe('palletDrop');
    inp.get(2)!.nInteract++;
    step(g, inp, DT);
    expect(pal.state).toBe('down');
    expect(h.act?.kind).toBe('stun');
    // Hunter was pushed to the far side, out of the pallet tile.
    expect(Math.abs((pal.axis === 'y' ? h.y - pal.y : h.x - pal.x))).toBeGreaterThan(TILE / 2);
    // The hunter breaks it after the stun.
    run(g, 3, inp);
    expect(contextAction(g, h)?.kind).toBe('break');
    inp.get(1)!.nInteract++; run(g, 2.2, inp);
    expect(pal.state).toBe('broken');
  });

  it('window vault moves the survivor to the other side', () => {
    const g = createGame(map, seats(1, false), 1);
    g.time = 11; // past the hunter's wake-up delay
    const s = byId(g, 2)!;
    const w = g.windows[0];
    const before = w.axis === 'y' ? w.y - 30 : w.x - 30;
    if (w.axis === 'y') { s.x = w.x; s.y = before; } else { s.x = before; s.y = w.y; }
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    step(g, inp, DT);
    expect(contextAction(g, s)?.kind).toBe('vault');
    inp.get(2)!.nInteract++; run(g, 0.7, inp);
    const after = w.axis === 'y' ? s.y : s.x;
    expect(after).toBeGreaterThan((w.axis === 'y' ? w.y : w.x) + TILE / 2);
  });

  it('decoding with perfect calibrations finishes a radio and powers gates', () => {
    const g = createGame(map, seats(1, false), 3);
    g.time = 11; // past the hunter's wake-up delay
    const s = byId(g, 2)!;
    const r = g.radios[0];
    ({ x: s.x, y: s.y } = beside(r));
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    const si = inp.get(2)!;
    si.interact = true;
    let fails = 0;
    for (let i = 0; i < 60 * 85; i++) {
      if (s.calib) { const c = s.calib; si.calib = { id: c.id, v: c.zone + c.zlen / 2 }; } else si.calib = null;
      const ev = g.events.length;
      step(g, inp, DT);
      fails += g.events.slice(ev).filter(e => e.kind === 'calibFail').length;
      if (r.done) break;
    }
    expect(fails).toBe(0);
    expect(r.done).toBe(true);
    expect(g.decoded).toBe(1);
    g.radios[1].prog = 1; g.radios[2].prog = 1;
    step(g, inp, DT);
    expect(g.powered).toBe(true);
  });

  it('a missed calibration sets the radio back and pings the hunter', () => {
    const g = createGame(map, seats(1, false), 3);
    g.time = 11; // past the hunter's wake-up delay
    const s = byId(g, 2)!;
    const r = g.radios[0];
    ({ x: s.x, y: s.y } = beside(r));
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    inp.get(2)!.interact = true;
    for (let i = 0; i < 60 * 12 && !g.events.some(e => e.kind === 'calibFail'); i++) step(g, inp, DT);
    expect(g.events.some(e => e.kind === 'calibFail')).toBe(true);
    expect(g.pings.some(p => p.kind === 'noise' && p.to === 'hunter')).toBe(true);
  });

  it('a remote client cannot move through walls or faster than allowed', () => {
    const g = createGame(map, seats(1, false), 1);
    g.time = 11; // past the hunter's wake-up delay
    const s = byId(g, 2)!;
    s.x = 3.5 * TILE; s.y = 1.5 * TILE;
    const inp = new Map<number, Input>([[1, emptyInput()], [2, { ...emptyInput(), px: 3.5 * TILE, py: -100, warp: 0, moving: true }]]);
    step(g, inp, DT);
    expect(s.y).toBeGreaterThan(TILE);
    inp.set(2, { ...emptyInput(), px: 30 * TILE, py: 1.5 * TILE, warp: 0, moving: true });
    step(g, inp, DT);
    expect(s.x).toBeLessThan(3.5 * TILE + 20);
  });

  it('rescue frees a caged survivor with a one-hit shield', () => {
    const g = createGame(map, seats(2, false), 1);
    g.time = 11; // past the hunter's wake-up delay
    const a = byId(g, 2)!, b = byId(g, 3)!;
    const c = g.cages[0];
    a.state = 'caged'; a.cage = c.id; c.occ = a.id; a.x = c.x; a.y = c.y; a.cageCount = 1;
    ({ x: b.x, y: b.y } = beside(c));
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()], [3, emptyInput()]]);
    inp.get(3)!.interact = true;
    run(g, 5.5, inp);
    expect(a.state).toBe('caged'); // a normal rescue takes 6 seconds
    run(g, 0.7, inp);
    expect(a.state).toBe('free');
    expect(a.invulnT).toBeGreaterThan(0);
    expect(c.occ).toBe(-1);
  });

  it('Balloon Seller rescues in half the time and slows a cage with Ballast', () => {
    const g = createGame(map, [...seats(1, false), { id: 3, name: 'B', role: 'survivor', char: 'balloon', bot: false }], 1);
    g.time = 11;
    const a = byId(g, 2)!, b = byId(g, 3)!;
    const c = g.cages[0];
    a.state = 'caged'; a.cage = c.id; c.occ = a.id; a.x = c.x; a.y = c.y; a.cageCount = 1;
    ({ x: b.x, y: b.y } = beside(c));
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()], [3, emptyInput()]]);
    step(g, inp, DT);
    inp.get(3)!.nQ++; step(g, inp, DT);
    expect(a.ballastT).toBeGreaterThan(14);
    const p0 = a.cageProg;
    run(g, 6, inp);
    expect(a.cageProg - p0).toBeCloseTo(6 / 90 / 2, 3);
    inp.get(3)!.interact = true;
    run(g, 2.8, inp);
    expect(a.state).toBe('caged');
    run(g, 0.4, inp);
    expect(a.state).toBe('free'); // 3 seconds instead of 6
  });

  it('cage times: 90s the first time, 40s the second, at once the third', () => {
    const g = createGame(map, seats(1, false), 1);
    g.time = 11;
    const h = byId(g, 1)!, s = byId(g, 2)!;
    const c = g.cages[0];
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    const cageOnce = () => {
      s.state = 'carried'; s.carriedBy = 1; h.carrying = 2; h.act = null;
      ({ x: h.x, y: h.y } = beside(c));
      inp.get(1)!.nInteract++; run(g, 1, inp);
    };
    step(g, inp, DT);
    cageOnce();
    expect(s.state).toBe('caged');
    run(g, 30, inp);
    // rescued after 30s
    s.state = 'free'; s.cage = -1; c.occ = -1;
    cageOnce();
    expect(s.state).toBe('caged');
    expect(s.cageProg).toBeLessThan(0.05);
    run(g, 39, inp); expect(s.state).toBe('caged');
    run(g, 1.5, inp); expect(s.state).toBe('eliminated');
    const g2 = createGame(map, seats(1, false), 1);
    const s2 = byId(g2, 2)!; s2.cageCount = 2;
    const h2 = byId(g2, 1)!;
    g2.time = 11; s2.state = 'carried'; s2.carriedBy = 1; h2.carrying = 2;
    ({ x: h2.x, y: h2.y } = beside(g2.cages[0]));
    const inp2 = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    step(g2, inp2, DT); inp2.get(1)!.nInteract++; for (let i = 0; i < 60; i++) step(g2, inp2, DT);
    expect(s2.state).toBe('eliminated');
  });

  it('Professor pop quiz reveals nearby survivors and halves the rest of their radio', () => {
    const g = createGame(map, [{ id: 1, name: 'P', role: 'hunter', char: 'professor', bot: false }, { id: 2, name: 'S', role: 'survivor', char: 'doctor', bot: false }], 1);
    g.time = 11;
    const h = byId(g, 1)!, s = byId(g, 2)!;
    const r = g.radios[0];
    ({ x: s.x, y: s.y } = beside(r));
    h.x = s.x + 300; h.y = s.y;
    const inp = new Map<number, Input>([[1, emptyInput()], [2, { ...emptyInput(), interact: true }]]);
    step(g, inp, DT);
    s.nextCalib = 1000; // no timing checks in this test
    run(g, 10, inp);
    const p0 = r.prog;
    inp.get(1)!.nQ++; step(g, inp, DT);
    expect(s.revealT).toBeGreaterThan(1.4);
    expect(r.quiz).toBe(true);
    run(g, 1.6, inp);
    expect(s.revealT).toBe(0);
    const p1 = r.prog;
    run(g, 7, inp);
    expect(r.prog - p1).toBeCloseTo(7 / 70 / 1.5, 2);
    expect(p1).toBeGreaterThan(p0);
    expect(h.cd[0]).toBeGreaterThan(50);
  });

  it('struggling free stuns the hunter', () => {
    const g = createGame(map, seats(1, false), 1);
    g.time = 11; // past the hunter's wake-up delay
    const h = byId(g, 1)!, s = byId(g, 2)!;
    s.state = 'carried'; s.carriedBy = 1; h.carrying = 2; h.x = OPEN.x; h.y = OPEN.y;
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    step(g, inp, DT);
    for (let i = 0; i < 40; i++) { inp.get(2)!.nMash++; step(g, inp, DT); }
    expect(s.state).toBe('free');
    expect(h.act?.kind).toBe('stun');
    expect(h.carrying).toBe(-1);
  });

  it('Doctor self-heal is once per game', () => {
    const g = createGame(map, seats(1, false), 1);
    g.time = 11; // past the hunter's wake-up delay
    const s = byId(g, 2)!;
    s.hp = 1; s.x = OPEN.x; s.y = OPEN.y;
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    step(g, inp, DT);
    inp.get(2)!.nQ++; run(g, 3.2, inp);
    expect(s.hp).toBe(2);
    s.hp = 1; inp.get(2)!.nQ++; run(g, 3.2, inp);
    expect(s.hp).toBe(1);
  });

  it('Toymaker robot decodes on its own; Clockmaker teleports to a clock', () => {
    const g = createGame(map, [...seats(0, false), { id: 2, name: 'T', role: 'survivor', char: 'toymaker', bot: false }], 1);
    g.time = 11; // past the hunter's wake-up delay
    const s = byId(g, 2)!, h = byId(g, 1)!;
    const r = g.radios[0];
    ({ x: s.x, y: s.y } = beside(r));
    const inp = new Map<number, Input>([[1, emptyInput()], [2, emptyInput()]]);
    step(g, inp, DT);
    inp.get(2)!.nQ++; step(g, inp, DT);
    expect(g.robots.length).toBe(1);
    s.x = OPEN.x; s.y = OPEN.y;
    run(g, 10, inp);
    expect(r.prog).toBeGreaterThan(0.05);
    const start = { x: h.x, y: h.y };
    inp.get(1)!.nQ++; step(g, inp, DT);
    expect(g.clocks.length).toBe(1);
    h.x = 15.5 * TILE; h.y = 32.5 * TILE;
    Object.assign(inp.get(1)!, { aimX: start.x, aimY: start.y });
    inp.get(1)!.nF++; run(g, 1.4, inp);
    expect(Math.hypot(h.x - start.x, h.y - start.y)).toBeLessThan(2);
    expect(g.pings.some(p => p.kind === 'chime')).toBe(true);
  });
});

describe('snapshots', () => {
  it('a client copy matches the host after applying a snapshot', async () => {
    const { encodeSnap, applySnap } = await import('../src/session');
    const host = createGame(map, seats(2), 5);
    run(host, 30);
    const client = createGame(map, seats(2), 5);
    applySnap(client, JSON.parse(JSON.stringify(encodeSnap(host))));
    for (const p of host.players) {
      const c = byId(client, p.id)!;
      expect(Math.abs(c.x - p.x)).toBeLessThan(0.01);
      expect(c.state).toBe(p.state);
      expect(c.act?.kind).toBe(p.act?.kind);
      if (p.act) expect(c.act!.dur).toBe(p.act.dur);
    }
    // Snapshots round numbers to 3 decimals.
    client.radios.forEach((r, i) => expect(Math.abs(r.prog - host.radios[i].prog)).toBeLessThan(0.001));
    expect(client.time).toBeCloseTo(host.time, 2);
  });
  it('the hunter cannot move before waking up', () => {
    const g = createGame(map, seats(1, false), 1);
    const h = byId(g, 1)!;
    const x0 = h.x;
    const inp = new Map<number, Input>([[1, { ...emptyInput(), mx: 1 }]]);
    for (let i = 0; i < 60 * 5; i++) step(g, inp, DT);
    expect(h.x).toBe(x0);
    for (let i = 0; i < 60 * 6; i++) step(g, inp, DT);
    expect(h.x).toBeGreaterThan(x0);
  });
});

describe('bots', () => {
  it('all-bot games finish with a result within 10 minutes', () => {
    const outcomes: string[] = [];
    for (const n of [1, 2, 3, 4]) for (const seed of [1, 2, 3, 4]) {
      const g = createGame(map, seats(n), seed);
    g.time = 11; // past the hunter's wake-up delay
      run(g, 600);
      expect(g.phase, `n=${n} seed=${seed} t=${g.time.toFixed(0)} dec=${g.decoded}`).toBe('over');
      outcomes.push(`${n}:${g.result!.winner}@${g.time.toFixed(0)}s`);
    }
    console.log(outcomes.join(' '));
  }, 120000);
});
