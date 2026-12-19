// Hands-free "Hey C.L.O.S.E.T." voice activation (Web Speech API) + natural-language intent parser.
// Mirrors server/aura/closet.py parse_voice_command so natural requests like
// "Hey CLOSET, dress me in pink today" or "give me some clothes" work smoothly.
import { S } from '../state.js';
import { duckMusic, playMenuVoice, preloadMenuVoice } from './closetMenu.js';

const AUDIO_BASE = '/audio/closet/menu/';
const WAKE_RE = /\b(?:hey|hi|hello|ok|okay|a)?\s*(?:c\.?\s*l\.?\s*o\.?\s*s\.?\s*e\.?\s*t\.?|closet|closest|close it|clauset|clozet|claus it|claws it|cosette)\b[,.:!?]?\s*/i;

const VOICE_COLORS = [
  'pink', 'black', 'white', 'ivory', 'cream', 'navy', 'blue', 'red', 'burgundy',
  'crimson', 'green', 'olive', 'beige', 'camel', 'brown', 'grey', 'gray',
  'charcoal', 'yellow', 'gold', 'purple', 'lavender', 'orange', 'rust', 'denim',
];

const VOICE_CATEGORIES = {
  dress: 'dress', gown: 'dress', slip: 'dress',
  coat: 'outerwear', jacket: 'outerwear', blazer: 'outerwear', outerwear: 'outerwear',
  shoes: 'shoes', boots: 'shoes', heels: 'shoes', loafers: 'shoes', sneakers: 'shoes',
  top: 'top', shirt: 'top', tee: 'top', sweater: 'top', knit: 'top', blouse: 'top',
  pants: 'bottom', trousers: 'bottom', jeans: 'bottom', skirt: 'bottom', shorts: 'bottom',
};

const VOICE_MOODS = [
  ['all-black', ['all black', 'all-black', 'noir', 'monochrome black']],
  ['monochrome', ['monochrome', 'tonal', 'one color', 'single color']],
  ['quiet-luxury', ['quiet luxury', 'old money', 'minimalist', 'minimal', 'clean', 'capsule']],
  ['date-night', ['date night', 'date', 'dinner', 'evening', 'romantic', 'night out', 'party', 'cocktail']],
  ['office', ['office', 'work', 'meeting', 'business', 'corporate', 'interview', 'smart']],
  ['rainy-day', ['rainy day', 'rainy', 'wet', 'storm']],
  ['casual', ['casual', 'weekend', 'errands', 'chill', 'relaxed', 'coffee', 'everyday']],
];

const NEUTRAL_SHADES = new Set(['black', 'charcoal', 'grey', 'gray', 'white', 'ivory', 'cream', 'beige', 'camel', 'brown', 'navy', 'denim']);

export const VOICE_REPLY = {
  wake: { line: "You rang? What's the fashion emergency?", face: 'ready', audio: `${AUDIO_BASE}voice_wake.mp3` },
  colorMissing: { line: "Not a single piece in that shade in your archive, darling. Upload one and I'll work miracles.", face: 'judging', audio: `${AUDIO_BASE}voice_color_missing.mp3` },
  unknown: { line: 'Speak clearly, darling—ask me for weather, an outfit, music, or dark mode.', face: 'retake', audio: `${AUDIO_BASE}voice_unknown.mp3` },
};

