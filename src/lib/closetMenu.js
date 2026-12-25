// C.L.O.S.E.T. 4-button dropdown actions: Music switcher (playlist ready for owner tracks)
// and Dark mode toggle (sets data-theme="dark", ready for owner's dark theme design).
// Dialogue lines mirror server/aura/closet.py MENU_COPY.
import { S } from '../state.js';

const THEME_KEY = 'aura.theme';
const MUTE_KEY = 'aura.closet.muted';
const AUDIO_BASE = '/audio/closet/menu/';

// Soundtrack playlist cycled by C.L.O.S.E.T.'s Music button and voice commands.
export const MUSIC_TRACKS = [
  '/audio/music/ateliers-pulse.m4a',
  '/audio/music/ateliers-pulse-2.m4a',
  '/audio/music/atelier-secret-1.m4a',
  '/audio/music/atelier-secret-2.m4a',
  '/audio/music/runaway-ready-1.m4a',
  '/audio/music/stitch-by-stitch.m4a',
  '/audio/music/stitch-by-stitch-instrumental.m4a',
];

const TRACK_TITLES = [
  "Atelier's Pulse",
  "Atelier's Pulse II",
  'Atelier Secret',
  'Atelier Secret II',
  'Runaway Ready',
  'Stitch by Stitch',
  'Stitch by Stitch (Inst.)',
];

export function trackTitle(index = S.musicTrack) {
  return TRACK_TITLES[index] || 'Runway Beat';
}

const MENU_COPY = {
  music_switch: {
    clip: 'music_switch.mp3',
    face: 'verified',
    line: 'New tempo, darling. A proper runway demands a proper beat—walk like the front row is watching.',
  },
  music_off: {
    clip: 'music_off.mp3',
    face: 'retake',
    line: 'Silence in the atelier? Very minimalist. Very tortured genius. Bring me better tracks soon, darling.',
  },
  dark_mode_on: {
    clip: 'dark_mode_on.mp3',
    face: 'ready',
    line: 'Dimming the lights? Oh, dramatic. After-hours couture—now the silhouettes really whisper.',
  },
  dark_mode_off: {
    clip: 'dark_mode_off.mp3',
    face: 'idle',
    line: 'Back to full gallery lighting, darling. Nowhere to hide a bad seam now.',
  },
};

export const menuAudio = (key) => `${AUDIO_BASE}${key}.mp3`;

let voiceClip = null;
let bgMusic = null;

function isMuted() {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}

export function playMenuVoice(src) {
  if (!src || isMuted()) return;
  voiceClip?.pause();
  // a preloaded element plays at once; a fresh one has to fetch the clip first
  voiceClip = warmClips.get(src) || new Audio(src);
  try { voiceClip.currentTime = 0; } catch { /* not seekable yet */ }
  voiceClip.play().catch(() => { /* clip not uploaded yet or autoplay blocked */ });
}

// Fetch the clips he answers a call with before anyone calls, so the reply starts without a download.
const warmClips = new Map();
export function preloadMenuVoice(...sources) {
  if (typeof Audio === 'undefined') return;
  for (const src of sources) {
    if (!src || warmClips.has(src)) continue;
    const clip = new Audio();
    clip.preload = 'auto';
    clip.src = src;
    warmClips.set(src, clip);
  }
}

let ttsAbort = null;
const TTS_CACHE_MAX = 20;
const ttsBlobCache = new Map();

function rememberTtsUrl(key, url) {
  if (ttsBlobCache.has(key)) {
    const existing = ttsBlobCache.get(key);
    ttsBlobCache.delete(key);
    if (existing !== url) URL.revokeObjectURL(existing);
  }
  ttsBlobCache.set(key, url);
  while (ttsBlobCache.size > TTS_CACHE_MAX) {
    const [oldestKey, oldestUrl] = ttsBlobCache.entries().next().value;
    ttsBlobCache.delete(oldestKey);
    URL.revokeObjectURL(oldestUrl);
  }
}

