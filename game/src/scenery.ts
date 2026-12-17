// Themed 3D scenery for each map: ground, walls, props, lights and weather.
import * as THREE from 'three';
import { TILE, MapData, tileAt, Theme, onTrainWall } from './map';

export interface ThemeLook {
  sky: number; fogNear: number; fogFar: number;
  hemiSky: number; hemiGround: number; hemi: number;
  sun: number; sunI: number;
}

export const LOOKS: Record<Theme, ThemeLook> = {
  plain: { sky: 0x161a2e, fogNear: 900, fogFar: 1900, hemiSky: 0x9fb4ff, hemiGround: 0x2a2238, hemi: 1.25, sun: 0xfff1dc, sunI: 2.1 },
  carnival: { sky: 0x120a22, fogNear: 750, fogFar: 1700, hemiSky: 0x8f86ff, hemiGround: 0x2a1530, hemi: 0.95, sun: 0xc9b8ff, sunI: 1.35 },
  train: { sky: 0x34405e, fogNear: 650, fogFar: 1600, hemiSky: 0xcfe0ff, hemiGround: 0x5a6070, hemi: 1.35, sun: 0xe6eeff, sunI: 1.7 },
};

export const WALL_H = 72;
/** Real point lights in the scene at once. */
const LIGHTS = 7;
interface LightSpot { x: number; z: number; y: number; color: number }

const mat = (color: number | string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...extra });

