// C.L.O.S.E.T. Weather Stylist for the Digital Wardrobe page (mirrored in server/aura/closet.py).
// Live weather comes from Open-Meteo (free, no API key), using browser geolocation with fallback to Hsinchu/Taipei.
import { S } from '../state.js';
import { isDemo } from './demoStore.js';

const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast';
const FALLBACK = { lat: 24.80, lon: 120.97, place: 'Hsinchu' };
const AUDIO_BASE = '/audio/closet/weather/';
const MUTE_KEY = 'aura.wardrobe.weather.muted';
const FRESH_MS = 600_000;
const SILENT_WAV = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const COPY = {
  rain_ok: {
    clip: 'weather_rain_ok.mp3',
    line: "It's pouring outside, darling, and we are NOT doing wet-dog chic. Grab this outerwear and closed shoes—consider it a fashion forecast.",
  },
  cold_ok: {
    clip: 'weather_cold_ok.mp3',
    line: 'Winter is coming, honey, and the wind is disrespectful. Layer this jacket over your top before you freeze to death.',
  },
  hot_ok: {
    clip: 'weather_hot_ok.mp3',
    line: 'Thirty-two degrees and blazing. Some like it hot, darling, I prefer breathable. Throw on this light fit and survive.',
  },
  missing_coat: {
    clip: 'weather_missing_coat.mp3',
    line: 'It’s freezing out there and you have ZERO jackets in this archive? Honey, I am not letting you end up like Jack on that floating door. Upload a coat, now.',
  },
  missing_shoes: {
    clip: 'weather_missing_shoes.mp3',
    line: 'Torrential rain, darling, and not a single pair of proper boots? Click your heels all you want, we are NOT in Kansas anymore. Upload real footwear.',
  },
  missing_general: {
    clip: 'weather_missing_general.mp3',
    line: 'I checked the weather, I checked your racks, and… nothing fits? Ugh, as if! Groundbreaking. Feed my archive before you step outside looking tragic.',
  },
};

const STATE_LABEL = { rain: 'Rainy', cold: 'Chilly', hot: 'Warm & dry' };

let audioClip = null;
let inFlight = null;

function readMuted() {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}

export function classifyWeather({ temp, wind = 0, precipitation = 0, code = 0 }) {
  if (precipitation > 0 || code >= 51) return 'rain';
  if (temp < 19 || wind > 25) return 'cold';
  return 'hot';
}

const ICON_BASE = '/weather/icons/';

export function weatherIconInfo({ temp = 24, wind = 0, precipitation = 0, code = 0, isDay = 1 } = {}) {
  const c = Number(code) || 0;
  const w = Number(wind) || 0;
  const p = Number(precipitation) || 0;
  const night = Number(isDay) === 0;
  let icon = 'sunny';
  let condition = 'Clear';

  if (c >= 95) {
    icon = 'storm';
    condition = 'Storm';
  } else if ((c >= 71 && c <= 77) || c === 85 || c === 86) {
    icon = 'snow';
    condition = 'Snow';
  } else if (c === 63 || c === 65 || c === 67 || c === 81 || c === 82 || p >= 3) {
    icon = 'heavy-rain';
    condition = 'Heavy rain';
  } else if (p > 0 || (c >= 51 && c <= 67) || c === 80) {
    icon = 'light-rain';
    condition = 'Light rain';
  } else if (c === 45 || c === 48) {
    icon = 'fog';
    condition = 'Foggy';
  } else if (night) {
    icon = c >= 2 ? 'cloudy-night' : 'clear-night';
    condition = c >= 2 ? 'Cloudy night' : 'Clear night';
  } else if (w >= 25) {
    icon = 'windy';
    condition = 'Windy';
  } else if (c === 3) {
    icon = 'cloudy';
    condition = 'Cloudy';
  } else if (c === 1 || c === 2) {
    icon = 'partly-cloudy';
    condition = 'Partly cloudy';
  } else if (w >= 15 || temp < 19) {
    icon = 'sunny-wind';
    condition = 'Clear';
  }

  return { icon, src: `${ICON_BASE}${icon}.webp`, condition };
}

