// 3D view built with three.js. The rules run on a flat floor (x, y); here y becomes the z axis.
import * as THREE from 'three';
import { TILE, MapData, onTrainWall } from './map';
import { Game, Player, canSee, hunterOf, coasterTrack, coasterPoint, seatPoint, Coaster } from './sim';
import { charById } from './characters';
import { buildScenery, Scenery, LOOKS, WALL_H } from './scenery';
import { buildCharacter, animateCharacter } from './models';
import { buildTrain, TrainView } from './train3d';
import { preloadModels, customModel, CustomModel } from './customModels';


export interface ViewCtx {
  g: Game;
  me: Player | undefined;
  pos: (p: Player) => { x: number; y: number; f: number };
  now: number; // server time estimate
}

interface Avatar {
  root: THREE.Group;
  body: THREE.Group;
  label: THREE.Sprite;
  marker: THREE.Sprite;
  shield: THREE.Mesh;
  lastX: number; lastY: number; walkPhase: number; speed: number;
  custom: CustomModel | null;
}

function canvasSprite(text: string, color: string, scale = 1): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const x = c.getContext('2d')!;
  x.font = 'bold 30px system-ui, -apple-system, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,0.75)';
  x.strokeText(text, 128, 32);
  x.fillStyle = color; x.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(120 * scale, 30 * scale, 1);
  sp.renderOrder = 10;
  return sp;
}

function dotSprite(color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  x.fillStyle = color; x.strokeStyle = '#000'; x.lineWidth = 6;
  x.beginPath(); x.moveTo(32, 58); x.lineTo(10, 18); x.lineTo(54, 18); x.closePath(); x.fill(); x.stroke();
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  sp.scale.set(22, 22, 1);
  sp.renderOrder = 11;
  return sp;
}

const mat = (color: number | string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...extra });

