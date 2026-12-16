// Tiny synthesized sound effects (no audio files needed).
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
export let muted = localStorage.getItem('ls-muted') === '1';

function ac(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.35;
      master.connect(ctx.destination);
    } catch { return null; }
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem('ls-muted', m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : 0.35;
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.5, slide = 0, delay = 0) {
  const a = ac();
  if (!a || !master) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(dur: number, vol = 0.4, freq = 1200) {
  const a = ac();
  if (!a || !master) return;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = freq;
  const g = a.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start();
}

export const sfx = {
  heartbeat(strength: number) { tone(55, 0.18, 'sine', 0.6 * strength); tone(50, 0.16, 'sine', 0.45 * strength, 0, 0.22); },
  hit() { noise(0.25, 0.7, 2500); tone(180, 0.25, 'sawtooth', 0.25, -120); },
  down() { tone(220, 0.6, 'triangle', 0.4, -170); },
  swing() { noise(0.12, 0.25, 4000); },
  pallet() { noise(0.35, 0.8, 600); tone(90, 0.3, 'square', 0.15, -40); },
  stun() { tone(880, 0.12, 'square', 0.18); tone(660, 0.12, 'square', 0.18, 0, 0.12); tone(990, 0.12, 'square', 0.18, 0, 0.24); },
  vault() { noise(0.15, 0.3, 1500); },
  calibShow() { tone(1200, 0.08, 'sine', 0.3); },
  calibOk() { tone(1500, 0.1, 'sine', 0.3); },
  calibFail() { tone(140, 0.5, 'sawtooth', 0.4); noise(0.4, 0.4, 900); },
  radio() { tone(660, 0.15, 'triangle', 0.35); tone(880, 0.25, 'triangle', 0.35, 0, 0.15); },
  powered() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.35, 0, i * 0.12)); },
  chime() { tone(1318, 0.6, 'sine', 0.3); tone(988, 0.8, 'sine', 0.25, 0, 0.2); },
  caged() { tone(300, 0.4, 'square', 0.2, 200); },
  eliminated() { tone(500, 1.2, 'sine', 0.3, 900); },
  rescued() { tone(523, 0.15, 'triangle', 0.3); tone(784, 0.3, 'triangle', 0.3, 0, 0.15); },
  gateOpen() { tone(392, 0.2, 'triangle', 0.3); tone(523, 0.2, 'triangle', 0.3, 0, 0.2); tone(784, 0.5, 'triangle', 0.3, 0, 0.4); },
  click() { tone(900, 0.04, 'square', 0.1); },
};
