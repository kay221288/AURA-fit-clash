// C.L.O.S.E.T.'s voice: a recorded clip per fixed line (scripts/closet_voice.py), played when the
// line appears. No clip (a line naming a piece, or written live by a scan) means he stays quiet.
import CLOSET from './closetLines.json';
import { t } from './i18n.js';

// Only fixed lines are recorded; asking for any other clip would log a 404.
const strings = (node) => (typeof node === 'string' ? [node] : Object.entries(node).filter(([k]) => k !== 'pendingVoice').flatMap(([, v]) => strings(v)));
const PENDING = new Set(CLOSET.pendingVoice || []);
const RECORDED = new Set(strings(CLOSET).filter((line) => !line.includes('{') && !PENDING.has(line)));
const EXTRA_CLIPS = {
  "It's 清華 Fashion Week. I have eleven minutes for you. Use them.": '/audio/closet/menu/look_fashion_nthu_1.mp3',
  "清華 Fashion Week. I've seen better. Today, even.": '/audio/closet/menu/look_fashion_nthu_2.mp3',
  "The front row is watching, darling. Don't you dare say 'comfy'.": '/audio/closet/menu/look_fashion_1.mp3',
  'Past midnight, darling. Only vampires and interns get dressed now. Which are you?': '/audio/closet/menu/look_midnight_1.mp3',
  'Do you know what time it is? My beauty sleep is a full-time job.': '/audio/closet/menu/look_midnight_2.mp3',
  'Wake me for couture or catastrophe. This is neither.': '/audio/closet/menu/look_midnight_3.mp3',
  'Need me, darling? Press this button—or just call me with the microphone.': '/audio/closet/menu/tutorial_call_closet.mp3',
  'An empty archive? Minimalism has gone too far, darling. Upload your staples.': '/audio/closet/menu/audit_empty.mp3',
  'Gorgeous silhouettes, zero shoes. Are we floating down the runway barefoot?': '/audio/closet/menu/audit_no_shoes.mp3',
  'Pick at least two pieces, darling—one garment is a monologue, not an outfit.': '/audio/closet/menu/critic_need_two.mp3',
  'Pick at least two pieces, darling.': '/audio/closet/menu/critic_need_two.mp3',
  'No pieces in your archive yet, darling.': '/audio/closet/menu/history_empty.mp3',
  "No repeat offenders this week—you're actually rotating your archive. Shocking.": '/audio/closet/menu/history_no_repeats.mp3',
  'Your archive is empty, darling. Upload a few pieces before demanding couture.': '/audio/closet/menu/style_empty.mp3',
};
const KEY = 'aura.closet.muted';
let muted = false; let said = ''; let clip = null;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }

// The same hash as scripts/closet_voice.py.
const file = (line) => { let h = 0; for (const ch of line) h = (h * 31 + ch.codePointAt(0)) >>> 0; return `/voice/${h.toString(36)}.mp3`; };

// A speaker: waves while he talks, a cross while muted (closet.css reads aria-pressed).
const SPEAKER = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3L12 5v14l-5-4.5H4z"/><path class="mute-waves" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/><path class="mute-cross" d="m16 9.5 5 5m0-5-5 5"/></svg>';
export const muteButton = () => `<button type="button" class="closet-mute" data-action="closet-mute" aria-label="${t('closet.muteAria', 'Mute C.L.O.S.E.T.')}" aria-pressed="${muted}">${SPEAKER}</button>`;

export function toggleMute() {
  muted = !muted;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* private mode */ }
  clip?.pause(); if (muted) said = '';
  for (const node of document.querySelectorAll('.closet-mute')) node.setAttribute('aria-pressed', muted);
}

export function speakLineAndWait(line, { minMs = 2100, fallbackMs = 3200, maxMs = 9500, tailMs = 320 } = {}) {
  const minDelay = new Promise((resolve) => setTimeout(resolve, minMs));
  const src = EXTRA_CLIPS[line] || (RECORDED.has(line) ? file(line) : '');
  said = line;
  clip?.pause();
  if (!src || muted || navigator.userActivation?.hasBeenActive === false) {
    return Promise.all([minDelay, new Promise((resolve) => setTimeout(resolve, fallbackMs))]).then(() => {});
  }
  const speechDone = new Promise((resolve) => {
    let settled = false;
    const finish = (delay = 0) => {
      if (settled) return;
      settled = true;
      clearTimeout(cap);
      if (delay > 0) setTimeout(resolve, delay);
      else resolve();
    };
    let cap = setTimeout(() => finish(0), maxMs);
    const audio = new Audio(src);
    clip = audio;
    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        clearTimeout(cap);
        cap = setTimeout(() => finish(0), Math.max(maxMs, Math.ceil(audio.duration * 1000) + 2500));
      }
    }, { once: true });
    audio.addEventListener('ended', () => finish(tailMs), { once: true });
    audio.addEventListener('error', () => finish(0), { once: true });
    audio.play().catch(() => {
      clearTimeout(cap);
      setTimeout(() => finish(0), Math.max(0, fallbackMs - minMs));
    });
  });
  return Promise.all([minDelay, speechDone]).then(() => {});
}

function listen() {
  const node = document.querySelector('.coach-guide.is-saying .closet-line') || document.querySelector('.closet-stage .closet-line') || document.querySelector('.closet-called .closet-line') || document.querySelector('.sanctum-speech.is-visible');
  const line = node?.dataset?.voiceLine || node?.textContent || '';
  if (line === said) return;
  said = line; clip?.pause();
  const src = EXTRA_CLIPS[line] || (RECORDED.has(line) ? file(line) : '');
  // Browsers only allow sound after the player has tapped or typed.
  if (!src || muted || navigator.userActivation?.hasBeenActive === false) return;
  clip = new Audio(src);
  clip.play().catch(() => { /* blocked or offline: the line is on screen anyway */ });
}

if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
  new MutationObserver(listen).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-voice-line', 'class'] });
}
