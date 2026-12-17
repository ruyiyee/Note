// On-screen information drawn with HTML on top of the 3D view.
import { Game, Player, contextAction, hunterOf, canSee, T, CHANNEL, LOCKED, coasterPoint } from './sim';
import { charById } from './characters';
import { TILE, tileAt } from './map';
import { sfx } from './audio';

export const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const STATE_TEXT: Record<string, string> = {
  free: '', downed: 'Knocked down', carried: 'Being carried', caged: 'Caged', eliminated: 'Floated away', escaped: 'Escaped',
};

export function calibNeedle(p: Player | undefined, now: number): number | null {
  if (!p?.calib) return null;
  const v = (now - p.calib.start) / p.calib.dur;
  return v >= 0 && v <= 1.02 ? Math.min(1, v) : null;
}

export class HUD {
  readonly el: HTMLElement;
  private top: HTMLElement;
  private team: HTMLElement;
  private prompt: HTMLElement;
  private progress: HTMLElement;
  private abilities: HTMLElement;
  private calib: HTMLCanvasElement;
  private struggle: HTMLElement;
  private heart: HTMLElement;
  private mini: HTMLCanvasElement;
  private miniBase: HTMLCanvasElement | null = null;
  private toasts: HTMLElement;
  private help: HTMLElement;
  private heartT = 0;
  private lastCalibId = -1;
  private teamKey = '';
  private abilityKey = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'hud';
    this.el.innerHTML = `
      <div class="hud-top"></div>
      <div class="hud-team"></div>
      <canvas class="hud-mini" width="250" height="180"></canvas>
      <div class="hud-heart"></div>
      <div class="hud-toasts"></div>
      <canvas class="hud-calib" width="160" height="160"></canvas>
      <div class="hud-struggle"><div class="label">Mash <b>Space</b> / <b>A</b> / <b>D</b> to struggle free!</div><div class="bar"><i></i></div></div>
      <div class="hud-bottom">
        <div class="hud-progress"><i></i></div>
        <div class="hud-prompt"></div>
      </div>
      <div class="hud-abilities"></div>
      <div class="hud-help hidden"></div>`;
    parent.appendChild(this.el);
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector(s) as T;
    this.top = q('.hud-top'); this.team = q('.hud-team'); this.prompt = q('.hud-prompt'); this.progress = q('.hud-progress');
    this.abilities = q('.hud-abilities'); this.calib = q('.hud-calib'); this.struggle = q('.hud-struggle'); this.heart = q('.hud-heart');
    this.mini = q('.hud-mini'); this.toasts = q('.hud-toasts'); this.help = q('.hud-help');
  }

  setHelp(role: 'hunter' | 'survivor') {
    this.help.innerHTML = role === 'hunter' ? `
      <h3>Hunter controls</h3>
      <p><b>WASD</b> move · <b>Space</b> or <b>click</b> attack · <b>E</b> pick up / cage / climb / break pallet</p>
      <p><b>Q</b> / <b>F</b> abilities (aim with the mouse) · <b>H</b> hide this help</p>
      <p>Red footprints show where survivors ran. Red rings are noises. Down every survivor and lock them in cages before they repair enough radios and escape.</p>
      <p>Train yard: when the train's red lights flash, every door and window locks 5s later, for 15s. Nobody gets in or out.</p>` : `
      <h3>Survivor controls</h3>
      <p><b>WASD</b> move · <b>Shift</b> walk quietly (no footprints) · hold <b>E</b> to repair, heal, rescue or open a gate</p>
      <p><b>E</b> also climbs windows and pulls down pallets (stuns the hunter if it lands on them)</p>
      <p><b>Space</b> or <b>click</b> when the needle is in the zone · <b>Q</b> ability · <b>H</b> hide this help</p>
      <p>Repair enough radios to power the exit gates, open one and run out. The red heartbeat means the hunter is close.</p>
      <p>Carnival: press <b>E</b> at a roller coaster station to ride (4 seats). The hunter can't hit riders, and you can heal each other on the ride.</p>
      <p>Train yard: walk into the old train. When its red lights flash, every door and window locks 5s later, for 15s.</p>`;
    this.help.classList.remove('hidden');
    setTimeout(() => this.help.classList.add('hidden'), 12000);
  }
  toggleHelp() { this.help.classList.toggle('hidden'); }

  toast(text: string, kind = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = text;
    this.toasts.appendChild(d);
    setTimeout(() => d.classList.add('out'), 2600);
    setTimeout(() => d.remove(), 3200);
    while (this.toasts.children.length > 4) this.toasts.firstChild?.remove();
  }

  update(g: Game, me: Player | undefined, now: number, dt: number, myPos: { x: number; y: number }) {
    if (!me) return;
    const hunter = hunterOf(g);
    // Top bar
    const left = Math.max(0, g.required - g.decoded);
    const mins = Math.floor(g.time / 60), secs = Math.floor(g.time % 60);
    const wake = Math.ceil(T.hunterWake - g.time);
    this.top.innerHTML = wake > 0
      ? `<span class="gold">${me.role === 'hunter' ? 'Waking up' : 'The hunter wakes up'} in ${wake}s</span>`
      : g.powered
      ? `<span class="gold">Exit gates are powered!</span> <span class="clock">${mins}:${String(secs).padStart(2, '0')}</span>`
      : `<span>Radios to repair: <b>${left}</b></span> <span class="clock">${mins}:${String(secs).padStart(2, '0')}</span>`;

    // Team list
    const rows = g.players.filter(p => p.role === 'survivor').map(p => {
      const def = charById(p.char);
      const st = p.state === 'free' ? (p.hp >= 2 ? 'Healthy' : 'Injured') : STATE_TEXT[p.state];
      const cls = p.state === 'free' ? (p.hp >= 2 ? 'ok' : 'hurt') : p.state;
      const bar = p.state === 'caged' ? `<div class="cagebar"><i style="width:${Math.round(p.cageProg * 100)}%"></i></div>` : '';
      const marks = '●'.repeat(Math.min(2, p.cageCount)) + (p.ballastT > 0 && p.state === 'caged' ? ' ⚓' : '');
      return `<div class="mate ${cls}${p.id === me.id ? ' me' : ''}"><span class="dot" style="background:${def.color}"></span><span class="nm">${esc(p.name)}${p.bot ? ' 🤖' : ''}</span><span class="st">${st}</span><span class="cc" title="Times caged">${marks}</span>${bar}</div>`;
    }).join('');
    const key = rows;
    if (key !== this.teamKey) { this.team.innerHTML = rows; this.teamKey = key; }

    // Prompt + progress for what the local player is doing
    const ctx = contextAction(g, me);
    let prompt = '';
    let prog = -1;
    const a = me.act;
    if (me.state === 'carried') prompt = '';
    else if (a && CHANNEL.has(a.kind)) {
      if (a.kind === 'decode') { prog = g.radios[a.target]?.prog ?? 0; prompt = g.radios[a.target]?.quiz ? 'Repairing radio… (pop quiz: 1.5x slower)' : 'Repairing radio… (hold E)'; }
      if (a.kind === 'heal') { const t = g.players.find(p => p.id === a.target); prog = t?.healProg ?? 0; prompt = `Healing ${esc(t?.name ?? '')}…`; }
      if (a.kind === 'rescue') { prog = Math.min(1, a.t / (T.rescue / (charById(me.char).rescueMul ?? 1))); prompt = 'Rescuing…'; }
      if (a.kind === 'gate') { prog = g.gates[a.target]?.prog ?? 0; prompt = 'Opening exit gate…'; }
    } else if (a && LOCKED.has(a.kind) && Number.isFinite(a.dur)) {
      prog = Math.min(1, a.t / a.dur);
      prompt = ({ stun: 'Stunned!', flinch: 'Missed the check!', pickup: 'Picking up…', cage: 'Locking in cage…', break: 'Breaking pallet…', selfHeal: 'Healing yourself…', teleport: 'Winding back time…' } as Record<string, string>)[a.kind] ?? '';
    } else if (me.state === 'downed') {
      prompt = 'You are down. Crawl away; a teammate can heal you.';
      prog = me.healProg > 0 ? me.healProg : -1;
    } else if (me.state === 'caged') prompt = 'Caged! A teammate can rescue you.';
    else if (me.state === 'escaped') prompt = 'You escaped! Watching the rest of the game.';
    else if (me.state === 'eliminated') prompt = 'You were caught. Watching the rest of the game.';
    else if (ctx) prompt = `<kbd>E</kbd> ${esc(ctx.label)}`;
    else if (me.state === 'free' && me.hp === 1 && me.healProg > 0) { prompt = 'Being healed…'; prog = me.healProg; }
    this.prompt.innerHTML = prompt;
    this.prompt.style.display = prompt ? '' : 'none';
    this.progress.style.display = prog >= 0 ? '' : 'none';
    (this.progress.firstElementChild as HTMLElement).style.width = `${Math.round(Math.max(0, Math.min(1, prog)) * 100)}%`;

    // Struggle
    this.struggle.style.display = me.state === 'carried' ? '' : 'none';
    if (me.state === 'carried') (this.struggle.querySelector('i') as HTMLElement).style.width = `${Math.round(me.struggle * 100)}%`;

    // Abilities
    const def = charById(me.char);
    const ab = def.abilities.map((d, i) => {
      const cd = me.cd[i] ?? 0;
      const used = me.charges[i] === 0;
      const frac = d.cd ? cd / d.cd : 0;
      return `<div class="ab${used ? ' used' : ''}${cd > 0 ? ' cooling' : ''}" title="${esc(d.desc)}">
        <div class="ring" style="--p:${Math.round((1 - frac) * 100)}"></div>
        <kbd>${d.key}</kbd><div class="abn">${esc(d.name)}</div>
        <div class="abt">${used ? 'Used' : cd > 0 ? Math.ceil(cd) + 's' : 'Ready'}${!used && (d.charges ?? 0) > 1 ? ` · ${me.charges[i]} left` : ''}</div></div>`;
    }).join('');
    if (ab !== this.abilityKey) { this.abilities.innerHTML = ab; this.abilityKey = ab; }

    // Calibration dial
    const v = calibNeedle(me, now);
    this.calib.style.display = v === null ? 'none' : '';
    if (v !== null && me.calib) {
      if (me.calib.id !== this.lastCalibId) { this.lastCalibId = me.calib.id; sfx.calibShow(); }
      this.drawCalib(v, me.calib.zone, me.calib.zlen);
    }

    // Heartbeat (survivors near the hunter)
    let terror = 0;
    if (me.role === 'survivor' && hunter && me.state !== 'eliminated' && me.state !== 'escaped') {
      const d = Math.hypot(hunter.x - myPos.x, hunter.y - myPos.y);
      if (d < T.terror) terror = 1 - d / T.terror;
    }
    this.heart.style.opacity = String(terror * (0.55 + 0.45 * Math.abs(Math.sin(now * (3 + terror * 5)))));
    if (terror > 0) {
      this.heartT -= dt;
      if (this.heartT <= 0) { sfx.heartbeat(0.3 + terror * 0.7); this.heartT = 1.1 - terror * 0.6; }
    }

    this.drawMini(g, me, myPos, hunter, now);
  }

  private drawCalib(v: number, zone: number, zlen: number) {
    const c = this.calib.getContext('2d')!;
    const R = 62, cx = 80, cy = 80;
    c.clearRect(0, 0, 160, 160);
    c.lineWidth = 12;
    c.strokeStyle = 'rgba(20,20,30,0.75)';
    c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
    const a0 = -Math.PI / 2;
    c.strokeStyle = '#ffd54a';
    c.beginPath(); c.arc(cx, cy, R, a0 + zone * Math.PI * 2, a0 + (zone + zlen) * Math.PI * 2); c.stroke();
    c.strokeStyle = '#fff';
    c.lineWidth = 4;
    const na = a0 + v * Math.PI * 2;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(na) * (R + 8), cy + Math.sin(na) * (R + 8)); c.stroke();
    c.fillStyle = '#fff'; c.font = 'bold 14px system-ui'; c.textAlign = 'center';
    c.fillText('SPACE', cx, cy + 5);
  }

  private drawMini(g: Game, me: Player, myPos: { x: number; y: number }, hunter: Player | undefined, now: number) {
    const m = g.map;
    const W = this.mini.width, H = this.mini.height;
    const s = Math.min(W / (m.w * TILE), H / (m.h * TILE));
    if (!this.miniBase) {
      const b = document.createElement('canvas');
      b.width = W; b.height = H;
      const x = b.getContext('2d')!;
      x.fillStyle = 'rgba(10,12,24,0.85)'; x.fillRect(0, 0, W, H);
      for (let ty = 0; ty < m.h; ty++) for (let tx = 0; tx < m.w; tx++) {
        const ch = tileAt(m, tx, ty);
        const col = ch === '#' ? '#8a8094' : ch === 'K' || ch === 'O' ? '#5a4a66' : ch === 'T' ? '#2f5d3a' : ch === 'W' ? '#c0a080' : ch === ' ' ? '' : ch === 'E' ? '#d7c27a' : '#2b3a2e';
        if (!col) continue;
        x.fillStyle = col;
        x.fillRect(tx * TILE * s, ty * TILE * s, TILE * s + 0.5, TILE * s + 0.5);
      }
      // Roller coaster loop.
      if (m.coaster.length >= 2) {
        x.strokeStyle = 'rgba(242,201,76,0.7)'; x.lineWidth = 1.5; x.setLineDash([3, 2]);
        x.beginPath();
        m.coaster.forEach((st, i) => (i ? x.lineTo(st.x * s, st.y * s) : x.moveTo(st.x * s, st.y * s)));
        x.closePath(); x.stroke(); x.setLineDash([]);
        x.fillStyle = '#f2c94c';
        for (const st of m.coaster) x.fillRect(st.x * s - 2.5, st.y * s - 2.5, 5, 5);
      }
      // Train carriages and their doors.
      for (const tc of m.train) {
        x.fillStyle = 'rgba(120,60,60,0.5)';
        x.fillRect(tc.tx0 * TILE * s, tc.ty0 * TILE * s, (tc.tx1 - tc.tx0 + 1) * TILE * s, (tc.ty1 - tc.ty0 + 1) * TILE * s);
      }
      this.miniBase = b;
    }
    const c = this.mini.getContext('2d')!;
    c.clearRect(0, 0, W, H);
    c.drawImage(this.miniBase, 0, 0);
    const dot = (x: number, y: number, r: number, col: string) => { c.fillStyle = col; c.beginPath(); c.arc(x * s, y * s, r, 0, Math.PI * 2); c.fill(); };
    for (const r of g.radios) {
      c.fillStyle = r.done ? '#6fd36f' : '#e0a040';
      c.fillRect(r.x * s - 3, r.y * s - 3, 6, 6);
    }
    for (const gt of g.gates) { c.fillStyle = gt.open ? '#6fffb0' : g.powered ? '#ffd54a' : '#555'; c.fillRect(gt.lever.x * s - 3, gt.lever.y * s - 3, 6, 6); }
    for (const cg of g.cages) { c.strokeStyle = cg.occ >= 0 ? '#ff8a3d' : '#888'; c.strokeRect(cg.x * s - 3, cg.y * s - 3, 6, 6); }
    if (g.hatch) dot(g.hatch.x, g.hatch.y, 4, '#b38cff');
    if (g.train && (g.train.phase === 'locked' || (g.train.phase === 'warn' && Math.sin(now * 14) > 0))) {
      c.strokeStyle = '#ff3b30'; c.lineWidth = 1.5;
      for (const tc of m.train) c.strokeRect(tc.tx0 * TILE * s, tc.ty0 * TILE * s, (tc.tx1 - tc.tx0 + 1) * TILE * s, (tc.ty1 - tc.ty0 + 1) * TILE * s);
      c.lineWidth = 1;
    }
    if (g.coaster) { const cp = coasterPoint(m, g.coaster.pos); dot(cp.x, cp.y, 3.5, '#ff8a3d'); }
    const iAmHunter = me.role === 'hunter';
    for (const pg of g.pings) {
      if (!(pg.to === 'all' || (pg.to === 'hunter') === iAmHunter)) continue;
      const k = (now * 1.5 + pg.id * 0.3) % 1;
      c.strokeStyle = `rgba(255,90,90,${1 - k})`;
      c.beginPath(); c.arc(pg.x * s, pg.y * s, 3 + k * 8, 0, Math.PI * 2); c.stroke();
    }
    for (const p of g.players) {
      if (p.id === me.id || p.state === 'eliminated' || p.state === 'escaped') continue;
      if (!canSee(g, me, p)) continue;
      dot(p.x, p.y, 3.5, p.role === 'hunter' ? '#ff4a4a' : '#7fd1ff');
    }
    dot(myPos.x, myPos.y, 4.5, '#ffffff');
    if (hunter && !iAmHunter) void 0;
  }

  /** Feed new game events to sounds and toasts. */
  event(kind: string, g: Game, me: Player | undefined, who: number) {
    const name = g.players.find(p => p.id === who)?.name ?? '';
    const iAmHunter = me?.role === 'hunter';
    switch (kind) {
      case 'hit': sfx.hit(); break;
      case 'down': sfx.down(); this.toast(`${name} was knocked down`, 'bad'); break;
      case 'swing': case 'swingHit': sfx.swing(); break;
      case 'pallet': sfx.pallet(); break;
      case 'palletStun': sfx.stun(); if (iAmHunter) this.toast('Stunned by a pallet!', 'bad'); else this.toast('Hunter stunned!', 'good'); break;
      case 'vault': case 'palletVault': sfx.vault(); break;
      case 'calibOk': if (who === me?.id) sfx.calibOk(); break;
      case 'calibFail': if (who === me?.id || iAmHunter) sfx.calibFail(); break;
      case 'radio': sfx.radio(); this.toast(`A radio is working! ${Math.max(0, g.required - g.decoded)} to go`, 'good'); break;
      case 'powered': sfx.powered(); this.toast('All radios repaired: the exit gates have power!', 'gold'); break;
      case 'chime': if (!iAmHunter) { sfx.chime(); this.toast('A clock is chiming… the Clockmaker is coming', 'bad'); } break;
      case 'teleport': sfx.chime(); break;
      case 'caged': sfx.caged(); this.toast(`${name} is caged!`, 'bad'); break;
      case 'eliminated': sfx.eliminated(); this.toast(`${name} floated away`, 'bad'); break;
      case 'rescued': sfx.rescued(); this.toast(`${name} was rescued`, 'good'); break;
      case 'healed': sfx.rescued(); break;
      case 'gateOpen': sfx.gateOpen(); this.toast('An exit gate is open!', 'gold'); break;
      case 'escape': this.toast(`${name} escaped!`, 'good'); break;
      case 'struggleFree': sfx.stun(); this.toast(`${name} struggled free!`, 'good'); break;
      case 'hatch': this.toast('A hatch has opened for the last survivor!', 'gold'); break;
      case 'robotBroken': sfx.pallet(); break;
      case 'block': sfx.stun(); break;
      case 'quiz': sfx.calibFail(); this.toast(iAmHunter ? 'Pop quiz! Every survivor is revealed' : 'Pop quiz! You are revealed, and radios near the Professor take 1.5x as long', 'bad'); break;
      case 'ballast': if (!iAmHunter) { sfx.click(); this.toast('A sandbag is tied to a cage', 'good'); } break;
      case 'ballastOn': sfx.rescued(); this.toast(`A sandbag slows ${name}'s balloon`, 'good'); break;
      case 'vanish': if (!iAmHunter) sfx.calibShow(); if (who === me?.id) this.toast('You vanished: the hunter cannot see you for 3s', 'good'); break;
      case 'reappear': if (who === me?.id) this.toast('You are visible again', 'bad'); break;
      case 'trainWarn': if (nearTrain(g, me)) { sfx.chime(); this.toast('The train\'s red lights are flashing: it locks in 5s', 'bad'); } break;
      case 'trainLock': if (nearTrain(g, me)) { sfx.pallet(); this.toast('The train is locked for 15s', 'bad'); } break;
      case 'trainOpen': if (nearTrain(g, me)) { sfx.click(); this.toast('The train doors are open again', 'good'); } break;
    }
  }

  destroy() { this.el.remove(); }
}

/** Within about 15 tiles of a train carriage (train toasts only bother people nearby). */
function nearTrain(g: Game, me: Player | undefined): boolean {
  if (!me) return false;
  return g.map.train.some(c => {
    const dx = Math.max(c.tx0 * TILE - me.x, 0, me.x - (c.tx1 + 1) * TILE);
    const dy = Math.max(c.ty0 * TILE - me.y, 0, me.y - (c.ty1 + 1) * TILE);
    return Math.hypot(dx, dy) < 15 * TILE;
  });
}