export function voiceSupported() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function parseVoiceCommand(transcript) {
  let text = String(transcript || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!text) return { intent: 'wake' };

  const m = text.match(WAKE_RE);
  if (m) {
    text = text.slice(m.index + m[0].length).replace(/^[,.:!?\s]+/, '').trim();
    if (!text) return { intent: 'wake' };
  }

  // Secret lines for the empty Clash mirror (app.js checks the page): "who is the most stylish
  // of them all?" and "I love you". Speech often hears "stylish" as "stylist".
  if (/\bwho(?:'s| is)?\b.*\b(?:(?:most|best)\b.*\b(?:styl\w*|fashion\w*|fair\w*|chic)|fairest)\b.*\bthem all\b/.test(text)) return { intent: 'mirror' };
  if (/\bi love (?:you|u)\b/.test(text)) return { intent: 'love' };
  if (/\b(bye|go away|dismiss|leave|shoo|close closet|shut up)\b/.test(text)) return { intent: 'dismiss' };
  if (/(dark mode|lights off|dim the lights|night mode)/.test(text)) return { intent: 'dark', value: true };
  if (/(light mode|lights on|day mode|bright mode)/.test(text)) return { intent: 'dark', value: false };
  if (/\b(music|song|track|playlist|soundtrack|beat|audio)\b/.test(text)) {
    if (/\b(stop|close|shut|pause|off|mute|quiet|silence|kill|end)\b/.test(text)) return { intent: 'music', action: 'stop' };
    if (/\b(previous|prev|back|last)\b/.test(text)) return { intent: 'music', action: 'prev' };
    if (/\b(next|skip|another|change)\b/.test(text)) return { intent: 'music', action: 'next' };
    return { intent: 'music', action: 'next' };
  }
  if (/^(?:please\s+)?(?:stop|stop it|stop playing|pause|mute|silence|turn it off|shut it off)(?:\s+please)?$/.test(text)) {
    return { intent: 'music', action: 'stop', bare: true };
  }
  if (/(audit my closet|audit closet|audit wardrobe|capsule audit|what am i missing|closet gap|\baudit\b)/.test(text)) return { intent: 'audit' };
  if (/(repeat offender|overworn|overwearing|wear too much)/.test(text)) return { intent: 'history', mode: 'repeat' };
  if (/(comeback|forgotten|unworn|back of my closet|neglected)/.test(text)) return { intent: 'history', mode: 'comeback' };
  if (/(critique|color harmony|does this match|judge my look|ask closet)/.test(text)) return { intent: 'critic' };

  const matchPage = (t) => {
    if (/\b(leaderboard|ranks|ranking|top picks|hall of mirrors)\b/.test(t)) return 'Leaderboard';
    if (/\b(wardrobe|archive|my clothes|closet page)\b/.test(t)) return 'Wardrobe';
    if (/\b(learn|lesson|lessons|school|academy|chapter|exam|study|course)\b/.test(t)) return 'Learn';
    if (/\b(clash|battle|duel|duels|vote|voting|runway)\b/.test(t)) return 'Battle';
    if (/\b(profile|my page|diary|style diary|streak|trophy|cabinet|account)\b/.test(t)) return 'Profile';
    return null;
  };
  if (/(go to |open |show me |switch to |take me to |bring me to |head to )/.test(text)) {
    const view = matchPage(text) || (/\bme\b/.test(text) ? 'Profile' : null);
    if (view) return { intent: 'navigate', view };
  }

  const moodEntry = VOICE_MOODS.find(([, kws]) => kws.some((kw) => text.includes(kw)));
  const mood = moodEntry ? moodEntry[0] : null;
  if (mood !== 'rainy-day' && (/\b(weather|forecast|rain|raining|temperature|umbrella)\b|cold outside|hot outside/.test(text))) return { intent: 'weather' };

  // Any mention of a page redirects there and brings C.L.O.S.E.T. along.
  const pageView = matchPage(text);
  if (pageView) return { intent: 'navigate', view: pageView };

  const padded = ` ${text.replace(/[^a-z0-9\s]/g, ' ')} `;
  const catPadded = ` ${text.replace(/\bdress me\b/g, 'style me').replace(/[^a-z0-9\s]/g, ' ')} `;
  const color = VOICE_COLORS.find((c) => padded.includes(` ${c} `)) || null;
  const catEntry = Object.entries(VOICE_CATEGORIES).find(([kw]) => catPadded.includes(` ${kw} `));
  const category = catEntry ? catEntry[1] : null;
  const dressRe = /\b(dress|outfit|clothes|wear|style|fit|give me|pick|pull|look|something)\b/;
  if (mood || color || category || dressRe.test(text)) {
    const res = { intent: 'dress', color, category };
    if (mood) res.mood = mood;
    return res;
  }

  return { intent: 'unknown', raw: text };
}

// Build an outfit anchored on the requested mood/color/category from the player's wardrobe (demo/offline fallback).
export function pickStyledLook(wardrobe, { mood = null, color = null, category = null } = {}) {
  const items = wardrobe || [];
  const of = (kind) => items.filter((i) => String(i.category || '').toLowerCase() === kind);
  const matchesColor = (item) => !color || `${item.color || ''} ${item.name || ''}`.toLowerCase().includes(color);
  const matchesCat = (item) => !category || String(item.category || '').toLowerCase() === category;
  const matchesMood = (item) => {
    const shade = String(item.color || item.name || '').toLowerCase();
    if (mood === 'all-black') return shade.includes('black') || shade.includes('charcoal');
    if (mood === 'quiet-luxury') return [...NEUTRAL_SHADES].some((n) => shade.includes(n));
    return true;
  };

  const hero = items.find((i) => matchesColor(i) && matchesCat(i) && matchesMood(i));
  if (!hero) {
    const label = mood || color || 'that shade';
    return {
      ok: false,
      itemIds: [],
      line: `Not a single ${label} piece in this archive, darling. Upload one and I'll work miracles.`,
      audio: VOICE_REPLY.colorMissing.audio,
      face: 'judging',
    };
  }

  const cat = String(hero.category || '').toLowerCase();
  const chosen = [hero];
  const addOther = (kind) => {
    const found = of(kind).find((i) => i.id !== hero.id && (mood !== 'all-black' && mood !== 'quiet-luxury' ? true : matchesMood(i)))
      || of(kind).find((i) => i.id !== hero.id);
    if (found) chosen.push(found);
  };
  if (cat === 'top') addOther('bottom');
  else if (cat === 'bottom') addOther('top');
  else if (cat !== 'dress') {
    if (of('dress').length) addOther('dress');
    else { addOther('top'); addOther('bottom'); }
  }
  if (mood === 'rainy-day' || mood === 'office') addOther('outerwear');
  if (cat !== 'shoes') addOther('shoes');

  const label = [mood, color, category || cat].filter(Boolean).join(' ');
  return {
    ok: true,
    itemIds: chosen.map((i) => i.id),
    line: `Pulled ${chosen.map((i) => i.name).slice(0, 3).join(' + ')} for your ${label} mood, darling. You're welcome.`,
    face: 'verified',
  };
}

let chimeCtx = null;
function playWakeChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    chimeCtx ||= new Ctx(); // one context for every call: building a new one each time costs the first notes
    const ctx = chimeCtx;
    if (ctx.state === 'suspended') ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.24);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch { /* audio context blocked */ }
}

