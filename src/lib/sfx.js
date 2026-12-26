// Subtle atelier foley SFX (Web Audio API): tactile walnut, brass, wax, and harp chimes.
// Respects the shared C.L.O.S.E.T. mute setting (`aura.closet.muted`), unlocks safely on
// first user gesture for iOS Safari, and fails silently when Web Audio is unavailable.

const MUTE_KEY = 'aura.closet.muted';
let ctx = null;
let noiseBuf = null;
let lastAt = new Map();
let queuedEntrySfx = '';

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
  // Clear two-note descending muted-wood/harp "not quite" for a wrong lesson answer
  wrong(c) {
    tone(c, { type: 'triangle', f0: 392.0, f1: 370.0, dur: 0.13, gain: 0.16 });
    tone(c, { type: 'triangle', f0: 311.13, f1: 293.66, start: 0.11, dur: 0.22, gain: 0.18 });
    tone(c, { type: 'sine', f0: 622.25, f1: 587.33, start: 0.11, dur: 0.16, gain: 0.065 });
    noiseBurst(c, { freq: 920, q: 1.8, dur: 0.035, gain: 0.07 });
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
  // Clear double descending wood/brass thud for Fit-Check mismatch
  mismatch(c) {
    tone(c, { type: 'triangle', f0: 369.99, f1: 311.13, dur: 0.13, gain: 0.15 });
    tone(c, { type: 'triangle', f0: 293.66, f1: 246.94, start: 0.12, dur: 0.2, gain: 0.16 });
    noiseBurst(c, { freq: 860, q: 1.8, start: 0.12, dur: 0.04, gain: 0.06 });
  },
  // Crisp antique-brass coin/clasp chime for Clean Fit tidy & coin packs
  confirm(c) {
    tone(c, { type: 'sine', f0: 880, dur: 0.16, gain: 0.08 });
    tone(c, { type: 'triangle', f0: 1318.5, start: 0.065, dur: 0.24, gain: 0.085 });
  },
  // Warm 3-note silk-harp cadence when finishing a lesson or practice round
  lessonDone(c) {
    tone(c, { type: 'triangle', f0: 523.25, dur: 0.26, gain: 0.08 });
    tone(c, { type: 'triangle', f0: 659.25, start: 0.08, dur: 0.28, gain: 0.085 });
    tone(c, { type: 'sine', f0: 783.99, start: 0.16, dur: 0.42, gain: 0.095 });
  },
  // Luminous 4-note harp arpeggio + brass shimmer for a 100% first-try lesson
  lessonPerfect(c) {
    tone(c, { type: 'triangle', f0: 523.25, dur: 0.28, gain: 0.08 });
    tone(c, { type: 'triangle', f0: 659.25, start: 0.075, dur: 0.3, gain: 0.085 });
    tone(c, { type: 'sine', f0: 783.99, start: 0.15, dur: 0.36, gain: 0.09 });
    tone(c, { type: 'sine', f0: 1046.5, start: 0.225, dur: 0.56, gain: 0.095 });
    tone(c, { type: 'triangle', f0: 1567.98, start: 0.26, dur: 0.44, gain: 0.04 });
  },
  // Ceremonial couture chord + antique-brass bell when passing a chapter exam
  chapterPass(c) {
    tone(c, { type: 'triangle', f0: 392.0, dur: 0.44, gain: 0.085 });
    tone(c, { type: 'triangle', f0: 493.88, start: 0.09, dur: 0.44, gain: 0.085 });
    tone(c, { type: 'triangle', f0: 587.33, start: 0.18, dur: 0.48, gain: 0.09 });
    tone(c, { type: 'sine', f0: 783.99, start: 0.27, dur: 0.68, gain: 0.105 });
    tone(c, { type: 'sine', f0: 1174.66, start: 0.32, dur: 0.58, gain: 0.065 });
  },
  // Dignified warm descending velvet cadence when an exam needs another try
  examRetry(c) {
    tone(c, { type: 'triangle', f0: 440.0, dur: 0.18, gain: 0.13 });
    tone(c, { type: 'triangle', f0: 392.0, start: 0.11, dur: 0.2, gain: 0.13 });
    tone(c, { type: 'triangle', f0: 329.63, f1: 311.13, start: 0.22, dur: 0.32, gain: 0.15 });
    tone(c, { type: 'sine', f0: 659.25, f1: 622.25, start: 0.22, dur: 0.22, gain: 0.05 });
  },
  // Short velvet-warm gold fanfare for Level-up & Clash Win
  fanfare(c) {
    tone(c, { type: 'triangle', f0: 261.63, dur: 0.52, gain: 0.065 });
    tone(c, { type: 'triangle', f0: 523.25, dur: 0.34, gain: 0.085 });
    tone(c, { type: 'triangle', f0: 659.25, start: 0.09, dur: 0.38, gain: 0.09 });
    tone(c, { type: 'sine', f0: 783.99, start: 0.18, dur: 0.48, gain: 0.1 });
    tone(c, { type: 'sine', f0: 1046.5, start: 0.27, dur: 0.62, gain: 0.085 });
    tone(c, { type: 'triangle', f0: 1318.51, start: 0.33, dur: 0.48, gain: 0.04 });
  },
  // Mechanical film-camera shutter click for mirror selfie / piece upload
  shutter(c) {
    noiseBurst(c, { freq: 2400, q: 1.5, dur: 0.028, gain: 0.085 });
    noiseBurst(c, { freq: 1350, q: 2.0, start: 0.042, dur: 0.036, gain: 0.065 });
  },
  // Sharp antique golden butler's handbell / brass service bell (razor-crisp clapper transient + bright cast-brass partials)
  shopBell(c) {
    const partial = (f, start, dur, gain) => {
      const t0 = c.currentTime + start;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + 0.0006); // instantaneous metallic strike
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    };
    const clapperHit = (start, v = 1) => {
      const base = 2960; // sharp, gleaming antique gold service bell (F#7)
      // Bright cast-brass overtone stack with crystalline upper partials and acoustic beating shimmer
      partial(base * 0.5, start, 0.7, 0.015 * v);
      partial(base, start, 1.55, 0.095 * v);
      partial(base + 5.6, start, 1.45, 0.062 * v);
      partial(base * 1.498, start, 0.72, 0.058 * v);
      partial(base * 2.008, start, 0.52, 0.055 * v);
      partial(base * 2.756, start, 0.3, 0.044 * v);
      partial(base * 3.42, start, 0.18, 0.03 * v);
      partial(base * 4.18, start, 0.09, 0.02 * v);
      // Razor-sharp brass clapper-on-bell metallic "tink"
      noiseBurst(c, { freq: 8800, q: 7.5, start, dur: 0.009, gain: 0.09 * v });
      noiseBurst(c, { freq: 4400, q: 4.5, start, dur: 0.012, gain: 0.055 * v });
    };
    // Crisp aristocratic double-flick of an antique golden service bell
    clapperHit(0.0, 0.92);
    clapperHit(0.088, 1.0);
    clapperHit(0.19, 0.72);
    clapperHit(0.305, 0.34);
  },
};