// Speak dynamic C.L.O.S.E.T. lines via Python edge-tts endpoint, falling back silently to static audio or text.
export async function speakClosetLine(text, fallbackAudio = null, token = null) {
  if (!text || isMuted()) return false;
  if (!token) {
    if (fallbackAudio) playMenuVoice(fallbackAudio);
    return false;
  }
  const clean = String(text).replace(/\s+/g, ' ').trim().slice(0, 260);
  if (!clean) return false;
  try {
    if (ttsBlobCache.has(clean)) {
      playMenuVoice(ttsBlobCache.get(clean));
      return true;
    }
    ttsAbort?.abort();
    ttsAbort = new AbortController();
    const res = await fetch(`/api/closet/tts?text=${encodeURIComponent(clean)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: ttsAbort.signal,
    });
    if (res.status !== 200) {
      if (fallbackAudio) playMenuVoice(fallbackAudio);
      return false;
    }
    const blob = await res.blob();
    if (!blob.size) {
      if (fallbackAudio) playMenuVoice(fallbackAudio);
      return false;
    }
    const url = URL.createObjectURL(blob);
    rememberTtsUrl(clean, url);
    playMenuVoice(url);
    return true;
  } catch {
    if (fallbackAudio) playMenuVoice(fallbackAudio);
    return false;
  }
}

export function initTheme() {
  let dark = false;
  try { dark = localStorage.getItem(THEME_KEY) === 'dark'; } catch { /* private mode */ }
  S.darkMode = dark;
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = dark ? 'dark' : '';
  }
}

export function duckMusic(ducked) {
  if (bgMusic) bgMusic.volume = ducked ? 0.12 : 0.35;
}

export function stopMusic() {
  S.musicTrack = -1;
  if (bgMusic) {
    bgMusic.pause();
    bgMusic.currentTime = 0;
  }
  const { clip, face, line } = MENU_COPY.music_off;
  const audio = clip ? `${AUDIO_BASE}${clip}` : '';
  if (audio) playMenuVoice(audio);
  return { key: 'music_off', face, line, audio };
}

function playTrackAt(index) {
  S.musicTrack = index;
  bgMusic?.pause();
  if (S.musicTrack >= 0 && MUSIC_TRACKS[S.musicTrack]) {
    bgMusic = new Audio(MUSIC_TRACKS[S.musicTrack]);
    bgMusic.loop = true;
    bgMusic.volume = 0.35;
    bgMusic.play().catch(() => { /* autoplay blocked or missing file */ });
  }
  const key = S.musicTrack >= 0 ? 'music_switch' : 'music_off';
  const { clip, face, line } = MENU_COPY[key];
  const audio = clip ? `${AUDIO_BASE}${clip}` : '';
  if (audio) playMenuVoice(audio);
  const title = S.musicTrack >= 0 ? trackTitle(S.musicTrack) : '';
  return { key, face, line, audio, title };
}

export function toggleMusic() {
  const count = MUSIC_TRACKS.length;
  const next = count > 0 ? (S.musicTrack + 1 >= count ? -1 : S.musicTrack + 1) : (S.musicTrack >= 0 ? -1 : 0);
  return playTrackAt(next);
}

export function nextMusic() {
  const count = MUSIC_TRACKS.length;
  if (!count) return playTrackAt(-1);
  const next = S.musicTrack < 0 ? 0 : (S.musicTrack + 1) % count;
  return playTrackAt(next);
}

export function prevMusic() {
  const count = MUSIC_TRACKS.length;
  if (!count) return playTrackAt(-1);
  const prev = S.musicTrack <= 0 ? count - 1 : S.musicTrack - 1;
  return playTrackAt(prev);
}

export function toggleDarkMode() {
  S.darkMode = !S.darkMode;
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = S.darkMode ? 'dark' : '';
  }
  try { localStorage.setItem(THEME_KEY, S.darkMode ? 'dark' : 'light'); } catch { /* private mode */ }
  const key = S.darkMode ? 'dark_mode_on' : 'dark_mode_off';
  const { clip, face, line } = MENU_COPY[key];
  const audio = clip ? `${AUDIO_BASE}${clip}` : '';
  if (audio) playMenuVoice(audio);
  return { key, face, line, audio };
}