export function matchWardrobeWeather(items, forecast) {
  const state = classifyWeather(forecast);
  const byKind = {};
  for (const item of items || []) {
    const kind = String(item.category || '').toLowerCase();
    (byKind[kind] ||= []).push(item);
  }
  const pick = (kind) => byKind[kind]?.[0] || null;
  const outerwear = pick('outerwear');
  const shoes = pick('shoes');
  const top = pick('top');
  const bottom = pick('bottom');
  const dress = pick('dress');

  const missing = [];
  const pieces = [];

  if (state === 'rain') {
    if (!outerwear) missing.push('outerwear');
    if (!shoes) missing.push('shoes');
    if (!missing.length) {
      pieces.push(outerwear);
      if (dress) pieces.push(dress);
      else if (top && bottom) pieces.push(top, bottom);
      else if (top) pieces.push(top);
      pieces.push(shoes);
    }
  } else if (state === 'cold') {
    for (const req of ['outerwear', 'top', 'bottom', 'shoes']) if (!pick(req)) missing.push(req);
    if (!missing.length) {
      pieces.push(outerwear, top, bottom, shoes);
    }
  } else {
    if (dress) pieces.push(dress);
    else if (top && bottom) pieces.push(top, bottom);
    else missing.push(top ? 'bottom' : 'top or dress');
    if (!shoes) missing.push('shoes');
    if (!missing.length) pieces.push(shoes);
  }

  if (!missing.length) {
    const { clip, line } = COPY[`${state}_ok`];
    return { state, label: STATE_LABEL[state], ok: true, mood: 'verified', pieces, missing, line, audio: `${AUDIO_BASE}${clip}` };
  }
  const onlyShoes = missing.length === 1 && missing[0] === 'shoes';
  const key = missing.includes('outerwear')
    ? 'missing_coat'
    : (onlyShoes || (state === 'rain' && missing.includes('shoes')))
      ? 'missing_shoes'
      : 'missing_general';
  const { clip, line } = COPY[key];
  return { state, label: STATE_LABEL[state], ok: false, mood: 'judging', pieces: [], missing, line, audio: `${AUDIO_BASE}${clip}` };
}

const INITIAL_QUERY = typeof location !== 'undefined' ? location.search : '';

function demoOverride() {
  if (!isDemo) return null;
  const q = new URLSearchParams((typeof location !== 'undefined' && location.search) || INITIAL_QUERY);
  if (!q.has('wtemp') && !q.has('wcode') && !q.has('wprecip') && !q.has('wwind') && !q.has('wisday')) return null;
  return {
    temp: Number(q.get('wtemp') ?? 24),
    wind: Number(q.get('wwind') ?? 8),
    precipitation: Number(q.get('wprecip') ?? 0),
    code: Number(q.get('wcode') ?? 0),
    isDay: q.has('wisday') ? Number(q.get('wisday')) : 1,
    place: q.get('wplace') || FALLBACK.place,
  };
}

function getCoords() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(FALLBACK);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(FALLBACK), 3500);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { clearTimeout(timer); resolve({ lat: Number(coords.latitude.toFixed(2)), lon: Number(coords.longitude.toFixed(2)), place: 'Local' }); },
      () => { clearTimeout(timer); resolve(FALLBACK); },
      { timeout: 3200, maximumAge: 600000 },
    );
  });
}

export function getDemoWeather() {
  const override = demoOverride();
  if (!override) return null;
  if (!S.wardrobeWeather || S.wardrobeWeather.status !== 'ready') {
    S.wardrobeWeather = { status: 'ready', ...override, fetchedAt: Date.now(), muted: readMuted(), audioNote: '' };
  }
  return S.wardrobeWeather;
}

export function isWeatherFresh(w = S.wardrobeWeather) {
  return Boolean(w && w.status === 'ready' && (!w.fetchedAt || Date.now() - w.fetchedAt < FRESH_MS));
}

