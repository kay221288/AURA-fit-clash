// Subtle atelier foley SFX (Web Audio API): tactile walnut, brass, wax, and harp chimes.
// Respects the shared C.L.O.S.E.T. mute setting (`aura.closet.muted`), unlocks safely on
// first user gesture for iOS Safari, and fails silently when Web Audio is unavailable.

const MUTE_KEY = 'aura.closet.muted';
let ctx = null;
let noiseBuf = null;
let lastAt = new Map();

function isMuted() {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}

function audioCtx() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!ctx) ctx = new Ctx();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function getNoise(c) {
  if (noiseBuf && noiseBuf.sampleRate === c.sampleRate) return noiseBuf;
  const len = Math.floor(c.sampleRate * 0.25);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
  noiseBuf = buf;
  return buf;
}

function tone(c, { type = 'sine', f0, f1 = f0, start = 0, dur = 0.14, gain = 0.12 }) {
  const t0 = c.currentTime + start;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + Math.min(0.012, dur * 0.25));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noiseBurst(c, { freq = 1400, q = 1.6, start = 0, dur = 0.06, gain = 0.08 }) {
  const t0 = c.currentTime + start;
  const src = c.createBufferSource();
  src.buffer = getNoise(c);
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, t0);
  filter.Q.setValueAtTime(q, t0);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter);
  filter.connect(g);
  g.connect(c.destination);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

const SOUNDS = {
  // Heavy soft wax-seal press: low woody thump + crisp wax kiss
  stamp(c) {
    tone(c, { type: 'sine', f0: 148, f1: 54, dur: 0.14, gain: 0.18 });
    tone(c, { type: 'triangle', f0: 260, f1: 92, dur: 0.08, gain: 0.07 });
    noiseBurst(c, { freq: 920, q: 1.2, start: 0.005, dur: 0.055, gain: 0.06 });
  },
  // Delicate brass-on-brass hanger clink
  hanger(c) {
    tone(c, { type: 'sine', f0: 1680, f1: 1620, dur: 0.075, gain: 0.055 });
    tone(c, { type: 'triangle', f0: 3340, f1: 3180, start: 0.004, dur: 0.05, gain: 0.03 });
  },
  // Warm muted harp two-note chime for a right lesson answer
  right(c) {
    tone(c, { type: 'triangle', f0: 523.25, dur: 0.22, gain: 0.09 });
    tone(c, { type: 'sine', f0: 659.25, start: 0.07, dur: 0.28, gain: 0.1 });
  },
  // Soft low walnut knock for a wrong lesson answer (never a harsh buzzer)
  wrong(c) {
    tone(c, { type: 'triangle', f0: 196, f1: 138, dur: 0.14, gain: 0.11 });
    noiseBurst(c, { freq: 480, q: 2.2, dur: 0.045, gain: 0.045 });
  },
  // Subtle shimmering laser sweep while Fit-Check scans
  scan(c) {
    tone(c, { type: 'sine', f0: 440, f1: 880, dur: 0.28, gain: 0.055 });
    tone(c, { type: 'sine', f0: 660, f1: 1100, start: 0.06, dur: 0.24, gain: 0.04 });
  },
  // Crisp resonant antique-brass bell for Fit-Check Verified
  verified(c) {
    tone(c, { type: 'sine', f0: 783.99, dur: 0.36, gain: 0.1 });
    tone(c, { type: 'triangle', f0: 1174.66, start: 0.08, dur: 0.42, gain: 0.085 });
  },
  // Soft double-tap fabric/wood thud for Fit-Check mismatch
  mismatch(c) {
    tone(c, { type: 'triangle', f0: 210, f1: 155, dur: 0.11, gain: 0.09 });
    tone(c, { type: 'triangle', f0: 168, f1: 120, start: 0.11, dur: 0.14, gain: 0.09 });
  },
  // Short velvet-warm gold triad for Level-up & Clash Win
  fanfare(c) {
    tone(c, { type: 'triangle', f0: 523.25, dur: 0.34, gain: 0.085 });
    tone(c, { type: 'triangle', f0: 659.25, start: 0.09, dur: 0.36, gain: 0.09 });
    tone(c, { type: 'sine', f0: 783.99, start: 0.18, dur: 0.48, gain: 0.1 });
    tone(c, { type: 'sine', f0: 1046.5, start: 0.27, dur: 0.56, gain: 0.075 });
  },
  // Mechanical film-camera shutter click for mirror selfie / piece upload
  shutter(c) {
    noiseBurst(c, { freq: 2400, q: 1.5, dur: 0.028, gain: 0.085 });
    noiseBurst(c, { freq: 1350, q: 2.0, start: 0.042, dur: 0.036, gain: 0.065 });
  },
};

export function playSfx(name) {
  const fn = SOUNDS[name];
  if (!fn || isMuted()) return;
  const now = performance.now();
  if (now - (lastAt.get(name) || 0) < 70) return;
  lastAt.set(name, now);
  try {
    const c = audioCtx();
    if (c) fn(c);
  } catch { /* audio unavailable or blocked */ }
}

// Unlock Web Audio on the first user gesture so iOS Safari plays SFX with zero delay.
export function initSfx() {
  if (typeof window === 'undefined') return;
  const unlock = () => {
    try { audioCtx(); } catch { /* ignore */ }
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}