function stripes(a: string, b: string, n = 8, vertical = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  for (let i = 0; i < n; i++) {
    x.fillStyle = i % 2 ? b : a;
    if (vertical) x.fillRect((i * 128) / n, 0, 128 / n + 1, 128); else x.fillRect(0, (i * 128) / n, 128, 128 / n + 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Groups of touching tiles with the given character. */
function components(m: MapData, ch: string): { tx: number; ty: number }[][] {
  const seen = new Set<number>();
  const out: { tx: number; ty: number }[][] = [];
  for (let ty = 0; ty < m.h; ty++) for (let tx = 0; tx < m.w; tx++) {
    if (tileAt(m, tx, ty) !== ch || seen.has(ty * m.w + tx)) continue;
    const comp: { tx: number; ty: number }[] = [];
    const st = [{ tx, ty }];
    while (st.length) {
      const c = st.pop()!;
      const k = c.ty * m.w + c.tx;
      if (seen.has(k) || tileAt(m, c.tx, c.ty) !== ch) continue;
      seen.add(k); comp.push(c);
      st.push({ tx: c.tx + 1, ty: c.ty }, { tx: c.tx - 1, ty: c.ty }, { tx: c.tx, ty: c.ty + 1 }, { tx: c.tx, ty: c.ty - 1 });
    }
    out.push(comp);
  }
  return out;
}
const bounds = (comp: { tx: number; ty: number }[]) => {
  const xs = comp.map(c => c.tx), ys = comp.map(c => c.ty);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1;
  return { cx: ((x0 + x1) / 2) * TILE, cz: ((y0 + y1) / 2) * TILE, w: (x1 - x0) * TILE, d: (y1 - y0) * TILE };
};

export interface Scenery { update(t: number, dt: number, focus: THREE.Vector3): void }

export function buildScenery(scene: THREE.Scene, m: MapData): Scenery {
  const theme = m.theme;
  const W = m.w * TILE, H = m.h * TILE;
  const spinners: { o: THREE.Object3D; axis: 'y' | 'z'; speed: number }[] = [];
  // Places that get a real light when the camera is near (the rest only glow).
  const lightPool: LightSpot[] = [];
  let snow: THREE.Points | null = null;
  const shadowy = (o: THREE.Object3D, cast = true) => o.traverse(c => { if ((c as THREE.Mesh).isMesh) { c.castShadow = cast; c.receiveShadow = true; } });

  // ---------- ground ----------
  const px = 16;
  const cv = document.createElement('canvas');
  cv.width = m.w * px; cv.height = m.h * px;
  const g = cv.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let ty = 0; ty < m.h; ty++) for (let tx = 0; tx < m.w; tx++) {
    const ch = tileAt(m, tx, ty);
    const X = tx * px, Y = ty * px;
    if (ch === ' ') { g.fillStyle = theme === 'train' ? '#9aa6bd' : '#0d0f1a'; g.fillRect(X, Y, px, px); continue; }
    const v = Math.floor(rnd() * 14);
    if (ch === 'E') g.fillStyle = '#d7c27a';
    else if (theme === 'carnival') g.fillStyle = ch === ',' ? `rgb(${92 + v},${80 + v},${70 + v})` : `rgb(${38 + v},${58 + v},${40 + v})`;
    else if (theme === 'train') g.fillStyle = `rgb(${224 + v / 2},${230 + v / 2},${240})`;
    else g.fillStyle = `rgb(${58 + v},${84 + v},${58 + v / 2})`;
    g.fillRect(X, Y, px, px);
    for (let i = 0; i < 3; i++) {
      g.fillStyle = theme === 'train' ? `rgba(150,170,200,${0.2 + rnd() * 0.25})` : theme === 'carnival' && rnd() < 0.15 ? ['#e0484a', '#f2c94c', '#56c2e6'][Math.floor(rnd() * 3)] : `rgba(20,30,20,${0.15 + rnd() * 0.2})`;
      g.fillRect(X + rnd() * px, Y + rnd() * px, 2, 2);
    }
    if (ch === ',' && theme === 'carnival') { g.strokeStyle = 'rgba(40,30,25,.35)'; g.strokeRect(X + 0.5, Y + 0.5, px / 2, px / 2); g.strokeRect(X + px / 2 + 0.5, Y + px / 2 + 0.5, px / 2 - 1, px / 2 - 1); }
    if (ch === '=') {
      g.fillStyle = '#6b4a35';
      for (let k = 0; k < 2; k++) g.fillRect(X + k * px / 2 + 2, Y + 2, 4, px - 4);
      g.fillStyle = '#5d6470';
      g.fillRect(X, Y + 4, px, 2); g.fillRect(X, Y + px - 6, px, 2);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
  floor.position.set(W / 2, 0, H / 2);
  floor.receiveShadow = true;
  scene.add(floor);
  // Ground beyond the map edges, so the world does not end in a void.
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(W * 4, H * 4).rotateX(-Math.PI / 2), mat(theme === 'train' ? 0xc9d3e4 : theme === 'carnival' ? 0x1b2418 : 0x141824, { roughness: 1 }));
  outer.position.set(W / 2, -0.5, H / 2);
  outer.receiveShadow = true;
  scene.add(outer);

  // ---------- walls ----------
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const isWall = (tx: number, ty: number) => tileAt(m, tx, ty) === '#';
  const border = (tx: number, ty: number) => tx <= 1 || ty <= 0 || tx >= m.w - 2 || ty >= m.h - 1;
  // Train theme: horizontal wall runs on a row with rails become train cars.
  const carTiles = new Set<number>();
  const cars: { x0: number; x1: number; ty: number }[] = [];
  if (theme === 'train') {
    for (let ty = 1; ty < m.h - 1; ty++) {
      let rails = 0;
      for (let tx = 0; tx < m.w; tx++) if (tileAt(m, tx, ty) === '=') rails++;
      if (rails < 2) continue;
      for (let tx = 2; tx < m.w - 2; tx++) {
        if (!isWall(tx, ty)) continue;
        let e = tx;
        while (e + 1 < m.w - 2 && (isWall(e + 1, ty) || tileAt(m, e + 1, ty) === 'W')) e++;
        cars.push({ x0: tx, x1: e + 1, ty });
        for (let k = tx; k <= e; k++) carTiles.add(ty * m.w + k);
        tx = e;
      }
    }
  }
  const walls: [number, number][] = [];
  for (let ty = 0; ty < m.h; ty++) for (let tx = 0; tx < m.w; tx++) if (isWall(tx, ty) && !carTiles.has(ty * m.w + tx) && !onTrainWall(m, tx, ty)) walls.push([tx, ty]);
  const wallH = theme === 'carnival' ? 64 : WALL_H;
  const wm = new THREE.InstancedMesh(new THREE.BoxGeometry(TILE, wallH, TILE), mat(0xffffff), Math.max(1, walls.length));
  walls.forEach(([tx, ty], i) => {
    dummy.position.set((tx + 0.5) * TILE, wallH / 2, (ty + 0.5) * TILE);
    dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    wm.setMatrixAt(i, dummy.matrix);
    if (theme === 'carnival') {
      if (border(tx, ty)) color.setHSL(0.07, 0.25, 0.22 + ((tx * 7 + ty * 13) % 5) / 100);
      else color.set((tx + ty) % 2 ? '#c8423f' : '#efe2c4');
    } else if (theme === 'train') color.setHSL(0.03, 0.2, 0.32 + ((tx * 7 + ty * 13) % 7) / 100);
    else color.setHSL(0.07, 0.18, 0.36 + ((tx * 7 + ty * 13) % 9) / 100);
    wm.setColorAt(i, color);
  });
  wm.castShadow = true; wm.receiveShadow = true;
  scene.add(wm);
  if (theme === 'train') {
    // Snow caps on walls.
    const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(TILE + 2, 6, TILE + 2), mat(0xf4f8ff, { roughness: 1 }), Math.max(1, walls.length));
    walls.forEach(([tx, ty], i) => { dummy.position.set((tx + 0.5) * TILE, WALL_H + 3, (ty + 0.5) * TILE); dummy.updateMatrix(); cap.setMatrixAt(i, dummy.matrix); });
    scene.add(cap);
    const palette = [0x8e2b2b, 0x2d5a3d, 0x283e6b, 0x6b4a2b, 0x5a2d5e];
    cars.forEach((c, i) => {
      const grp = new THREE.Group();
      const len = (c.x1 - c.x0) * TILE;
      const body = mat(palette[i % palette.length], { roughness: 0.6, metalness: 0.2 });
      // Body is split around window tiles so the windows stay open.
      for (let tx = c.x0; tx < c.x1; tx++) {
        if (tileAt(m, tx, c.ty) === 'W') continue;
        const b = new THREE.Mesh(new THREE.BoxGeometry(TILE, 56, TILE * 0.92), body);
        b.position.set((tx - c.x0 + 0.5) * TILE - len / 2, 36, 0);
        grp.add(b);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 6, 8, TILE * 1.05), mat(0x2b2f38, { metalness: 0.3 }));
      roof.position.y = 68;
      const snowTop = new THREE.Mesh(new THREE.BoxGeometry(len, 4, TILE * 0.9), mat(0xf4f8ff, { roughness: 1 }));
      snowTop.position.y = 74;
      const under = new THREE.Mesh(new THREE.BoxGeometry(len - 10, 8, TILE * 0.7), mat(0x1c1e24));
      under.position.y = 6;
      grp.add(roof, snowTop, under);
      for (let k = 0; k < Math.max(2, Math.floor(len / 70)); k++) {
        for (const side of [-1, 1]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 4, 12).rotateX(Math.PI / 2), mat(0x111111, { metalness: 0.6 }));
          wheel.position.set(-len / 2 + 20 + k * ((len - 40) / Math.max(1, Math.floor(len / 70) - 1)), 7, side * TILE * 0.46);
          grp.add(wheel);
        }
      }
      grp.position.set(((c.x0 + c.x1) / 2) * TILE, 0, (c.ty + 0.5) * TILE);
      shadowy(grp);
      scene.add(grp);
    });
  }

  // ---------- props ----------
  // Each block of K or O tiles becomes a landmark; which one depends on the theme and the block's shape.
  for (const comp of components(m, 'K')) {
    const b = bounds(comp);
    const tw = b.w / TILE, td = b.d / TILE;
    let grp: THREE.Group;
    if (theme === 'carnival') {
      if (tw >= 5 && td >= 5) grp = bigTop(b.w, b.d);
      else if (tw >= 4 || td >= 4) { grp = hauntedHouse(b.w, b.d); lightPool.push({ x: b.cx, z: b.cz + b.d / 2 + 30, y: 60, color: 0xff8a3a }); }
      else grp = tent(Math.min(b.w, b.d) / 2 - 2, Math.round(b.cx / TILE + b.cz / TILE));
    } else if (theme === 'train' && Math.min(tw, td) === 1 && Math.max(tw, td) >= 5) {
      grp = locomotive(Math.max(b.w, b.d));
      if (td > tw) grp.rotation.y = Math.PI / 2;
    } else if (theme === 'train' && tw >= 4 && td >= 4) {
      grp = engineShed(b.w, b.d);
    } else {
      // Stacked crates.
      grp = new THREE.Group();
      for (const c of comp) {
        const h = 36 + ((c.tx * 31 + c.ty * 17) % 3) * 22;
        const crate = new THREE.Mesh(new THREE.BoxGeometry(TILE - 2, h, TILE - 2), mat(theme === 'train' ? 0x7a5a3a : 0x6b4a2f));
        crate.position.set((c.tx + 0.5) * TILE - b.cx, h / 2, (c.ty + 0.5) * TILE - b.cz);
        grp.add(crate);
        if (theme === 'train') {
          const top = new THREE.Mesh(new THREE.BoxGeometry(TILE - 2, 4, TILE - 2), mat(0xf4f8ff));
          top.position.set(crate.position.x, h + 2, crate.position.z);
          grp.add(top);
        }
      }
    }
    grp.position.set(b.cx, 0, b.cz);
    shadowy(grp);
    scene.add(grp);
  }
  for (const comp of components(m, 'O')) {
    const b = bounds(comp);
    const tw = b.w / TILE, td = b.d / TILE;
    let grp: THREE.Group;
    if (theme === 'carnival' && tw !== td) {
      const fw = ferrisWheel(Math.max(b.w, b.d));
      grp = fw.group;
      if (td > tw) grp.rotation.y = Math.PI / 2;
      spinners.push({ o: fw.wheel, axis: 'z', speed: 0.12 });
    } else if (theme === 'carnival') {
      const cr = carousel(Math.min(b.w, b.d) / 2);
      grp = cr.group;
      spinners.push({ o: cr.spin, axis: 'y', speed: 0.15 });
      lightPool.push({ x: b.cx, z: b.cz, y: 90, color: 0xffc870 });
    } else if (tw >= 3) {
      grp = signalTower(Math.min(b.w, b.d));
      lightPool.push({ x: b.cx, z: b.cz, y: 120, color: 0xffd9a0 });
    } else {
      grp = waterTower(Math.min(b.w, b.d) / 2);
    }
    grp.position.set(b.cx, 0, b.cz);
    shadowy(grp);
    scene.add(grp);
  }
  // Trees / lamp posts / signal posts and bushes / hay bales / snowbanks
  for (let ty = 0; ty < m.h; ty++) for (let tx = 0; tx < m.w; tx++) {
    const ch = tileAt(m, tx, ty);
    const x = (tx + 0.5) * TILE, z = (ty + 0.5) * TILE;
    const k = (tx * 37 + ty * 11) % 7;
    if (ch === 'T') {
      const grp = new THREE.Group();
      if (theme === 'carnival') {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 3.5, 90, 8), mat(0x2b2b33, { metalness: 0.5 }));
        pole.position.y = 45;
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(7, 12, 8), mat(0x332200, { emissive: 0xffb84a, emissiveIntensity: k === 3 ? 0.15 : 2.2 }));
        lamp.position.y = 94;
        // A bunch of balloons tied to some posts.
        if (k % 2) for (let b = 0; b < 3; b++) {
          const bl = new THREE.Mesh(new THREE.SphereGeometry(7, 10, 8), mat(['#e0484a', '#56c2e6', '#f2c94c'][b], { roughness: 0.4 }));
          bl.position.set((b - 1) * 9, 70 + b * 4, 6);
          grp.add(bl);
        }
        grp.add(pole, lamp);
        if (k !== 3) lightPool.push({ x, z, y: 90, color: 0xffb070 });
      } else {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(6, 8, 40, 8), mat(0x5a3b24));
        trunk.position.y = 20;
        const crown = new THREE.Mesh(new THREE.ConeGeometry(28, 90, 9), mat(theme === 'train' ? 0x2c4a3a : 0x2f5d3a));
        crown.position.y = 80;
        grp.add(trunk, crown);
        if (theme === 'train') {
          const snowCap = new THREE.Mesh(new THREE.ConeGeometry(16, 34, 9), mat(0xf4f8ff, { roughness: 1 }));
          snowCap.position.y = 110;
          grp.add(snowCap);
        }
        grp.rotation.y = k;
      }
      grp.position.set(x, 0, z);
      shadowy(grp);
      scene.add(grp);
    } else if (ch === 'b') {
      let mesh: THREE.Mesh;
      if (theme === 'carnival') {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(17, 17, 34, 14).rotateZ(Math.PI / 2), mat(0xc9a24a, { roughness: 1 }));
        mesh.position.set(x, 17, z);
        mesh.rotation.y = k;
      } else if (theme === 'train') {
        mesh = new THREE.Mesh(new THREE.SphereGeometry(24, 12, 8), mat(0xf4f8ff, { roughness: 1 }));
        mesh.scale.set(1, 0.75, 1);
        mesh.position.set(x, 12, z);
      } else {
        mesh = new THREE.Mesh(new THREE.SphereGeometry(23, 10, 8), mat(0x3f7a3c, { roughness: 1 }));
        mesh.position.set(x, 16, z);
      }
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }
  // A fixed number of real lights (so shaders never recompile), moved to the light spots nearest the camera.
  const pool: THREE.PointLight[] = [];
  for (let i = 0; i < Math.min(LIGHTS, lightPool.length); i++) {
    const pl = new THREE.PointLight(0xffb070, 0, 300, 1.5);
    scene.add(pl);
    pool.push(pl);
  }
  let lastPlace = -1;
  const placeLights = (focus: THREE.Vector3) => {
    if (!pool.length) return;
    const now = performance.now();
    if (now - lastPlace < 250) return;
    lastPlace = now;
    const near = lightPool.map(l => ({ l, d: (l.x - focus.x) ** 2 + (l.z - focus.z) ** 2 })).sort((a, b) => a.d - b.d);
    pool.forEach((pl, i) => {
      const s = near[i].l;
      pl.position.set(s.x, s.y, s.z);
      pl.color.set(s.color);
      pl.intensity = 2;
    });
  };
  if (theme === 'carnival') {
    // Ferris wheel silhouette beyond the fence.
    const wheel = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(260, 6, 8, 48), mat(0x3a3350, { metalness: 0.4 }));
    wheel.add(rim);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(4, 260, 4), rim.material);
      spoke.position.set(Math.cos(a) * 130, Math.sin(a) * 130, 0);
      spoke.rotation.z = a - Math.PI / 2;
      const car = new THREE.Mesh(new THREE.BoxGeometry(26, 22, 22), mat(['#c8423f', '#f2c94c', '#56c2e6'][i % 3], { emissive: 0x221100 }));
      car.position.set(Math.cos(a) * 260, Math.sin(a) * 260 - 16, 0);
      wheel.add(spoke, car);
    }
    wheel.position.set(W * 0.7, 300, -260);
    scene.add(wheel);
    spinners.push({ o: wheel, axis: 'z', speed: 0.05 });
  }
  if (theme === 'train') {
    const n = 1400;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 1800; pos[i * 3 + 1] = Math.random() * 700; pos[i * 3 + 2] = (Math.random() - 0.5) * 1400; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    snow = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 4, transparent: true, opacity: 0.85, depthWrite: false }));
    snow.frustumCulled = false;
    scene.add(snow);
  }

  return {
    update(t, dt, focus) {
      for (const s of spinners) s.o.rotation[s.axis] = t * s.speed;
      placeLights(focus);
      if (snow) {
        snow.position.set(focus.x, 0, focus.z);
        const a = snow.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = a.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] -= dt * (40 + (i % 7) * 6);
          arr[i] += Math.sin(t + i) * dt * 8;
          if (arr[i + 1] < 0) arr[i + 1] += 700;
        }
        a.needsUpdate = true;
      }
    },
  };
}