export function playSfx(name, { queueIfBlocked = false } = {}) {
  const fn = SOUNDS[name];
  if (!fn || isMuted()) return;
  const now = performance.now();
  if (now - (lastAt.get(name) || 0) < 70) return;
  lastAt.set(name, now);
  try {
    const c = audioCtx();
    if (!c) return;
    if (c.state === 'suspended') {
      if (queueIfBlocked) {
        queuedEntrySfx = name;
        c.resume().then(() => {
          if (c.state !== 'running' || queuedEntrySfx !== name) return;
          queuedEntrySfx = '';
          fn(c);
        }).catch(() => {});
      } else {
        c.resume().then(() => { if (c.state === 'running') fn(c); }).catch(() => {});
      }
    } else {
      fn(c);
    }
  } catch { /* audio unavailable or blocked */ }
}

// Unlock Web Audio on the first user gesture so iOS Safari plays SFX with zero delay.
export function initSfx() {
  if (typeof window === 'undefined') return;
  const unlock = () => {
    try {
      const c = audioCtx();
      if (c && queuedEntrySfx && !isMuted()) {
        const playQueued = () => {
          if (c.state !== 'running' || !queuedEntrySfx || isMuted()) return;
          const pending = queuedEntrySfx;
          queuedEntrySfx = '';
          SOUNDS[pending]?.(c);
        };
        if (c.state === 'suspended') c.resume().then(playQueued).catch(() => {});
        else playQueued();
      }
    } catch { /* ignore */ }
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}
