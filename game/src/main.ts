import './style.css';
import { Session, LobbySeat, MAX_PLAYERS } from './session';
import { charsFor, charById, Role } from './characters';
import { normalizeCode } from './net';
import { MAPS } from './maps';
import { Renderer3D } from './render3d';
import { HUD, esc, calibNeedle } from './hud';
import { Controls } from './input';
import { setMuted, muted, sfx } from './audio';
import { T } from './sim';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const app = $('#app');

let session: Session | null = null;
let renderer: Renderer3D | null = null;
let hud: HUD | null = null;
let controls: Controls | null = null;
let raf = 0;

function show(id: 'menu' | 'lobby' | 'play') {
  for (const s of app.querySelectorAll<HTMLElement>('.screen')) s.classList.toggle('active', s.id === id);
}

// ---------- Menu ----------
function menu(err = '') {
  stopGame();
  session?.leave();
  session = null;
  const name = localStorage.getItem('ls-name') || '';
  const hashCode = (location.hash.match(/join=([A-Za-z0-9]+)/) || [])[1] || '';
  $('#menu').innerHTML = `
    <div class="menu-card">
      <h1>Last Signal</h1>
      <p class="tag">One hunter. Up to three survivors. Repair the radios and get out.</p>
      <label>Your name <input id="name" maxlength="16" value="${esc(name)}" placeholder="Name" autocomplete="off"></label>
      <div class="menu-actions">
        <button id="host" class="primary">Host a room</button>
        <div class="join"><input id="code" maxlength="5" placeholder="CODE" value="${esc(normalizeCode(hashCode))}" autocomplete="off"><button id="join">Join</button></div>
        <button id="practice">Practice with bots</button>
      </div>
      <p class="err">${esc(err)}</p>
      <p class="small">Free peer-to-peer play: one person hosts and shares the 5-letter code. Keep the host's tab open during the game.</p>
    </div>`;
  show('menu');
  const getName = () => {
    const n = ($('#name') as HTMLInputElement).value.trim().slice(0, 16) || 'Player';
    localStorage.setItem('ls-name', n);
    return n;
  };
  const busy = (text: string) => { $('#menu .err').textContent = text; for (const b of $('#menu').querySelectorAll('button')) (b as HTMLButtonElement).disabled = true; };
  $('#host').onclick = async () => {
    busy('Creating room…');
    try { enterLobby(await Session.host(getName())); } catch (e: any) { menu(e.message || String(e)); }
  };
  const join = async () => {
    const code = normalizeCode(($('#code') as HTMLInputElement).value);
    if (code.length !== 5) { $('#menu .err').textContent = 'Room codes are 5 letters or numbers.'; return; }
    busy('Joining…');
    try { enterLobby(await Session.join(getName(), code)); } catch (e: any) { menu(e.message || String(e)); }
  };
  $('#join').onclick = join;
  ($('#code') as HTMLInputElement).onkeydown = e => { if (e.key === 'Enter') join(); };
  $('#practice').onclick = () => enterLobby(Session.practice(getName()));
}

// ---------- Lobby ----------
function enterLobby(s: Session) {
  session = s;
  s.onLobby = () => { if (!s.game) { stopGame(); renderLobby(); } };
  s.onStart = () => startGame();
  s.onEnd = why => menu(why);
  history.replaceState(null, '', location.pathname + location.search);
  renderLobby();
}