// ---------- landmark builders (origin at the block's centre, on the ground) ----------
const TENT_COLORS: [string, string][] = [['#c8423f', '#f3e9d2'], ['#6b3b8a', '#f2c94c'], ['#2e7d7a', '#f3e9d2'], ['#3a5a9c', '#e0484a']];

function tent(r: number, k: number): THREE.Group {
  const grp = new THREE.Group();
  const [a, b] = TENT_COLORS[((k % 4) + 4) % 4];
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 50, 20, 1, true), new THREE.MeshStandardMaterial({ map: stripes(a, b, 12), side: THREE.DoubleSide, roughness: 0.9 }));
  wall.position.y = 25;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(r + 8, 70, 20), new THREE.MeshStandardMaterial({ map: stripes(a, b, 12), roughness: 0.9 }));
  roof.position.y = 85;
  const flag = new THREE.Mesh(new THREE.ConeGeometry(4, 14, 4).rotateZ(-Math.PI / 2), mat(0xf2c94c));
  flag.position.set(6, 126, 0);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 16, 4), mat(0x333333));
  pole.position.y = 124;
  grp.add(wall, roof, flag, pole);
  return grp;
}

/** Huge striped circus tent with a torn flap and three flag poles. */
function bigTop(w: number, d: number): THREE.Group {
  const grp = new THREE.Group();
  const r = Math.min(w, d) / 2 - 4;
  const side = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 70, 32, 1, true), new THREE.MeshStandardMaterial({ map: stripes('#8e1f2c', '#e9dcc0', 24), side: THREE.DoubleSide, roughness: 0.95 }));
  side.position.y = 35;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(r + 14, 90, 32), new THREE.MeshStandardMaterial({ map: stripes('#8e1f2c', '#e9dcc0', 24), roughness: 0.95 }));
  roof.position.y = 115;
  const door = new THREE.Mesh(new THREE.PlaneGeometry(36, 52), mat(0x0a0608));
  door.position.set(0, 26, r + 0.5);
  grp.add(side, roof, door);
  for (const [dx, h] of [[-r * 0.45, 150], [0, 182], [r * 0.45, 150]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, h, 6), mat(0x2b2b33));
    pole.position.set(dx, h / 2, 0);
    const flag = new THREE.Mesh(new THREE.ConeGeometry(6, 22, 4).rotateZ(-Math.PI / 2), mat(0xf2c94c, { emissive: 0x332200 }));
    flag.position.set(dx + 10, h - 6, 0);
    grp.add(pole, flag);
  }
  // Ropes down to stakes.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 70, 4), mat(0xb8a27a));
    rope.position.set(Math.cos(a) * (r + 10), 30, Math.sin(a) * (r + 10));
    rope.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    grp.add(rope);
  }
  return grp;
}

