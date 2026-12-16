// Keyboard and mouse controls. Writes into the session's Input object.
import { Input } from './sim';

export interface ControlHooks {
  input: () => Input;
  role: () => 'hunter' | 'survivor' | null;
  carried: () => boolean;
  /** Needle position (0..1) of the active calibration check, or null when none is showing. */
  calibValue: () => { id: number; v: number } | null;
  aimWorld: (clientX: number, clientY: number) => { x: number; y: number } | null;
}

const MOVE: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

export class Controls {
  private held = new Set<string>();
  private mouse = { x: 0, y: 0, has: false };
  private off: (() => void)[] = [];

  constructor(private hooks: ControlHooks, surface: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(t, fn as any);
      this.off.push(() => window.removeEventListener(t, fn as any));
    };
    on('keydown', e => this.key(e, true));
    on('keyup', e => this.key(e, false));
    on('blur', () => { this.held.clear(); this.sync(); });
    const mm = (e: MouseEvent) => { this.mouse = { x: e.clientX, y: e.clientY, has: true }; };
    const md = (e: MouseEvent) => {
      if (e.button !== 0) return;
      this.mouse = { x: e.clientX, y: e.clientY, has: true };
      this.primary();
    };
    surface.addEventListener('mousemove', mm);
    surface.addEventListener('mousedown', md);
    this.off.push(() => { surface.removeEventListener('mousemove', mm); surface.removeEventListener('mousedown', md); });
  }

  private typing(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
  }

  private key(e: KeyboardEvent, down: boolean) {
    if (this.typing(e)) return;
    const c = e.code;
    const inp = this.hooks.input();
    if (down && (c in MOVE || c === 'Space')) e.preventDefault();
    if (down && !e.repeat) {
      if (this.hooks.carried() && (c === 'Space' || c === 'KeyA' || c === 'KeyD' || c === 'ArrowLeft' || c === 'ArrowRight')) inp.nMash++;
      if (c === 'KeyE') inp.nInteract++;
      if (c === 'Space') this.primary();
      if (c === 'KeyQ') { this.aim(); inp.nQ++; }
      if (c === 'KeyF') { this.aim(); inp.nF++; }
    }
    if (down) this.held.add(c); else this.held.delete(c);
    this.sync();
  }

  /** Space or left click: attack as hunter, hit the calibration check as survivor. */
  private primary() {
    const inp = this.hooks.input();
    if (this.hooks.role() === 'hunter') { inp.nAttack++; return; }
    const c = this.hooks.calibValue();
    if (c) inp.calib = c;
  }

  private aim() {
    const inp = this.hooks.input();
    if (!this.mouse.has) return;
    const w = this.hooks.aimWorld(this.mouse.x, this.mouse.y);
    if (w) { inp.aimX = w.x; inp.aimY = w.y; }
  }

  private sync() {
    const inp = this.hooks.input();
    let mx = 0, my = 0;
    for (const k of this.held) { const d = MOVE[k]; if (d) { mx += d[0]; my += d[1]; } }
    const carried = this.hooks.carried();
    inp.mx = carried ? 0 : Math.sign(mx);
    inp.my = carried ? 0 : Math.sign(my);
    inp.walk = this.held.has('ShiftLeft') || this.held.has('ShiftRight');
    inp.interact = this.held.has('KeyE');
  }

  /** Keep the aim point fresh every frame (the world scrolls under a still mouse). */
  frame() { this.aim(); }

  destroy() { for (const f of this.off) f(); this.held.clear(); }
}