let lobbyMsg = '';
function renderLobby() {
  const s = session;
  if (!s) return;
  const L = s.lobby;
  const mine = L.seats.find(x => x.id === s.myId);
  const myRole: Role = mine?.role ?? 'survivor';
  const startErr = s.canStart();
  const invite = `${location.origin}${location.pathname}#join=${L.code}`;
  const seatRow = (x: LobbySeat) => {
    const def = charById(x.char);
    const you = x.id === s.myId;
    const botPick = s.isHost && x.bot
      ? `<select data-botchar="${x.id}">${charsFor(x.role).map(c => `<option value="${c.id}"${c.id === x.char ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : '';
    return `<li class="seat ${x.role}">
      <span class="badge">${x.role === 'hunter' ? 'Hunter' : 'Survivor'}</span>
      <span class="dot" style="background:${def.color}"></span>
      <span class="who">${esc(x.name)}${you ? ' <em>(you)</em>' : ''}${x.bot ? ' 🤖' : ''}</span>
      <span class="ch">${x.bot && s.isHost ? botPick : esc(def.name)}</span>
      ${s.isHost && x.bot ? `<button class="x" data-rm="${x.id}" title="Remove bot">✕</button>` : ''}
    </li>`;
  };
  const cards = charsFor(myRole).map(c => `
    <button class="card${mine?.char === c.id ? ' sel' : ''}" data-char="${c.id}" style="--c:${c.color};--a:${c.accent}">
      <div class="portrait"><span></span></div>
      <div class="cn">${esc(c.name)}</div>
      <div class="cb">${esc(c.blurb)}</div>
      ${c.abilities.map(a => `<div class="ca"><kbd>${a.key}</kbd> <b>${esc(a.name)}</b> — ${esc(a.desc)} <span class="cdl">${a.charges === 1 ? 'Once per game' : a.charges ? `${a.charges} times per game, recharge ${a.cd}s` : `Recharge ${a.cd}s`}</span></div>`).join('')}
    </button>`).join('');
  $('#lobby').innerHTML = `
    <div class="lobby">
      <header>
        <h2>${s.mode === 'practice' ? 'Practice' : 'Room'} ${L.code ? `<span class="code">${esc(L.code)}</span>` : ''}</h2>
        ${L.code ? `<button id="copy">Copy invite link</button>` : ''}
        <button id="leave" class="ghost">Leave</button>
      </header>
      <div class="cols">
        <section>
          <h3>Players (${L.seats.length}/${MAX_PLAYERS})</h3>
          <ul class="seats">${L.seats.map(seatRow).join('')}</ul>
          ${s.isHost ? `<div class="row"><button id="addS">+ Bot survivor</button><button id="addH">+ Bot hunter</button></div>` : ''}
          <div class="row map"><span>Map</span>${s.isHost
            ? `<select id="map">${MAPS.map(m => `<option value="${m.id}"${m.id === L.mapId ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select>`
            : `<b>${esc(MAPS.find(m => m.id === L.mapId)?.name ?? '')}</b>`}</div>
          <div class="row role">
            <span>Play as</span>
            <button data-role="survivor" class="${myRole === 'survivor' ? 'on' : ''}">Survivor</button>
            <button data-role="hunter" class="${myRole === 'hunter' ? 'on' : ''}">Hunter</button>
          </div>
          ${s.isHost ? `<button id="start" class="primary big" ${startErr ? 'disabled' : ''}>Start game</button><p class="err">${esc(startErr || lobbyMsg)}</p>`
            : `<p class="small">Waiting for the host to start…</p><p class="err">${esc(lobbyMsg)}</p>`}
        </section>
        <section>
          <h3>Choose your ${myRole}</h3>
          <div class="cards">${cards}</div>
        </section>
      </div>
    </div>`;
  show('lobby');
  lobbyMsg = '';
  const q = (sel: string) => $('#lobby').querySelectorAll<HTMLElement>(sel);
  $('#leave').onclick = () => menu();
  const copy = $('#copy');
  if (copy) copy.onclick = async () => { try { await navigator.clipboard.writeText(invite); copy.textContent = 'Copied!'; } catch { prompt('Copy this link:', invite); } };
  q('[data-role]').forEach(b => b.onclick = () => {
    const role = b.dataset.role as Role;
    const err = s.pick(s.myId, role, charsFor(role)[0].id);
    if (err) { lobbyMsg = err; renderLobby(); }
  });
  q('[data-char]').forEach(b => b.onclick = () => { sfx.click(); s.pick(s.myId, myRole, b.dataset.char!); });
  q('[data-rm]').forEach(b => b.onclick = () => s.removeBot(Number(b.dataset.rm)));
  q('[data-botchar]').forEach(sel => (sel as HTMLSelectElement).onchange = () => s.setBotChar(Number(sel.dataset.botchar), (sel as HTMLSelectElement).value));
  const mapSel = $('#map') as HTMLSelectElement | null;
  if (mapSel) mapSel.onchange = () => s.setMap(mapSel.value);
  const addS = $('#addS'), addH = $('#addH'), start = $('#start');
  if (addS) addS.onclick = () => { lobbyMsg = s.addBot('survivor'); renderLobby(); };
  if (addH) addH.onclick = () => { lobbyMsg = s.addBot('hunter'); renderLobby(); };
  if (start) start.onclick = () => { lobbyMsg = s.start(); if (lobbyMsg) renderLobby(); };
}

// ---------- Game ----------
function startGame() {
  const s = session;
  if (!s || !s.game || !s.map) return;
  stopGame();
  show('play');
  const play = $('#play');
  play.innerHTML = `<div class="view"></div>
    <div class="topright"><button id="mute" title="Sound">${muted ? '🔇' : '🔊'}</button><button id="helpBtn" title="Controls (H)">?</button><button id="quit" title="Leave game">Leave</button></div>
    <div class="vignette"></div><div class="result hidden"></div>
    <div class="wake hidden"><div class="wake-line"></div><div class="wake-sub"></div></div>`;
  const view = play.querySelector('.view') as HTMLElement;
  renderer = new Renderer3D(view, s.map, s.game.players);
  (window as any).__renderer = renderer; // for automated browser tests
  hud = new HUD(play);
  const me = s.me;
  if (me) hud.setHelp(me.role);
  renderer.onEvent = (kind, _x, _y, who) => hud?.event(kind, s.game!, s.me, who);
  controls = new Controls({
    input: () => s.input,
    role: () => s.me?.role ?? null,
    carried: () => s.me?.state === 'carried',
    calibValue: () => { const v = calibNeedle(s.me, s.serverNow()); return v === null || !s.me?.calib ? null : { id: s.me.calib.id, v }; },
    aimWorld: (x, y) => renderer?.aimWorld(x, y) ?? null,
  }, view);
  const onKey = (e: KeyboardEvent) => { if (e.code === 'KeyH' && !(e.target as HTMLElement)?.closest?.('input')) hud?.toggleHelp(); };
  window.addEventListener('keydown', onKey);
  const onWheel = (e: WheelEvent) => { if (renderer) renderer.zoom = Math.max(0.6, Math.min(1.6, renderer.zoom * (e.deltaY > 0 ? 0.92 : 1.08))); };
  view.addEventListener('wheel', onWheel, { passive: true });
  const onResize = () => renderer?.resize();
  window.addEventListener('resize', onResize);
  cleanup = () => { window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); };
  $('#mute').onclick = () => { setMuted(!muted); $('#mute').textContent = muted ? '🔇' : '🔊'; };
  $('#helpBtn').onclick = () => hud?.toggleHelp();
  $('#quit').onclick = () => { if (confirmLeave()) menu(); };

  let last = performance.now();
  let shownResult = false;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const g = s.game;
    if (!g || !renderer || !hud) return;
    controls?.frame();
    s.clientFrame(dt);
    const meP = s.me;
    renderer.render({ g, me: meP, pos: p => s.posOf(p), now: s.serverNow() }, dt);
    const myPos = meP ? s.posOf(meP) : { x: 0, y: 0 };
    hud.update(g, meP, s.serverNow(), dt, myPos);
    // Darker edges for a limited view.
    (play.querySelector('.vignette') as HTMLElement).classList.toggle('hunter', meP?.role === 'hunter');
    if (g.phase === 'over' && !shownResult) { shownResult = true; showResult(); }
    wakeScreen(play, meP?.role === 'hunter' ? g.time : Infinity);
  };
  raf = requestAnimationFrame(frame);
  (window as any).__game = s; // for automated browser tests
}

// The hunter starts in darkness for the survivors' head start, with lines in red gothic letters.
const WAKE_LINES = ['Darkness…', 'Something stirs within you.', 'You hear them running.', 'The hunt begins.'];
function wakeScreen(play: HTMLElement, t: number) {
  const el = play.querySelector('.wake') as HTMLElement;
  const left = T.hunterWake - t;
  if (left <= 0) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const i = Math.min(WAKE_LINES.length - 1, Math.floor((t / T.hunterWake) * WAKE_LINES.length));
  const line = el.querySelector('.wake-line') as HTMLElement;
  if (line.textContent !== WAKE_LINES[i]) { line.textContent = WAKE_LINES[i]; line.style.animation = 'none'; void line.offsetWidth; line.style.animation = ''; }
  (el.querySelector('.wake-sub') as HTMLElement).textContent = `${Math.ceil(left)}`;
  el.style.opacity = String(Math.min(1, left / 0.8));
}

let cleanup: (() => void) | null = null;
function stopGame() {
  cancelAnimationFrame(raf);
  controls?.destroy(); controls = null;
  hud?.destroy(); hud = null;
  renderer?.dispose(); renderer = null;
  cleanup?.(); cleanup = null;
}

function confirmLeave() {
  if (!session?.game || session.game.phase === 'over') return true;
  return confirm(session.isHost && session.mode === 'host' ? 'Leave the game? You are the host, so the game ends for everyone.' : 'Leave the game?');
}

function showResult() {
  const s = session;
  if (!s?.game?.result) return;
  const g = s.game, r = g.result!;
  const me = s.me;
  const won = r.winner === 'draw' ? null : (r.winner === 'hunter') === (me?.role === 'hunter');
  const title = r.winner === 'draw' ? 'Draw' : won ? 'Victory!' : 'Defeat';
  const el = $('#play .result');
  el.innerHTML = `
    <div class="res-card">
      <h2 class="${won === null ? '' : won ? 'win' : 'lose'}">${title}</h2>
      <p>${r.escaped} escaped · ${r.eliminated} caught · ${Math.floor(g.time / 60)}:${String(Math.floor(g.time % 60)).padStart(2, '0')}</p>
      <ul>${g.players.filter(p => p.role === 'survivor').map(p => `<li><b>${esc(p.name)}</b> (${esc(charById(p.char).name)}) — ${p.state === 'escaped' ? 'escaped' : 'caught'}</li>`).join('')}</ul>
      ${s.isHost ? '<button id="again" class="primary">Back to lobby</button>' : '<p class="small">Waiting for the host…</p>'}
      <button id="toMenu" class="ghost">Main menu</button>
    </div>`;
  el.classList.remove('hidden');
  const again = el.querySelector('#again') as HTMLButtonElement | null;
  if (again) again.onclick = () => s.backToLobby();
  (el.querySelector('#toMenu') as HTMLButtonElement).onclick = () => menu();
}

window.addEventListener('beforeunload', e => {
  if (session?.game && session.game.phase === 'play' && session.mode === 'host') { e.preventDefault(); }
});

if (new URLSearchParams(location.search).has('showcase')) import('./showcase').then(m => m.showcase(app));
else menu();