/** Crooked two-storey house with a steep roof, a tower and glowing windows. */
function hauntedHouse(w: number, d: number): THREE.Group {
  const grp = new THREE.Group();
  const bw = w - 8, bd = d - 8;
  const wallMat = mat(0x5a4a6e, { roughness: 1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(bw, 90, bd), wallMat);
  body.position.y = 45;
  body.rotation.z = 0.03;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(bw, bd) / 2 + 6, 70, 4), mat(0x2e2238));
  roof.position.y = 125;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(bw / Math.max(bw, bd), 1, bd / Math.max(bw, bd));
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(14, 16, 130, 8), wallMat);
  tower.position.set(bw / 2 - 14, 65, -bd / 2 + 14);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(18, 60, 8), mat(0x1c1622));
  spire.position.set(tower.position.x, 160, tower.position.z);
  grp.add(body, roof, tower, spire);
  const glow = mat(0x221100, { emissive: 0xff9a3a, emissiveIntensity: 1.6 });
  for (let i = 0; i < 4; i++) for (const y of [30, 66]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(12, 18, 2), (i + y) % 3 ? glow : mat(0x0a0a10));
    win.position.set(-bw / 2 + (i + 0.5) * (bw / 4), y, bd / 2 + 1);
    grp.add(win);
  }
  return grp;
}