let recognition = null;
let awakeTimer = 0;
let heardTimer = 0;
let restartTimer = 0;
let handlerRef = null;
let paintRef = null;

function setAwake(on) {
  clearTimeout(awakeTimer);
  S.voiceAwake = on;
  duckMusic(on || S.voiceListening);
  if (on) {
    awakeTimer = setTimeout(() => { S.voiceAwake = false; duckMusic(S.voiceListening); paintRef?.(); }, 12000);
  }
  paintRef?.();
}

export function showPill(text) {
  showHeard(text);
}

function showHeard(text) {
  clearTimeout(heardTimer);
  S.voiceHeard = text;
  paintRef?.();
  heardTimer = setTimeout(() => { S.voiceHeard = ''; paintRef?.(); }, 3200);
}

// Pick the best alternative from Web Speech API's N-best list: prefer one with a wake word or clear intent.
function pickBestTranscript(alternatives) {
  const list = alternatives.map((t) => String(t || '').trim()).filter(Boolean);
  if (!list.length) return '';
  for (const t of list) {
    if (WAKE_RE.test(t)) return t;
  }
  for (const t of list) {
    const cmd = parseVoiceCommand(t);
    if (cmd.intent !== 'unknown' && cmd.intent !== 'wake') return t;
  }
  return list[0];
}

