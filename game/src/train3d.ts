// The abandoned passenger train in the Snowy Train Yard: walk-in carriages whose roof (and near
// wall) fade away while you are inside, doors and window shutters that slam shut during a
// lockdown, and red lamps over every door that flash before it.
import * as THREE from 'three';
import { TILE, MapData, TrainCar, tileAt, carAt } from './map';
import type { TrainState } from './sim';

const WALL = 54;          // carriage wall height
const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
const BODY = [0x2d4a3a, 0x6b2430, 0x2d4a3a, 0x6b2430];

interface CarView {
  cut: THREE.Material[];          // fades out while the local player is inside
  cutObjs: THREE.Object3D[];
  fade: number;                   // 1 = solid, 0 = cut away
  doors: { mesh: THREE.Mesh; shut: number }[];
  shutters: THREE.Mesh[];
  lamps: { bulb: THREE.MeshStandardMaterial; glow: THREE.Sprite }[];
}

export interface TrainView {
  update(tr: TrainState | null, me: { x: number; y: number } | null, t: number, dt: number): void;
  /** Read by browser tests: how far each carriage's roof is faded (1 solid, 0 gone) and how shut its doors are. */
  debug(): { fade: number; shut: number }[];
}

let glowTex: THREE.Texture | null = null;
function glow(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,80,60,1)'); gr.addColorStop(0.35, 'rgba(255,30,20,.55)'); gr.addColorStop(1, 'rgba(255,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

export function buildTrain(scene: THREE.Scene, m: MapData): TrainView {
  const views = m.train.map((c, i) => buildCar(scene, m, c, i));
  return {
    update(tr, me, t, dt) {
      if (!tr) return;
      const inside = me ? carAt(m, Math.floor(me.x / TILE), Math.floor(me.y / TILE)) : -1;
      const shutTarget = tr.phase === 'locked' ? 1 : 0;
      // Lamps: dim when open, flashing during the warning, steady red while locked.
      const on = tr.phase === 'locked' ? 1 : tr.phase === 'warn' ? (Math.sin(t * 14) > 0 ? 1 : 0.15) : 0.08;
      views.forEach((v, i) => {
        const goal = i === inside ? 0 : 1;
        v.fade += (goal - v.fade) * (1 - Math.exp(-dt * 8));
        if (Math.abs(goal - v.fade) < 0.01) v.fade = goal;
        for (const mt of v.cut) { mt.opacity = mt.userData.min + (1 - mt.userData.min) * v.fade; mt.depthWrite = v.fade >= 1; }
        for (const o of v.cutObjs) o.visible = o.userData.min > 0 || v.fade > 0.02;
        for (const d of v.doors) {
          // Doors slam fast and slide open more slowly.
          d.shut += (shutTarget - d.shut) * (1 - Math.exp(-dt * (shutTarget ? 18 : 5)));
          d.mesh.scale.z = Math.max(0.04, d.shut);
        }
        for (const s of v.shutters) { s.scale.y = Math.max(0.02, v.doors[0]?.shut ?? shutTarget); s.visible = s.scale.y > 0.03; }
        for (const l of v.lamps) {
          l.bulb.emissiveIntensity = 0.2 + on * 2.2;
          l.glow.visible = on > 0.1;
          l.glow.scale.setScalar(30 + on * 44);
        }
      });
    },
    debug: () => views.map(v => ({ fade: v.fade, shut: v.doors[0]?.shut ?? 0 })),
  };
}

function buildCar(scene: THREE.Scene, m: MapData, c: TrainCar, k: number): CarView {
  const grp = new THREE.Group();
  const x0 = c.tx0 * TILE, z0 = c.ty0 * TILE;
  const len = (c.tx1 - c.tx0 + 1) * TILE, dep = (c.ty1 - c.ty0 + 1) * TILE;
  const cx = x0 + len / 2, cz = z0 + dep / 2;
  grp.position.set(cx, 0, cz);
  const L = (tx: number) => (tx + 0.5) * TILE - cx;   // tile centre, local x
  const Z = (ty: number) => (ty + 0.5) * TILE - cz;   // tile centre, local z
  const v: CarView = { cut: [], cutObjs: [], fade: 1, doors: [], shutters: [], lamps: [] };
  const cutMat = (color: number, min: number, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const mt = mat(color, { transparent: true, ...extra });
    mt.userData.min = min;
    v.cut.push(mt);
    return mt;
  };
  const body = mat(BODY[k % BODY.length], { roughness: 0.6, metalness: 0.2 });
  const nearBody = cutMat(BODY[k % BODY.length], 0.3, { roughness: 0.6, metalness: 0.2 });
  const trim = mat(0xc9a45c, { metalness: 0.5, roughness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fc4e8, transparent: true, opacity: 0.25, roughness: 0.1, metalness: 0.3, depthWrite: false });

  // Underframe and wheels.
  const under = new THREE.Mesh(new THREE.BoxGeometry(len - 16, 8, dep - 30), mat(0x1c1e24));
  under.position.y = 3;
  grp.add(under);
  for (const bx of [-len / 2 + 50, len / 2 - 50]) for (const side of [-1, 1]) for (const dx of [-16, 16]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 5, 14).rotateX(Math.PI / 2), mat(0x111111, { metalness: 0.6 }));
    wheel.position.set(bx + dx, 9, side * (dep / 2 - 12));
    grp.add(wheel);
  }
  // Wooden floor inside.
  const floor = new THREE.Mesh(new THREE.BoxGeometry(len - TILE * 2 + 4, 3, dep - TILE * 2 + 4), mat(0x7a5a3e, { roughness: 0.9 }));
  floor.position.y = 1.5;
  grp.add(floor);

  // Long walls: solid panels, windows (sill, lintel, glass, shutter).
  for (const ty of [c.ty0, c.ty1]) {
    const near = ty === c.ty1; // the wall nearest the camera
    const bm = near ? nearBody : body;
    for (let tx = c.tx0; tx <= c.tx1; tx++) {
      const ch = tileAt(m, tx, ty);
      const zOff = Z(ty) + (near ? -TILE * 0.2 : TILE * 0.2); // walls sit on the inner part of the tile
      if (ch === 'W') {
        const sill = new THREE.Mesh(new THREE.BoxGeometry(TILE, 20, TILE * 0.5), bm);
        sill.position.set(L(tx), 10, zOff);
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(TILE, 10, TILE * 0.5), bm);
        lintel.position.set(L(tx), WALL - 5, zOff);
        const pane = new THREE.Mesh(new THREE.BoxGeometry(TILE - 4, WALL - 30, 2), glass);
        pane.position.set(L(tx), 20 + (WALL - 30) / 2, zOff);
        // Shutter: an iron plate that drops from the lintel over the opening.
        const sg = new THREE.BoxGeometry(TILE - 2, WALL - 30, 4);
        sg.translate(0, -(WALL - 30) / 2, 0);
        const shutter = new THREE.Mesh(sg, mat(0x3a3d44, { metalness: 0.6, roughness: 0.5 }));
        shutter.position.set(L(tx), WALL - 10, zOff + (near ? TILE * 0.27 : -TILE * 0.27));
        shutter.scale.y = 0.02; shutter.visible = false;
        grp.add(sill, lintel, pane, shutter);
        v.shutters.push(shutter);
        if (near) { sill.userData.min = 0.3; lintel.userData.min = 0.3; v.cutObjs.push(sill, lintel); }
      } else {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(TILE, WALL, TILE * 0.5), bm);
        wall.position.set(L(tx), WALL / 2, zOff);
        grp.add(wall);
      }
    }
    // A gold stripe along the side.
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(len, 3, 2), near ? cutMat(0xc9a45c, 0.3, { metalness: 0.5 }) : trim);
    stripe.position.set(0, 16, Z(ty) + (near ? TILE * 0.06 : -TILE * 0.06));
    grp.add(stripe);
  }

  // End doors: one sliding panel per door tile, folding into the corner when open.
  for (const tx of [c.tx0, c.tx1]) {
    for (let ty = c.ty0 + 1; ty < c.ty1; ty++) {
      const up = ty === c.ty0 + 1;
      const g = new THREE.BoxGeometry(8, WALL - 4, TILE);
      g.translate(0, 0, up ? TILE / 2 : -TILE / 2); // origin at the edge it folds to
      const door = new THREE.Mesh(g, mat(0x24262c, { metalness: 0.5, roughness: 0.5 }));
      door.position.set(L(tx), (WALL - 4) / 2, Z(ty) + (up ? -TILE / 2 : TILE / 2));
      door.scale.z = 0.04;
      grp.add(door);
      v.doors.push({ mesh: door, shut: 0 });
    }
    // Red lamp over the doorway, on the outside of the end.
    const out = tx === c.tx0 ? -1 : 1;
    const bulbMat = mat(0x400000, { emissive: 0xff1a10, emissiveIntensity: 0.3 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(7, 12, 8), bulbMat);
    bulb.position.set(L(tx) + out * 8, WALL + 8, 0);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(6, 14, 6), mat(0x222222));
    bracket.position.set(L(tx) + out * 4, WALL + 2, 0);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    halo.position.copy(bulb.position);
    halo.visible = false;
    grp.add(bracket, bulb, halo);
    v.lamps.push({ bulb: bulbMat, glow: halo });
  }

  // Inside: benches along both walls, luggage racks, hanging lamps.
  const seat = mat(0x7a2e2e, { roughness: 0.9 });
  const rack = mat(0x2a2420, { metalness: 0.4 });
  for (let tx = c.tx0 + 1; tx < c.tx1; tx++) {
    if (tileAt(m, tx, c.ty0 + 1) === 'R') continue;
    for (const [ty, s] of [[c.ty0 + 1, 1], [c.ty1 - 1, -1]] as const) {
      if (tx % 2) {
        const bench = new THREE.Mesh(new THREE.BoxGeometry(TILE * 0.7, 9, 10), seat);
        bench.position.set(L(tx), 6, Z(ty) - s * (TILE / 2 - 6));
        const back = new THREE.Mesh(new THREE.BoxGeometry(TILE * 0.7, 18, 3), seat);
        back.position.set(L(tx), 14, Z(ty) - s * (TILE / 2 - 1));
        grp.add(bench, back);
      }
    }
  }
  for (const s of [1, -1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(len - TILE * 2, 2, 8), rack);
    r.position.set(0, WALL - 12, s * (dep / 2 - TILE - 4));
    grp.add(r);
  }
  for (let i = 1; i <= 3; i++) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 6), mat(0x332200, { emissive: 0xffc46b, emissiveIntensity: 1.2 }));
    lamp.position.set(-len / 2 + (len * i) / 4, WALL - 14, 0);
    grp.add(lamp);
  }

  // Roof with snow: the part that is cut away while you are inside.
  const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 6, 7, dep - TILE + 14), cutMat(0x2b2f38, 0, { metalness: 0.3 }));
  roof.position.y = WALL + 3;
  roof.userData.min = 0;
  const snow = new THREE.Mesh(new THREE.BoxGeometry(len - 6, 4, dep - TILE - 4), cutMat(0xf4f8ff, 0, { roughness: 1 }));
  snow.position.y = WALL + 8;
  snow.userData.min = 0;
  v.cutObjs.push(roof, snow);
  grp.add(roof, snow);

  grp.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = o !== floor; o.receiveShadow = true; } });
  scene.add(grp);
  return v;
}