/** Carousel: base, centre pole, striped roof and painted horses on poles. */
function carousel(r: number): { group: THREE.Group; spin: THREE.Group } {
  const grp = new THREE.Group();
  const spin = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 10, 28), mat(0x6b3b5a));
  base.position.y = 5;
  const center = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 80, 12), mat(0xf2c94c, { metalness: 0.5 }));
  center.position.y = 50;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(r + 12, 46, 28), new THREE.MeshStandardMaterial({ map: stripes('#7b3fa0', '#f2c94c', 16), roughness: 0.8 }));
  roof.position.y = 112;
  spin.add(base, center, roof);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 80, 6), mat(0xe8d9b0, { metalness: 0.6 }));
    pole.position.set(Math.cos(a) * (r - 14), 50, Math.sin(a) * (r - 14));
    const horse = new THREE.Mesh(new THREE.BoxGeometry(22, 14, 8), mat(['#f3e9d2', '#c8423f', '#56c2e6', '#f2c94c'][i % 4]));
    horse.position.set(pole.position.x, 34 + (i % 2) * 8, pole.position.z);
    horse.rotation.y = -a;
    const head = new THREE.Mesh(new THREE.BoxGeometry(7, 12, 7), horse.material);
    head.position.set(11, 8, 0);
    horse.add(head);
    spin.add(pole, horse);
  }
  grp.add(spin);
  return { group: grp, spin };
}