export class Renderer3D {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 10, 5000);
  private sun: THREE.DirectionalLight;
  private scenery!: Scenery;
  private map: MapData;
  private avatars = new Map<number, Avatar>();
  /** Character ids currently drawn with a model file (read by browser tests). */
  /** Whether a player's figure is drawn on this screen (read by browser tests). */
  isDrawn(id: number): boolean { const a = this.avatars.get(id); return !!a && a.root.visible && a.body.visible; }
  customIds(): string[] { return [...this.avatars.entries()].filter(([, a]) => a.custom).map(([id]) => this.players.find(p => p.id === id)?.char ?? '?'); }
  private pallets: THREE.Group[] = [];
  private radios: { root: THREE.Group; fill: THREE.Mesh; bar: THREE.Group; light: THREE.Mesh }[] = [];
  private cages: { root: THREE.Group; balloon: THREE.Mesh; bar: THREE.Group; fill: THREE.Mesh; sandbag: THREE.Mesh }[] = [];
  private gates: { doors: THREE.Mesh[]; lamp: THREE.Mesh; bar: THREE.Group; fill: THREE.Mesh }[] = [];
  private hatch: THREE.Mesh;
  private clockPool: THREE.Group[] = [];
  private robotPool: THREE.Group[] = [];
  private pingPool: THREE.Mesh[] = [];
  private fxPool: { m: THREE.Mesh; t: number; dur: number; grow: number }[] = [];
  private seenEvents = new Set<number>();
  private feet: THREE.InstancedMesh;
  private footprints: { x: number; z: number; a: number; t: number }[] = [];
  private lastFoot = new Map<number, { x: number; y: number }>();
  private camTarget = new THREE.Vector3();
  /** Roller coaster car and the track position it is drawn at (smoothed between snapshots). */
  private coasterCar: THREE.Group | null = null;
  private coasterShown = -1;
  /** The abandoned train (Snowy Train Yard), or null. */
  private train: TrainView | null = null;
  /** Read by browser tests. */
  trainDebug() { return this.train?.debug() ?? []; }
  private raycaster = new THREE.Raycaster();
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  zoom = 1;
  onEvent: (kind: string, x: number, y: number, who: number) => void = () => {};

  constructor(host: HTMLElement, map: MapData, private players: { id: number; char: string }[] = []) {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'view3d';
    host.appendChild(this.canvas);

    const look = LOOKS[map.theme];
    this.scene.background = new THREE.Color(look.sky);
    this.scene.fog = new THREE.Fog(look.sky, look.fogNear, look.fogFar);
    this.scene.add(new THREE.HemisphereLight(look.hemiSky, look.hemiGround, look.hemi));
    this.sun = new THREE.DirectionalLight(look.sun, look.sunI);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -900; sc.right = 900; sc.top = 900; sc.bottom = -900; sc.near = 10; sc.far = 3000;
    this.sun.shadow.bias = -0.0015;
    this.scene.add(this.sun, this.sun.target);

    this.buildStatic();
    preloadModels([...new Set(this.players.map(p => p.char))]);
    this.hatch = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 2, 24), mat(0x111111, { emissive: 0x7a3cff, emissiveIntensity: 0.9 }));
    this.hatch.visible = false;
    this.scene.add(this.hatch);
    this.feet = new THREE.InstancedMesh(new THREE.CircleGeometry(5, 8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.85, depthWrite: false }), 400);
    this.feet.count = 0;
    this.feet.frustumCulled = false;
    this.feet.renderOrder = 2;
    this.scene.add(this.feet);
    this.resize();
  }

  // ---------- static map ----------
  /** Height of the coaster track: low at the stations, a hump in between. */
  private trackY(pos: number): number {
    const { start, seg, total } = coasterTrack(this.map);
    let d = ((pos % total) + total) % total;
    let i = 0;
    while (i < seg.length - 1 && d >= start[i + 1]) i++;
    const k = seg[i] ? (d - start[i]) / seg[i] : 0;
    return 14 + Math.sin(k * Math.PI) * Math.min(170, seg[i] * 0.08);
  }

  private buildCoaster() {
    const m = this.map;
    if (m.coaster.length < 2) return;
    const { total } = coasterTrack(m);
    const rail = mat(0xc8423f, { metalness: 0.4, roughness: 0.5 });
    const steel = mat(0x3a3350, { metalness: 0.5 });
    const step = 24;
    const up = new THREE.Vector3(0, 1, 0);
    for (let d = 0; d < total; d += step) {
      const a = coasterPoint(m, d), b = coasterPoint(m, Math.min(total, d + step));
      const ya = this.trackY(d), yb = this.trackY(Math.min(total - 0.01, d + step));
      const A = new THREE.Vector3(a.x, ya, a.y), B = new THREE.Vector3(b.x, yb, b.y);
      const dir = B.clone().sub(A);
      const len = dir.length();
      if (len < 1) continue;
      const side = new THREE.Vector3().crossVectors(dir, up).normalize().multiplyScalar(9);
      for (const sg of [1, -1]) {
        const r = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, len + 1, 5), rail);
        r.position.copy(A.clone().add(B).multiplyScalar(0.5).add(side.clone().multiplyScalar(sg)));
        r.quaternion.setFromUnitVectors(up, dir.clone().normalize());
        this.scene.add(r);
      }
      const tie = new THREE.Mesh(new THREE.BoxGeometry(22, 2, 4), steel);
      tie.position.copy(A);
      tie.rotation.y = -Math.atan2(dir.z, dir.x) + Math.PI / 2;
      this.scene.add(tie);
      if (Math.round(d / step) % 4 === 0 && ya > 24) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 3.5, ya, 6), steel);
        post.position.set(a.x, ya / 2, a.y);
        post.castShadow = true;
        this.scene.add(post);
      }
    }
    // Stations: a striped canopy over a low platform.
    for (const st of m.coaster) {
      const grp = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(70, 4, 70), mat(0x5a3b2a));
      deck.position.y = 2; deck.receiveShadow = true;
      grp.add(deck);
      for (const [dx, dz] of [[-30, -30], [30, -30], [-30, 30], [30, 30]]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 70, 6), mat(0xe8d9b0, { metalness: 0.4 }));
        post.position.set(dx, 35, dz);
        grp.add(post);
      }
      // An open frame on top (no roof, so the car stays visible from above) with a pennant.
      const roof = new THREE.Group();
      for (const [w, d, x, z] of [[64, 4, 0, -30], [64, 4, 0, 30], [4, 64, -30, 0], [4, 64, 30, 0]] as const) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(w, 5, d), mat(0xf2c94c, { metalness: 0.3 }));
        beam.position.set(x, 72, z);
        roof.add(beam);
      }
      const flag = new THREE.Mesh(new THREE.ConeGeometry(6, 20, 4).rotateZ(-Math.PI / 2), mat(0xc8423f));
      flag.position.set(-20, 92, -30);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 26, 4), mat(0x333333));
      pole.position.set(-30, 86, -30);
      roof.add(flag, pole);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 6), mat(0x332200, { emissive: 0xffc870, emissiveIntensity: 2 }));
      lamp.position.set(30, 66, 30);
      grp.add(roof, lamp);
      grp.position.set(st.x, 0, st.y);
      grp.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      this.scene.add(grp);
    }
    // The car: four seats in two rows.
    const car = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(52, 12, 34), mat(0x7b1f3a, { metalness: 0.3, roughness: 0.5 }));
    body.position.y = 8;
    const nose = new THREE.Mesh(new THREE.ConeGeometry(17, 18, 4).rotateZ(-Math.PI / 2), mat(0xf2c94c, { metalness: 0.4 }));
    nose.position.set(33, 8, 0); nose.rotation.x = Math.PI / 4;
    car.add(body, nose);
    for (const sx of [12, -12]) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(4, 14, 32), mat(0x2b1020));
      back.position.set(sx - 9, 18, 0);
      car.add(back);
    }
    car.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.scene.add(car);
    this.coasterCar = car;
  }

  /** Move the car (and its riders' drawn positions) towards the latest known track position. */
  private updateCoaster(c: Coaster | null, dt: number) {
    if (!c || !this.coasterCar) return;
    const { total } = coasterTrack(this.map);
    if (this.coasterShown < 0) this.coasterShown = c.pos;
    let diff = ((c.pos - this.coasterShown) % total + total) % total;
    if (diff > total / 2) diff -= total;
    this.coasterShown = Math.abs(diff) > 400 ? c.pos : this.coasterShown + diff * Math.min(1, dt * 10);
    const p = coasterPoint(this.map, this.coasterShown);
    const y = this.trackY(this.coasterShown);
    const yAhead = this.trackY(this.coasterShown + 10);
    this.coasterCar.position.set(p.x, y, p.y);
    this.coasterCar.rotation.set(0, -p.f, Math.atan2(yAhead - y, 10));
  }

  /** Where a rider is drawn: their seat on the drawn car, raised to the track. */
  private riderPos(c: Coaster, seat: number): { x: number; y: number; h: number } {
    const sp = seatPoint(this.map, { ...c, pos: this.coasterShown }, seat);
    return { x: sp.x, y: sp.y, h: this.trackY(this.coasterShown) + 10 };
  }

  private buildStatic() {
    this.buildCoaster();
    const m = this.map;
    this.scenery = buildScenery(this.scene, m);
    if (m.train.length) this.train = buildTrain(this.scene, m);
    const windows: [number, number, string][] = [];
    // Train windows are part of the carriage model (train3d.ts).
    for (const w of m.windows) if (!onTrainWall(m, w.tx, w.ty)) windows.push([w.tx, w.ty, w.axis]);
    // Windows: low sill + top beam + frame posts.
    const sill = mat(0x6b4a2f), glassFrame = mat(0x3b2a1e);
    for (const [tx, ty, axis] of windows) {
      const g = new THREE.Group();
      const along = axis === 'y'; // wall runs along x
      const sx = along ? TILE : 10, sz = along ? 10 : TILE;
      const wallCol = m.theme === 'carnival' ? 0xefe2c4 : m.theme === 'train' ? 0x6b2b2b : 0x8c7f72;
      const low = new THREE.Mesh(new THREE.BoxGeometry(TILE, 26, TILE), mat(wallCol));
      low.position.y = 13;
      const top = new THREE.Mesh(new THREE.BoxGeometry(TILE, 14, TILE), mat(wallCol));
      top.position.y = WALL_H - 7;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(sx, 4, sz), sill);
      bar.position.y = 28;
      const post = new THREE.Mesh(new THREE.BoxGeometry(along ? 4 : 6, WALL_H - 40, along ? 6 : 4), glassFrame);
      post.position.y = 26 + (WALL_H - 40) / 2;
      g.add(low, top, bar, post);
      g.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      g.position.set((tx + 0.5) * TILE, 0, (ty + 0.5) * TILE);
      this.scene.add(g);
    }

    // Pallets (state changes at runtime).
    for (const p of m.pallets) {
      const g = new THREE.Group();
      const plank = new THREE.Mesh(new THREE.BoxGeometry(TILE * 1.05, 8, 26), mat(0xa0743f));
      for (let i = -1; i <= 1; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(4, 10, 26), mat(0x7a5530));
        slat.position.x = i * 14;
        plank.add(slat);
      }
      plank.castShadow = true;
      g.add(plank);
      g.position.set(p.x, 0, p.y);
      // Rotate so the plank spans the gap (gap's movement axis is p.axis).
      g.rotation.y = p.axis === 'y' ? 0 : Math.PI / 2;
      this.scene.add(g);
      this.pallets.push(g);
    }

    // Radios.
    for (const r of m.radios) {
      const root = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(30, 34, 22), mat(0x6e4b33));
      body.position.y = 17; body.castShadow = true;
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 3, 14).rotateX(Math.PI / 2), mat(0xe8d9b0));
      dial.position.set(-6, 20, 11.5);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 40, 5), mat(0x999999, { metalness: 0.6 }));
      ant.position.set(9, 50, 0); ant.rotation.z = -0.25;
      const light = new THREE.Mesh(new THREE.SphereGeometry(3.5, 8, 6), mat(0x330000, { emissive: 0xff3322, emissiveIntensity: 0.6 }));
      light.position.set(8, 30, 11.5);
      root.add(body, dial, ant, light);
      const { bar, fill } = this.progressBar(0x6fd36f);
      bar.position.y = 74;
      root.add(bar);
      root.position.set(r.x, 0, r.y);
      this.scene.add(root);
      this.radios.push({ root, fill, bar, light });
    }

    // Cages with a balloon that lifts them away.
    for (const c of m.cages) {
      const root = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(20, 22, 6, 16), mat(0x4a4a55));
      base.position.y = 3; base.receiveShadow = true;
      root.add(base);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 60, 5), mat(0x9a9aa8, { metalness: 0.5 }));
        bar.position.set(Math.cos(a) * 19, 33, Math.sin(a) * 19);
        bar.castShadow = true;
        root.add(bar);
      }
      const roof = new THREE.Mesh(new THREE.ConeGeometry(23, 14, 16), mat(0x4a4a55));
      roof.position.y = 69;
      const balloon = new THREE.Mesh(new THREE.SphereGeometry(22, 16, 12), mat(0xd94848, { roughness: 0.4 }));
      balloon.position.y = 120; balloon.scale.y = 1.15; balloon.visible = false;
      // Sandbag tied on by the Balloon Seller.
      const sandbag = new THREE.Mesh(new THREE.SphereGeometry(9, 10, 8), mat(0x8a6a40, { roughness: 1 }));
      sandbag.scale.set(1, 1.2, 1);
      sandbag.position.set(0, 82, 0);
      sandbag.visible = false;
      root.add(roof, balloon, sandbag);
      const { bar, fill } = this.progressBar(0xff5544);
      bar.position.y = 96; bar.visible = false;
      root.add(bar);
      root.position.set(c.x, 0, c.y);
      this.scene.add(root);
      this.cages.push({ root, balloon, bar, fill, sandbag });
    }

    // Exit gates.
    for (const gd of m.gates) {
      const doors: THREE.Mesh[] = [];
      for (const t of gd.tiles) {
        const d = new THREE.Mesh(new THREE.BoxGeometry(TILE * 0.6, WALL_H + 10, TILE), mat(0x3b3f52, { metalness: 0.4 }));
        d.position.set(t.x, (WALL_H + 10) / 2, t.y);
        d.castShadow = true;
        this.scene.add(d);
        doors.push(d);
      }
      const post = new THREE.Mesh(new THREE.BoxGeometry(10, 46, 10), mat(0x555555));
      post.position.set(gd.lever.x, 23, gd.lever.y);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(6, 10, 8), mat(0x222222, { emissive: 0x000000 }));
      lamp.position.set(gd.lever.x, 52, gd.lever.y);
      this.scene.add(post, lamp);
      const { bar, fill } = this.progressBar(0xffd54a);
      bar.position.set(gd.lever.x, 74, gd.lever.y);
      this.scene.add(bar);
      this.gates.push({ doors, lamp, bar, fill });
    }
  }

  private progressBar(color: number) {
    const bar = new THREE.Group();
    const bg = new THREE.Mesh(new THREE.BoxGeometry(44, 5, 5), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    const fill = new THREE.Mesh(new THREE.BoxGeometry(44, 6, 6), new THREE.MeshBasicMaterial({ color }));
    fill.geometry.translate(22, 0, 0);
    fill.position.x = -22;
    bar.add(bg, fill);
    return { bar, fill };
  }

  // ---------- avatars ----------
  private avatar(p: Player): Avatar {
    let a = this.avatars.get(p.id);
    if (a) return a;
    const def = charById(p.char);
    const root = new THREE.Group();
    const body = new THREE.Group();
    const hunter = p.role === 'hunter';
    const s = hunter ? 1.35 : 1;
    body.add(buildCharacter(def.id));
    body.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    const shield = new THREE.Mesh(new THREE.SphereGeometry(26, 16, 10), new THREE.MeshBasicMaterial({ color: 0x9ad7ff, transparent: true, opacity: 0.18, depthWrite: false }));
    shield.position.y = 26; shield.visible = false;
    const label = canvasSprite(p.name, hunter ? '#ff9a9a' : '#ffffff', 0.8);
    label.position.y = hunter ? 88 : 66;
    const marker = dotSprite(hunter ? '#ff4a4a' : '#7fd1ff');
    marker.position.y = hunter ? 106 : 84;
    // Silhouette that only shows where walls or props hide the character.
    const ghostMat = new THREE.MeshBasicMaterial({ color: hunter ? 0xff5a5a : 0x9fe0ff, transparent: true, opacity: 0.45, depthWrite: false, depthFunc: THREE.GreaterDepth });
    const ghost = new THREE.Group();
    const gb = new THREE.Mesh(new THREE.CapsuleGeometry(11 * s, 16 * s, 4, 8), ghostMat);
    gb.position.y = 18 * s;
    const gh = new THREE.Mesh(new THREE.SphereGeometry(9 * s, 10, 8), ghostMat);
    gh.position.y = 39 * s;
    ghost.add(gb, gh);
    // Slightly larger than the body, so the body itself never counts as "in front of" it.
    ghost.scale.setScalar(1.2);
    ghost.position.y = -4 * s;
    ghost.renderOrder = 3;
    body.add(ghost);
    root.add(body, shield, label, marker);
    this.scene.add(root);
    a = { root, body, label, marker, shield, lastX: p.x, lastY: p.y, walkPhase: 0, speed: 0, custom: null };
    this.avatars.set(p.id, a);
    return a;
  }

  // ---------- per-frame ----------
  render(v: ViewCtx, dt: number) {
    const { g, me } = v;
    const hunter = hunterOf(g);
    const iAmHunter = me?.role === 'hunter';
    const t = performance.now() / 1000;

    // Pallets
    g.pallets.forEach((p, i) => {
      const grp = this.pallets[i];
      const plank = grp.children[0];
      grp.visible = p.state !== 'broken';
      if (p.state === 'up') {
        // Standing upright, leaning at one side of the gap.
        plank.rotation.set(0, 0, 0);
        plank.rotation.x = -Math.PI / 2 + 0.25;
        plank.position.set(0, TILE * 0.5, TILE * 0.45);
      } else {
        plank.rotation.set(0, 0, 0);
        plank.position.set(0, 10, 0);
      }
    });
    // Radios
    g.radios.forEach((r, i) => {
      const o = this.radios[i];
      o.fill.scale.x = Math.max(0.001, Math.min(1, r.prog));
      (o.fill.material as THREE.MeshBasicMaterial).color.setHex(r.quiz ? 0xff9a3d : 0x6fd36f);
      o.bar.visible = !r.done && r.prog > 0 && !iAmHunter;
      o.bar.quaternion.copy(this.camera.quaternion);
      const lm = o.light.material as THREE.MeshStandardMaterial;
      lm.emissive.setHex(r.done ? 0x44ff66 : 0xff3322);
      lm.emissiveIntensity = r.done ? 1.4 : 0.4 + 0.4 * Math.sin(t * 6 + i);
      o.root.rotation.z = !r.done && g.players.some(p => p.act?.kind === 'decode' && p.act.target === r.id) ? Math.sin(t * 40) * 0.01 : 0;
    });
    // Cages
    g.cages.forEach((c, i) => {
      const o = this.cages[i];
      const occ = c.occ >= 0 ? g.players.find(p => p.id === c.occ) : undefined;
      o.balloon.visible = !!occ;
      o.bar.visible = !!occ;
      o.sandbag.visible = c.ballast || (!!occ && occ.ballastT > 0);
      if (occ) {
        o.fill.scale.x = Math.max(0.001, Math.min(1, occ.cageProg));
        o.bar.quaternion.copy(this.camera.quaternion);
        o.balloon.position.y = 110 + occ.cageProg * 30 + Math.sin(t * 2) * 3;
      }
      o.root.position.y = 0;
    });
    // Gates
    g.gates.forEach((gt, i) => {
      const o = this.gates[i];
      for (const d of o.doors) d.position.y = gt.open ? -WALL_H : (WALL_H + 10) / 2 - gt.prog * 6;
      const lm = o.lamp.material as THREE.MeshStandardMaterial;
      lm.emissive.setHex(gt.open ? 0x44ff66 : g.powered ? 0xffcc33 : 0x000000);
      lm.emissiveIntensity = g.powered ? 1.3 : 0;
      o.bar.visible = g.powered && !gt.open && gt.prog > 0;
      o.fill.scale.x = Math.max(0.001, gt.prog);
      o.bar.quaternion.copy(this.camera.quaternion);
    });
    // Train: cut away the carriage you are in; doors, shutters and red lamps follow the lockdown.
    this.train?.update(g.train, me ? v.pos(me) : null, t, dt);
    // Hatch
    this.hatch.visible = !!g.hatch;
    if (g.hatch) { this.hatch.position.set(g.hatch.x, 1, g.hatch.y); (this.hatch.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.6 + 0.4 * Math.sin(t * 4); }
    // Clocks
    this.syncPool(this.clockPool, g.clocks.length, () => {
      const grp = new THREE.Group();
      const face = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 4, 20).rotateX(Math.PI / 2), mat(0xf3e7c9));
      face.position.y = 44;
      const frame = new THREE.Mesh(new THREE.TorusGeometry(13, 2, 6, 20), mat(0xb8862b, { metalness: 0.6 }));
      frame.position.y = 44;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(2, 3, 44, 6), mat(0x3b2a1e));
      pole.position.y = 22;
      const hand = new THREE.Mesh(new THREE.BoxGeometry(2, 11, 1), mat(0x111111));
      hand.geometry.translate(0, 5, 0);
      hand.position.set(0, 44, 2.6);
      hand.name = 'hand';
      grp.add(face, frame, pole, hand);
      return grp;
    });
    g.clocks.forEach((c, i) => {
      const grp = this.clockPool[i];
      grp.position.set(c.x, 0, c.y);
      grp.quaternion.copy(this.camera.quaternion);
      grp.rotation.x = 0; grp.rotation.z = 0;
      grp.getObjectByName('hand')!.rotation.z = -t * 3;
    });
    // Robots
    this.syncPool(this.robotPool, g.robots.length, () => {
      const grp = new THREE.Group();
      const b = new THREE.Mesh(new THREE.BoxGeometry(16, 16, 16), mat(0x3d7cc9, { metalness: 0.5 }));
      b.position.y = 12;
      const k = new THREE.Mesh(new THREE.TorusGeometry(5, 1.5, 6, 10), mat(0xf0c05a));
      k.position.set(0, 14, -9);
      k.name = 'key';
      grp.add(b, k);
      grp.traverse(o => { o.castShadow = true; });
      return grp;
    });
    g.robots.forEach((r, i) => {
      const grp = this.robotPool[i];
      grp.position.set(r.x, Math.abs(Math.sin(t * 10)) * 3, r.y);
      grp.getObjectByName('key')!.rotation.z = t * 8;
    });

    this.updateCoaster(g.coaster, dt);
    // Players
    const alive = new Set<number>();
    for (const p of g.players) {
      const a = this.avatar(p);
      alive.add(p.id);
      const rider = p.ride >= 0 && g.coaster ? this.riderPos(g.coaster, p.ride) : null;
      const pos = rider ? { x: rider.x, y: rider.y, f: coasterPoint(this.map, this.coasterShown).f } : v.pos(p);
      if (rider) { a.lastX = pos.x; a.lastY = pos.y; }
      const gone = p.state === 'eliminated' || p.state === 'escaped';
      const visible = !gone && (!me || canSee(g, me, p));
      a.root.visible = visible;
      if (!visible) continue;
      a.root.position.set(pos.x, 0, pos.y);
      a.body.rotation.set(0, Math.PI / 2 - pos.f, 0);
      // Walk cycle
      const moved = Math.hypot(pos.x - a.lastX, pos.y - a.lastY);
      a.lastX = pos.x; a.lastY = pos.y;
      a.walkPhase += moved * 0.16;
      const speed = Math.min(1, moved / Math.max(0.001, dt) / 170);
      a.speed += (speed - a.speed) * Math.min(1, dt * 12);
      const swing = p.act?.kind === 'windup' ? Math.min(1, p.act.t / p.act.dur) : p.act?.kind === 'wipe' || p.act?.kind === 'miss' ? 1 : 0;
      // A model file, once loaded, replaces the built-in figure.
      if (!a.custom) {
        const cm = customModel(p.char, p.role === 'hunter' ? 70 : 52);
        if (cm) { a.body.remove(a.body.children[0]); a.body.add(cm.object); a.custom = cm; }
      }
      if (a.custom) {
        a.custom.play(swing > 0 ? 'attack' : a.speed > 0.15 ? 'run' : 'idle');
        a.custom.mixer?.update(dt);
      } else animateCharacter(a.body.children[0] as THREE.Group, a.walkPhase, a.speed, swing);
      a.body.position.y = a.speed > 0.1 ? Math.abs(Math.sin(a.walkPhase)) * 1.5 : 0;
      // Poses
      if (p.state === 'downed') { a.body.rotation.x = 0; a.body.rotation.z = Math.PI / 2 - 0.15; a.body.position.y = 8; }
      else if (p.state === 'carried') { a.root.position.y = 58; a.body.rotation.z = Math.PI / 2; a.body.position.set(0, 0, 0); }
      else if (p.state === 'caged') { a.body.position.y = 6 + Math.sin(t * 3) * 1; }
      else a.body.rotation.z = 0;
      if (p.state !== 'carried') a.body.position.x = 0;
      if (p.act?.kind === 'vault' || p.act?.kind === 'palletVault') {
        const k = Math.min(1, p.act.t / p.act.dur);
        a.body.position.y = Math.sin(k * Math.PI) * 26;
      }
      if (p.act?.kind === 'stun') a.body.rotation.z = Math.sin(t * 12) * 0.15;
      if (rider) { a.root.position.y = rider.h; a.body.position.y = 0; }
      // Vanish: the hunter sees nothing; the Magician and teammates see a faint, see-through figure.
      const vanished = p.vanishT > 0;
      a.body.visible = !vanished || !iAmHunter;
      a.body.traverse(o => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m?.isMeshStandardMaterial && m.transparent !== vanished) { m.transparent = vanished; m.opacity = vanished ? 0.25 : 1; m.needsUpdate = true; }
      });
      a.label.visible = !(vanished && iAmHunter);
      a.marker.visible = !!me && p.id !== me.id && p.role === me.role && !(vanished && iAmHunter);
      a.shield.visible = p.invulnT > 0 && p.state === 'free';
    }
    for (const [id, a] of this.avatars) if (!alive.has(id)) { this.scene.remove(a.root); this.avatars.delete(id); }

    // Footprints (hunter only): survivors who run leave marks for 3 seconds.
    if (iAmHunter) {
      for (const p of g.players) {
        if (p.role !== 'survivor' || p.state !== 'free') { this.lastFoot.delete(p.id); continue; }
        const pos = v.pos(p);
        const last = this.lastFoot.get(p.id);
        if (!last) { this.lastFoot.set(p.id, { x: pos.x, y: pos.y }); continue; }
        if (Math.hypot(pos.x - last.x, pos.y - last.y) > 26) {
          if (p.running && p.vanishT <= 0) this.footprints.push({ x: pos.x, z: pos.y, a: Math.atan2(pos.y - last.y, pos.x - last.x), t: 3 });
          this.lastFoot.set(p.id, { x: pos.x, y: pos.y });
        }
      }
    }
    for (const f of this.footprints) f.t -= dt;
    this.footprints = this.footprints.filter(f => f.t > 0).slice(-400);
    const dummy = new THREE.Object3D();
    this.footprints.forEach((f, i) => {
      const s = Math.max(0.2, f.t / 3);
      dummy.position.set(f.x + Math.cos(f.a + Math.PI / 2) * (i % 2 ? 5 : -5), 0.6, f.z + Math.sin(f.a + Math.PI / 2) * (i % 2 ? 5 : -5));
      dummy.scale.set(s, 1, s * 1.4);
      dummy.rotation.set(0, -f.a, 0);
      dummy.updateMatrix();
      this.feet.setMatrixAt(i, dummy.matrix);
    });
    this.feet.count = this.footprints.length;
    this.feet.instanceMatrix.needsUpdate = true;

    // Pings (rings on the ground that show through walls).
    const myPings = g.pings.filter(pg => pg.to === 'all' || (pg.to === 'hunter') === iAmHunter);
    this.syncPool(this.pingPool, myPings.length, () => {
      const m = new THREE.Mesh(new THREE.RingGeometry(18, 24, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false }));
      m.renderOrder = 5;
      return m;
    });
    myPings.forEach((pg, i) => {
      const m = this.pingPool[i];
      const k = (t * 1.2 + pg.id * 0.37) % 1;
      m.position.set(pg.x, 2, pg.y);
      m.scale.setScalar(1 + k * 2.2);
      const mm = m.material as THREE.MeshBasicMaterial;
      mm.color.setHex(PING_COLORS[pg.kind] ?? 0xffffff);
      mm.opacity = (1 - k) * 0.9;
    });

    // One-shot effects from game events.
    for (const e of g.events) {
      if (this.seenEvents.has(e.id)) continue;
      this.seenEvents.add(e.id);
      if (v.now - e.time > 1) continue;
      this.onEvent(e.kind, e.x, e.y, e.who);
      const color = FX_COLORS[e.kind];
      if (color === undefined) continue;
      if (iAmHunter === false && e.kind === 'swing' && hunter && me && !canSee(g, me, hunter)) continue;
      this.burst(e.x, e.y, color);
    }
    if (this.seenEvents.size > 500) this.seenEvents = new Set([...this.seenEvents].slice(-200));
    for (const f of this.fxPool) {
      if (f.t >= f.dur) { f.m.visible = false; continue; }
      f.t += dt;
      const k = f.t / f.dur;
      f.m.scale.setScalar(1 + k * f.grow);
      (f.m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    }

    // Camera follows the local player.
    const meRider = me && me.ride >= 0 && g.coaster ? this.riderPos(g.coaster, me.ride) : null;
    const focus = meRider ? { x: meRider.x, y: meRider.y, f: 0 } : me ? v.pos(me) : { x: (this.map.w * TILE) / 2, y: (this.map.h * TILE) / 2, f: 0 };
    const target = new THREE.Vector3(focus.x, 0, focus.y);
    if (this.camTarget.lengthSq() === 0 || this.camTarget.distanceTo(target) > 400) this.camTarget.copy(target);
    else this.camTarget.lerp(target, 1 - Math.exp(-dt * 10));
    const dist = 760 / this.zoom;
    this.camera.position.set(this.camTarget.x, dist * 0.88, this.camTarget.z + dist * 0.47);
    this.camera.lookAt(this.camTarget.x, 0, this.camTarget.z - 20);
    this.sun.position.set(this.camTarget.x - 400, 900, this.camTarget.z + 250);
    this.sun.target.position.copy(this.camTarget);
    this.scenery.update(t, dt, this.camTarget);
    this.renderer.render(this.scene, this.camera);
  }

  private burst(x: number, y: number, color: number) {
    let f = this.fxPool.find(o => o.t >= o.dur);
    if (!f) {
      const m = new THREE.Mesh(new THREE.RingGeometry(10, 16, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false }));
      m.renderOrder = 6;
      this.scene.add(m);
      f = { m, t: 0, dur: 0.5, grow: 3 };
      this.fxPool.push(f);
    }
    f.t = 0;
    f.m.visible = true;
    f.m.position.set(x, 30, y);
    (f.m.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  private syncPool<T extends THREE.Object3D>(pool: T[], n: number, make: () => T) {
    while (pool.length < n) { const o = make(); this.scene.add(o); pool.push(o); }
    pool.forEach((o, i) => { o.visible = i < n; });
  }

  /** World (game) coordinates under a screen point. */
  aimWorld(clientX: number, clientY: number): { x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.ground, hit) ? { x: hit.x, y: hit.z } : null;
  }

  /** Screen position of a world point (for HUD bubbles). */
  toScreen(x: number, y: number, h = 0): { x: number; y: number } {
    const v = new THREE.Vector3(x, h, y).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }

  resize() {
    const p = this.canvas.parentElement;
    if (!p) return;
    const w = p.clientWidth || window.innerWidth, h = p.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.renderer.dispose();
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mm = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mm)) mm.forEach(x => x.dispose()); else mm?.dispose?.();
    });
    this.canvas.remove();
  }
}

const PING_COLORS: Record<string, number> = {
  noise: 0xff4a4a, radio: 0x6fd36f, gate: 0xffd54a, gateOpen: 0x6fffb0, caged: 0xff8a3d, eliminated: 0xff4a4a,
  hatch: 0xb38cff, chime: 0xe8b04a,
};
const FX_COLORS: Record<string, number> = {
  hit: 0xff3344, down: 0xff0000, palletStun: 0xffe14a, swing: 0xcccccc, swingHit: 0xff6666, block: 0x9ad7ff,
  quiz: 0xe9e2c8, healed: 0x6fffb0, rescued: 0x6fffb0, struggleFree: 0xffffff, teleport: 0xe8b04a, robotBroken: 0x3d7cc9, pallet: 0xa0743f,
};
