// Optional 3D model files (public/models/<id>.glb) that replace the built-in figures.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

interface Loaded { scene: THREE.Group; clips: THREE.AnimationClip[] }
const cache = new Map<string, Loaded>();
let listed: Promise<string[]> | null = null;

function base() { return new URL('models/', document.baseURI).href; }

/** Start loading models for these character ids (only those listed in models.json). */
export function preloadModels(ids: string[]) {
  listed ??= fetch(base() + 'models.json').then(r => (r.ok ? r.json() : [])).catch(() => []);
  void listed.then(avail => {
    for (const id of ids) {
      if (!avail.includes(id) || cache.has(id)) continue;
      new GLTFLoader().load(base() + id + '.glb', gltf => cache.set(id, { scene: gltf.scene, clips: gltf.animations }), undefined, e => console.warn('Model failed to load:', id, e));
    }
  });
}

export interface CustomModel {
  object: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  play(state: 'idle' | 'run' | 'attack'): void;
}

/** A ready-to-use copy of a loaded model, scaled to `height`, or null when none is loaded. */
export function customModel(id: string, height: number): CustomModel | null {
  const src = cache.get(id);
  if (!src) return null;
  const obj = cloneSkinned(src.scene);
  // Own materials per copy, so effects on one character (e.g. a disguise) do not change the others.
  obj.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(x => x.clone()) : m.material.clone(); });
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const k = height / Math.max(1e-6, size.y);
  obj.scale.multiplyScalar(k);
  const box2 = new THREE.Box3().setFromObject(obj);
  const c = box2.getCenter(new THREE.Vector3());
  obj.position.set(-c.x, -box2.min.y, -c.z);
  const wrap = new THREE.Group();
  wrap.add(obj);
  wrap.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const mixer = src.clips.length ? new THREE.AnimationMixer(obj) : null;
  const find = (...names: string[]) => src.clips.find(cl => names.some(n => cl.name.toLowerCase().includes(n)));
  const clips = { idle: find('idle'), run: find('run', 'walk'), attack: find('attack', 'slash', 'punch') };
  let current: THREE.AnimationAction | null = null;
  return {
    object: wrap,
    mixer,
    play(state) {
      if (!mixer) return;
      const clip = clips[state] ?? clips.idle;
      if (!clip) return;
      const action = mixer.clipAction(clip);
      if (action === current) return;
      action.reset().fadeIn(0.15).play();
      current?.fadeOut(0.15);
      current = action;
    },
  };
}