/** Ferris wheel standing on its footprint, turning slowly, with coloured gondolas. */
function ferrisWheel(len: number): { group: THREE.Group; wheel: THREE.Group } {
  const grp = new THREE.Group();
  const R = len / 2 + 20;
  const steel = mat(0x4a4260, { metalness: 0.5, roughness: 0.5 });
  for (const s of [-1, 1]) for (const z of [-14, 14]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, R + 30, 6), steel);
    leg.position.set(s * len * 0.28, (R + 30) / 2, z);
    leg.rotation.z = -s * 0.32;
    grp.add(leg);
  }
  const wheel = new THREE.Group();
  wheel.position.y = R + 26;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 3, 8, 48), steel);
  wheel.add(rim);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(2.5, R, 2.5), steel);
    spoke.position.set(Math.cos(a) * R / 2, Math.sin(a) * R / 2, 0);
    spoke.rotation.z = a - Math.PI / 2;
    const car = new THREE.Mesh(new THREE.BoxGeometry(16, 14, 16), mat(['#c8423f', '#f2c94c', '#56c2e6'][i % 3], { emissive: 0x1a0d00 }));
    car.position.set(Math.cos(a) * R, Math.sin(a) * R - 10, 0);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(2.5, 6, 4), mat(0x332200, { emissive: 0xffc870, emissiveIntensity: 2 }));
    bulb.position.set(Math.cos(a) * R, Math.sin(a) * R, 4);
    wheel.add(spoke, car, bulb);
  }
  grp.add(wheel);
  return { group: grp, wheel };
}