function handleTranscript(transcript) {
  const clean = Array.isArray(transcript) ? pickBestTranscript(transcript) : String(transcript || '').trim();
  if (!clean) return;
  const hasWake = WAKE_RE.test(clean);
  const cmd = parseVoiceCommand(clean);
  const directCmd = (cmd.intent === 'music' && (!cmd.bare || S.musicTrack >= 0)) || cmd.intent === 'dark' || cmd.intent === 'dismiss';
  // Accept if wake word spoken, already awake, C.L.O.S.E.T. is open on screen (with a known command), or an unambiguous direct command.
  if (!hasWake && !S.voiceAwake && !(S.closetCalled && cmd.intent !== 'unknown' && cmd.intent !== 'wake') && !directCmd) return;

  showHeard(clean);
  if (cmd.intent === 'wake') {
    playWakeChime();
    playMenuVoice(VOICE_REPLY.wake.audio);
    setAwake(true);
    handlerRef?.(cmd);
    return;
  }
  setAwake(false);
  handlerRef?.(cmd);
}

export function initVoiceCommands(onCommand, paint) {
  handlerRef = onCommand;
  paintRef = paint;
  preloadMenuVoice(VOICE_REPLY.wake.audio, VOICE_REPLY.unknown.audio, VOICE_REPLY.colorMissing.audio);
  if (typeof window !== 'undefined') {
    window.__closetVoiceSimulate = (text) => handleTranscript(text);
  }
}

export function stopVoiceListening() {
  clearTimeout(restartTimer);
  restartTimer = 0;
  S.voiceListening = false;
  setAwake(false);
  duckMusic(false);
  const rec = recognition;
  recognition = null;
  try { rec?.stop(); } catch { /* already stopped */ }
  paintRef?.();
}

function startRecognizer(onError, retryMs = 260) {
  if (!S.voiceListening) return false;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new SR();
  rec.continuous = true;
  rec.interimResults = true; // hear the wake word as it is spoken, not after the pause that ends the sentence
  rec.maxAlternatives = 3;
  rec.lang = 'en-US';
  recognition = rec;
  const wokenEarly = new Set(); // result indexes whose wake word was already answered from an interim guess

  rec.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const res = event.results[i];
      const alts = [];
      for (let j = 0; j < res.length; j += 1) alts.push(res[j]?.transcript || '');
      if (!res.isFinal) {
        // only a bare "hey closet" is acted on early; anything with a request waits for the final text
        if (!wokenEarly.has(i) && !S.voiceAwake && alts.some((t) => WAKE_RE.test(t) && parseVoiceCommand(t).intent === 'wake')) {
          wokenEarly.add(i);
          handleTranscript(alts);
        }
        continue;
      }
      if (wokenEarly.delete(i) && alts.every((t) => !WAKE_RE.test(t) || parseVoiceCommand(t).intent === 'wake')) continue; // already answered
      handleTranscript(alts);
    }
  };
  rec.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      stopVoiceListening();
      onError?.('Microphone permission was denied.');
    }
  };
  rec.onend = () => {
    if (!S.voiceListening || recognition !== rec) return;
    // Always restart on a fresh instance after a short tick so Chrome/Safari never get stuck in InvalidStateError.
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
      if (S.voiceListening) startRecognizer(onError, Math.min(retryMs * 1.5, 1500));
    }, retryMs);
  };
  try {
    rec.start();
    return true;
  } catch {
    if (S.voiceListening) {
      clearTimeout(restartTimer);
      restartTimer = setTimeout(() => {
        if (S.voiceListening) startRecognizer(onError, Math.min(retryMs * 1.5, 1500));
      }, retryMs);
      return true;
    }
    return false;
  }
}

export function toggleVoiceListening(onError) {
  if (S.voiceListening) {
    stopVoiceListening();
    return false;
  }
  if (!voiceSupported()) {
    onError?.('Voice activation is supported in Chrome, Edge, and Safari.');
    return false;
  }
  S.voiceListening = true;
  duckMusic(true);
  paintRef?.();
  if (!startRecognizer(onError)) {
    stopVoiceListening();
    onError?.('Could not start microphone.');
    return false;
  }
  return true;
}
