// Character line-up (open the game with ?showcase) for reviewing outfits.
import * as THREE from 'three';
import { CHARACTERS } from './characters';
import { buildCharacter, animateCharacter } from './models';

export function showcase(host: HTMLElement) {
  host.innerHTML = '';
  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  r.setSize(innerWidth, innerHeight);
  r.shadowMap.enabled = true;
  r.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(r.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1d36);
  scene.add(new THREE.HemisphereLight(0xc8d0ff, 0x302838, 1.4));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
  sun.position.set(-200, 400, 300);
  sun.castShadow = true;
  sun.shadow.camera.left = -400; sun.shadow.camera.right = 400; sun.shadow.camera.top = 200; sun.shadow.camera.bottom = -200;
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(600, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2c3050 }));
  floor.receiveShadow = true;
  scene.add(floor);
  const cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 1, 5000);
  const n = CHARACTERS.length;
  const gap = 75;
  cam.position.set(0, 150, 560);
  cam.lookAt(0, 40, 0);
  const models: THREE.Group[] = [];
  const labels = document.createElement('div');
  labels.style.cssText = 'position:fixed;inset:auto 0 24px 0;display:flex;justify-content:center;gap:0;font:600 15px system-ui;color:#fff;text-align:center;pointer-events:none';
  CHARACTERS.forEach((c, i) => {
    const m = buildCharacter(c.id);
    m.position.x = (i - (n - 1) / 2) * gap;
    m.rotation.y = -0.35;
    scene.add(m);
    models.push(m);
  });
  host.appendChild(labels);
  const place = () => {
    labels.innerHTML = '';
    CHARACTERS.forEach((c, i) => {
      const v = new THREE.Vector3((i - (n - 1) / 2) * gap, -10, 0).project(cam);
      const d = document.createElement('div');
      d.style.cssText = `position:fixed;left:${(v.x + 1) / 2 * innerWidth}px;top:${(1 - v.y) / 2 * innerHeight}px;transform:translateX(-50%);width:110px`;
      d.innerHTML = `${c.name}<br><span style="color:${c.role === 'hunter' ? '#ff8f8f' : '#8fd3ff'};font-weight:500;font-size:12px">${c.role}</span>`;
      labels.appendChild(d);
    });
  };
  place();
  const spin = new URLSearchParams(location.search).get('showcase') !== 'still';
  let t = 0;
  const loop = () => {
    requestAnimationFrame(loop);
    t += 1 / 60;
    if (spin) models.forEach(m => { m.rotation.y = -0.35 + Math.sin(t * 0.6) * 0.6; animateCharacter(m, t * 6, 0.5, 0); });
    r.render(scene, cam);
  };
  loop();
}