/** Black steam locomotive along the x axis: boiler, cab, chimney and red wheels. */
function locomotive(len: number): THREE.Group {
  const grp = new THREE.Group();
  const black = mat(0x1c1d22, { metalness: 0.5, roughness: 0.5 });
  const boiler = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, len * 0.62, 16).rotateZ(Math.PI / 2), black);
  boiler.position.set(len * 0.12, 34, 0);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(len * 0.3, 60, TILE * 0.95), mat(0x5a1a1a, { roughness: 0.6 }));
  cab.position.set(-len * 0.32, 36, 0);
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(len * 0.34, 6, TILE * 1.1), black);
  cabRoof.position.set(-len * 0.32, 69, 0);
  const snow = new THREE.Mesh(new THREE.BoxGeometry(len * 0.32, 3, TILE * 0.9), mat(0xf4f8ff, { roughness: 1 }));
  snow.position.set(-len * 0.32, 73, 0);
  const stack = new THREE.Mesh(new THREE.CylinderGeometry(7, 5, 26, 10), black);
  stack.position.set(len * 0.33, 60, 0);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(5, 8, 6), mat(0x332200, { emissive: 0xffe08a, emissiveIntensity: 2.2 }));
  lamp.position.set(len * 0.44, 40, 0);
  const plow = new THREE.Mesh(new THREE.ConeGeometry(18, 20, 4).rotateZ(-Math.PI / 2), mat(0x8e2b2b));
  plow.position.set(len * 0.47, 12, 0);
  grp.add(boiler, cab, cabRoof, snow, stack, lamp, plow);
  const n = Math.max(3, Math.floor(len / 50));
  for (let k = 0; k < n; k++) for (const side of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 4, 14).rotateX(Math.PI / 2), mat(0x8e2b2b, { metalness: 0.4 }));
    wheel.position.set(-len / 2 + 30 + k * ((len - 60) / (n - 1)), 11, side * TILE * 0.46);
    grp.add(wheel);
  }
  return grp;
}

