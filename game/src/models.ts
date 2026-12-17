// Character models built from simple shapes. Each character has its own outfit.
// Units: 1 = 1 game pixel; a survivor is about 51 tall (3 heads), a hunter about 1.35x that.
import * as THREE from 'three';
import { charById } from './characters';

const mat = (color: number | string, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...extra });
const SKIN = 0xf1d3b6;

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  return o;
}

/**
 * Returns a group facing +z with named parts for animation:
 * legL, legR, armL, armR (pivot at the hip/shoulder) and, for hunters, weapon.
 */
export function buildCharacter(charId: string): THREE.Group {
  const def = charById(charId);
  const hunter = def.role === 'hunter';
  const root = new THREE.Group();
  const g = new THREE.Group();
  root.add(g);
  const s = hunter ? 1.35 : 1;
  g.scale.setScalar(s);
  const outfit = mat(def.color);
  const accent = mat(def.accent);
  const dark = mat(0x22222a);
  const skin = mat(hunter ? 0xc9b8a8 : SKIN);

  // Legs and arms on pivots so they can swing.
  const limb = (name: string, x: number, y: number, len: number, r: number, m: THREE.Material) => {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(x, y, 0);
    pivot.add(mesh(new THREE.CapsuleGeometry(r, len, 3, 8), m, 0, -len / 2 - r / 2, 0));
    g.add(pivot);
    return pivot;
  };
  // Proportions: 3 heads tall (head 17 units, whole figure about 51 without hats).
  limb('legL', -4.5, 18, 7.5, 3.4, dark);
  limb('legR', 4.5, 18, 7.5, 3.4, dark);
  const torso = mesh(new THREE.CapsuleGeometry(9.5, 14, 4, 12), outfit, 0, 27, 0);
  g.add(torso);
  const armL = limb('armL', -11.5, 35, 12, 2.8, outfit);
  const armR = limb('armR', 11.5, 35, 12, 2.8, outfit);
  const head = mesh(new THREE.SphereGeometry(8.5, 16, 12), skin, 0, 47, 0);
  g.add(head);
  // Eyes
  for (const ex of [-3, 3]) g.add(mesh(new THREE.SphereGeometry(1.3, 6, 6), mat(0x111111), ex, 48, 7.6));

  switch (def.id) {
    case 'clockmaker': {
      // Tall top hat with a brass band, a clock face on the chest, coat tails, a clock-hand blade.
      g.add(mesh(new THREE.CylinderGeometry(11, 11, 2, 16), dark, 0, 54, 0));
      g.add(mesh(new THREE.CylinderGeometry(7, 7.5, 16, 16), dark, 0, 63, 0));
      g.add(mesh(new THREE.CylinderGeometry(7.6, 7.6, 3, 16), mat(def.accent, { metalness: 0.7, roughness: 0.3 }), 0, 57, 0));
      const face = mesh(new THREE.CylinderGeometry(6, 6, 2, 20).rotateX(Math.PI / 2), mat(0xf3e7c9), 0, 30, 9.5);
      face.add(mesh(new THREE.BoxGeometry(0.8, 4.5, 0.6), mat(0x111111), 0, 1.6, 1.2));
      face.add(mesh(new THREE.BoxGeometry(3.5, 0.8, 0.6), mat(0x111111), 1.4, 0, 1.2));
      g.add(face);
      g.add(mesh(new THREE.TorusGeometry(6, 0.9, 6, 20), mat(def.accent, { metalness: 0.7 }), 0, 30, 10));
      const tails = mesh(new THREE.BoxGeometry(16, 14, 3), outfit, 0, 15, -8);
      tails.rotation.x = 0.2;
      g.add(tails);
      for (const ex of [-3, 3]) g.add(mesh(new THREE.SphereGeometry(1.4, 6, 6), mat(0xffcc33, { emissive: 0xff8800, emissiveIntensity: 1.2 }), ex, 48, 7.8));
      const blade = new THREE.Group();
      blade.name = 'weapon';
      blade.add(mesh(new THREE.BoxGeometry(2.5, 2.5, 38), mat(def.accent, { metalness: 0.8, roughness: 0.25 }), 0, 0, 16));
      blade.add(mesh(new THREE.ConeGeometry(4, 9, 4).rotateX(Math.PI / 2), mat(def.accent, { metalness: 0.8, roughness: 0.25 }), 0, 0, 38));
      blade.position.set(0, -12, 0);
      armR.add(blade);
      break;
    }
    case 'professor': {
      // Graduation cap with tassel, round glasses, long gown, white beard, a long pointer stick.
      g.add(mesh(new THREE.CylinderGeometry(8.6, 8.6, 5, 16), dark, 0, 54, 0));
      const board = mesh(new THREE.BoxGeometry(20, 1.6, 20), dark, 0, 57.5, 0);
      board.rotation.y = Math.PI / 4;
      g.add(board);
      g.add(mesh(new THREE.CylinderGeometry(0.5, 0.5, 9, 4), mat(0xe8c14a), 7, 53, 7));
      for (const ex of [-3.2, 3.2]) g.add(mesh(new THREE.TorusGeometry(2.4, 0.5, 6, 14), mat(0xd9d9d9, { metalness: 0.8 }), ex, 48, 8.2));
      g.add(mesh(new THREE.ConeGeometry(6, 9, 10).rotateX(Math.PI), mat(0xeeeeee), 0, 40, 6));
      g.add(mesh(new THREE.ConeGeometry(14, 22, 14, 1, true), outfit, 0, 13, 0));
      g.add(mesh(new THREE.BoxGeometry(4, 10, 1), accent, 0, 30, 9.4));
      const stick = new THREE.Group();
      stick.name = 'weapon';
      stick.add(mesh(new THREE.CylinderGeometry(0.9, 1.3, 46, 6).rotateX(Math.PI / 2), mat(0x7a5530), 0, 0, 20));
      stick.add(mesh(new THREE.SphereGeometry(1.8, 6, 6), mat(0xffffff), 0, 0, 43));
      stick.position.set(0, -12, 0);
      armR.add(stick);
      break;
    }
    case 'doctor': {
      // White coat, head mirror, red cross armband, medical bag.
      g.add(mesh(new THREE.SphereGeometry(8.8, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), mat(0x4a3428), 0, 48, -0.5));
      const mirror = mesh(new THREE.CylinderGeometry(3, 3, 0.8, 14).rotateX(Math.PI / 2), mat(0xdddddd, { metalness: 0.9, roughness: 0.1 }), 0, 54, 7.5);
      g.add(mirror);
      g.add(mesh(new THREE.TorusGeometry(8.6, 0.6, 4, 20).rotateX(Math.PI / 2), dark, 0, 53, 0));
      g.add(mesh(new THREE.BoxGeometry(16, 10, 3), outfit, 0, 15, 6));
      const band = mesh(new THREE.CylinderGeometry(3.2, 3.2, 3, 8), mat(0xffffff), 0, -6, 0);
      band.add(mesh(new THREE.BoxGeometry(3.4, 1, 1), mat(0xd9534f), 0, 0, 3.1));
      band.add(mesh(new THREE.BoxGeometry(1, 2.6, 1), mat(0xd9534f), 0, 0, 3.1));
      armL.add(band);
      const bag = mesh(new THREE.BoxGeometry(9, 7, 5), mat(0x5a3b24), 0, -19, 2);
      bag.add(mesh(new THREE.BoxGeometry(3, 1, 5.2), mat(0xd9534f), 0, 0, 0));
      armR.add(bag);
      break;
    }
    case 'toymaker': {
      // Yellow apron, goggles, a big wind-up key on the back.
      g.add(mesh(new THREE.SphereGeometry(8.8, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), mat(0x8a5a2b), 0, 48, -0.5));
      g.add(mesh(new THREE.TorusGeometry(8.7, 1.2, 6, 20).rotateX(Math.PI / 2), mat(0x3a3a3a), 0, 51, 0));
      for (const ex of [-3.5, 3.5]) g.add(mesh(new THREE.CylinderGeometry(2.6, 2.6, 2, 10).rotateX(Math.PI / 2), mat(def.accent, { metalness: 0.5 }), ex, 52, 8));
      g.add(mesh(new THREE.BoxGeometry(15, 20, 2), mat(0xc98b3a), 0, 24, 9.6));
      g.add(mesh(new THREE.BoxGeometry(7, 5, 1), mat(0x8a5a2b), 0, 21, 10.8));
      const key = new THREE.Group();
      key.name = 'key';
      key.add(mesh(new THREE.CylinderGeometry(1.2, 1.2, 8, 6).rotateX(Math.PI / 2), mat(0xb8862b, { metalness: 0.8 }), 0, 0, -4));
      key.add(mesh(new THREE.TorusGeometry(4, 1.2, 6, 12), mat(0xb8862b, { metalness: 0.8 }), 5, 0, -8));
      key.add(mesh(new THREE.TorusGeometry(4, 1.2, 6, 12), mat(0xb8862b, { metalness: 0.8 }), -5, 0, -8));
      key.position.set(0, 30, -9);
      g.add(key);
      break;
    }
    case 'magician': {
      // Top hat with a gold band, a long cape with a gold lining, a white bow tie and a wand.
      g.add(mesh(new THREE.CylinderGeometry(10.5, 10.5, 1.6, 16), mat(0x111111), 0, 54, 0));
      g.add(mesh(new THREE.CylinderGeometry(6.5, 7, 13, 16), mat(0x111111), 0, 61, 0));
      g.add(mesh(new THREE.CylinderGeometry(7.1, 7.1, 2.4, 16), accent, 0, 56.5, 0));
      const cape = mesh(new THREE.CylinderGeometry(9, 15, 30, 14, 1, true, Math.PI * 0.6, Math.PI * 1.8), mat(0x1a1030, { side: THREE.DoubleSide }), 0, 24, -1);
      g.add(cape);
      g.add(mesh(new THREE.CylinderGeometry(9.6, 14.6, 28, 14, 1, true, Math.PI * 0.6, Math.PI * 1.8), mat(0x8a1a2a, { side: THREE.DoubleSide }), 0, 24, -0.6));
      g.add(mesh(new THREE.BoxGeometry(6, 2.4, 1.5), mat(0xffffff), 0, 39, 8.5));
      const wand = new THREE.Group();
      wand.add(mesh(new THREE.CylinderGeometry(0.8, 0.8, 14, 6), mat(0x111111), 0, -6, 0));
      wand.add(mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.5, 6), mat(0xffffff), 0, -14, 0));
      wand.position.set(0, -12, 2);
      wand.rotation.x = 0.9;
      armR.add(wand);
      break;
    }
    case 'balloon': {
      // Striped shirt, flat cap, three balloons on strings.
      g.add(mesh(new THREE.CylinderGeometry(9, 9, 4, 14), mat(0x4a4a6a), 0, 54, 0));
      g.add(mesh(new THREE.BoxGeometry(10, 1.4, 6), mat(0x4a4a6a), 0, 52.5, 8));
      for (let i = 0; i < 4; i++) g.add(mesh(new THREE.TorusGeometry(9.7, 1, 4, 18).rotateX(Math.PI / 2), mat(0xffffff), 0, 22 + i * 4.5, 0));
      const bunch = new THREE.Group();
      bunch.name = 'balloons';
      ['#ff6fae', '#ffd54a', '#7fd1ff'].forEach((c, i) => {
        const b = mesh(new THREE.SphereGeometry(6, 12, 10), mat(c, { roughness: 0.35 }), (i - 1) * 7, 34 + (i % 2) * 5, 0);
        b.scale.y = 1.15;
        bunch.add(b);
        const string = mesh(new THREE.CylinderGeometry(0.25, 0.25, 30, 3), mat(0xffffff), (i - 1) * 3.5, 16, 0);
        string.rotation.z = -(i - 1) * 0.22;
        bunch.add(string);
      });
      bunch.position.set(0, -14, 0);
      armL.add(bunch);
      break;
    }
  }
  // Short legs: lower everything so the feet stay on the ground and the figure is 3 heads tall.
  for (const c of g.children) c.position.y -= 4.5;
  root.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; } });
  return root;
}

/** Swing limbs for walking (speed 0..1) and raise the weapon during an attack (0..1). */
export function animateCharacter(model: THREE.Group, phase: number, speed: number, swing: number) {
  const g = model.children[0];
  const amp = 0.7 * speed;
  const legL = g.getObjectByName('legL'), legR = g.getObjectByName('legR');
  const armL = g.getObjectByName('armL'), armR = g.getObjectByName('armR');
  if (legL) legL.rotation.x = Math.sin(phase) * amp;
  if (legR) legR.rotation.x = -Math.sin(phase) * amp;
  if (armL) armL.rotation.x = -Math.sin(phase) * amp * 0.8;
  if (armR) armR.rotation.x = swing > 0 ? -1.4 * swing + (swing >= 1 ? 1.6 : 0) : Math.sin(phase) * amp * 0.8;
  const key = g.getObjectByName('key');
  if (key) key.rotation.z = phase * 0.5;
}