export async function loadWardrobeWeather(paint, { force = false } = {}) {
  if (isWeatherFresh() && !force) return S.wardrobeWeather;
  if (inFlight && !force) return inFlight;

  const muted = S.wardrobeWeather ? Boolean(S.wardrobeWeather.muted) : readMuted();
  const override = demoOverride();
  if (override) {
    S.wardrobeWeather = { status: 'ready', ...override, fetchedAt: Date.now(), muted, audioNote: '' };
    if (force) paint?.();
    return S.wardrobeWeather;
  }

  S.wardrobeWeather = { ...(S.wardrobeWeather || {}), status: 'loading', muted, audioNote: '' };
  if (force) paint?.();

  inFlight = (async () => {
    try {
      const { lat, lon, place } = await getCoords();
      const params = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        current: 'temperature_2m,wind_speed_10m,precipitation,weather_code,is_day',
        timezone: 'auto',
      });
      const res = await fetch(`${OPEN_METEO}?${params}`);
      if (!res.ok) throw new Error(`Forecast HTTP ${res.status}`);
      const data = await res.json();
      const cur = data?.current || {};
      S.wardrobeWeather = {
        status: 'ready',
        temp: Math.round(Number(cur.temperature_2m ?? 24)),
        wind: Math.round(Number(cur.wind_speed_10m ?? 0)),
        precipitation: Number(cur.precipitation ?? 0),
        code: Number(cur.weather_code ?? 0),
        isDay: cur.is_day == null ? 1 : Number(cur.is_day),
        place,
        fetchedAt: Date.now(),
        muted: S.wardrobeWeather?.muted ?? muted,
        audioNote: '',
      };
    } catch {
      S.wardrobeWeather = {
        status: 'ready',
        temp: 24,
        wind: 10,
        precipitation: 0,
        code: 0,
        isDay: 1,
        place: `${FALLBACK.place} (offline)`,
        fetchedAt: Date.now(),
        muted: S.wardrobeWeather?.muted ?? muted,
        audioNote: '',
      };
    } finally {
      inFlight = null;
      paint?.();
    }
    return S.wardrobeWeather;
  })();

  return inFlight;
}

export function primeWeatherAudio() {
  const muted = S.wardrobeWeather ? Boolean(S.wardrobeWeather.muted) : readMuted();
  if (typeof Audio === 'undefined' || muted) return;
  if (!audioClip) audioClip = new Audio();
  try {
    audioClip.muted = true;
    audioClip.src = SILENT_WAV;
    const p = audioClip.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (audioClip?.src === SILENT_WAV) audioClip.pause();
        if (audioClip) audioClip.muted = false;
      }).catch(() => {
        if (audioClip) audioClip.muted = false;
      });
    }
  } catch {
    if (audioClip) audioClip.muted = false;
  }
}

export function stopWeatherAudio() {
  if (!audioClip) return;
  try {
    audioClip.pause();
    audioClip.currentTime = 0;
  } catch { /* not seekable */ }
}

export function playWeatherAudio(src, paint, { auto = false } = {}) {
  if (!src || typeof Audio === 'undefined') return;
  if (auto && S.wardrobeWeather?.muted) return;
  if (!auto && S.wardrobeWeather?.muted) {
    S.wardrobeWeather.muted = false;
    try { localStorage.setItem(MUTE_KEY, '0'); } catch { /* private mode */ }
  }
  if (!audioClip) audioClip = new Audio();
  audioClip.pause();
  audioClip.muted = false;
  audioClip.src = src;
  try { audioClip.currentTime = 0; } catch { /* not seekable yet */ }
  if (S.wardrobeWeather) S.wardrobeWeather.audioNote = '';
  audioClip.play().catch((err) => {
    if (err?.name === 'AbortError' || (auto && err?.name === 'NotAllowedError')) return;
    if (!auto && S.wardrobeWeather) {
      S.wardrobeWeather.audioNote = 'Voice clip not uploaded yet.';
      paint?.();
    }
  });
  paint?.();
}

export function toggleWeatherMute(src, paint) {
  if (!S.wardrobeWeather) return;
  const next = !S.wardrobeWeather.muted;
  S.wardrobeWeather.muted = next;
  S.wardrobeWeather.audioNote = '';
  try { localStorage.setItem(MUTE_KEY, next ? '1' : '0'); } catch { /* private mode */ }
  if (next) {
    audioClip?.pause();
    paint?.();
  } else if (src) {
    playWeatherAudio(src, paint);
  } else {
    paint?.();
  }
}