/** Brick engine shed with a snowy pitched roof and big dark doors. */
function engineShed(w: number, d: number): THREE.Group {
  const grp = new THREE.Group();
  const bw = w - 6, bd = d - 6;
  const body = new THREE.Mesh(new THREE.BoxGeometry(bw, 80, bd), mat(0x6e3a2e, { roughness: 1 }));
  body.position.y = 40;
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(bw + 10, 5, bd / 2 + 12), mat(0xf4f8ff, { roughness: 1 }));
  roofL.position.set(0, 96, -bd / 4);
  roofL.rotation.x = 0.55;
  const roofR = roofL.clone();
  roofR.position.z = bd / 4;
  roofR.rotation.x = -0.55;
  grp.add(body, roofL, roofR);
  for (const dx of [-bw / 4, bw / 4]) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(bw / 3, 60, 2), mat(0x15120f));
    door.position.set(dx, 30, bd / 2 + 1);
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(bw / 6, bw / 6, 2, 16, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), mat(0x15120f));
    arch.position.set(dx, 60, bd / 2 + 1);
    grp.add(door, arch);
  }
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(14, 50, 14), mat(0x5a2d24));
  chimney.position.set(bw / 2 - 20, 110, 0);
  grp.add(chimney);
  return grp;
}

/** Tall signal box on stilts with lit windows and a red signal lamp. */
function signalTower(size: number): THREE.Group {
  const grp = new THREE.Group();
  const s = size - 10;
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(6, 80, 6), mat(0x3a2a20));
    leg.position.set(dx * s * 0.4, 40, dz * s * 0.4);
    grp.add(leg);
  }
  const box = new THREE.Mesh(new THREE.BoxGeometry(s, 50, s), mat(0x2d4a3e, { roughness: 0.9 }));
  box.position.y = 105;
  const band = new THREE.Mesh(new THREE.BoxGeometry(s + 2, 16, s + 2), mat(0x221100, { emissive: 0xffc870, emissiveIntensity: 1.3 }));
  band.position.y = 110;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(s * 0.8, 30, 4), mat(0xf4f8ff, { roughness: 1 }));
  roof.position.y = 145;
  roof.rotation.y = Math.PI / 4;
  const sig = new THREE.Mesh(new THREE.SphereGeometry(5, 8, 6), mat(0x330000, { emissive: 0xff2a2a, emissiveIntensity: 2.5 }));
  sig.position.set(s / 2 + 6, 150, 0);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 70, 4), mat(0x222222));
  mast.position.set(s / 2 + 6, 120, 0);
  grp.add(box, band, roof, mast, sig);
  return grp;
}

function waterTower(r: number): THREE.Group {
  const grp = new THREE.Group();
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 90, 6), mat(0x4a3a2a));
    leg.position.set(dx * r * 0.6, 45, dz * r * 0.6);
    grp.add(leg);
  }
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 50, 18), mat(0x6b4a35));
  tank.position.y = 115;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(r, 24, 18), mat(0xf4f8ff));
  cap.position.y = 152;
  grp.add(tank, cap);
  return grp;
}
