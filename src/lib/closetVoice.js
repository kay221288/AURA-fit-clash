// C.L.O.S.E.T.'s voice: a recorded clip per fixed line (scripts/closet_voice.py), played when the
// line appears. No clip (a line naming a piece, or written live by a scan) means he stays quiet.
import CLOSET from './closetLines.json';

// Only fixed lines are recorded; asking for any other clip would log a 404.
const strings = (node) => (typeof node === 'string' ? [node] : Object.entries(node).filter(([k]) => k !== 'pendingVoice').flatMap(([, v]) => strings(v)));
const PENDING = new Set(CLOSET.pendingVoice || []);
const RECORDED = new Set(strings(CLOSET).filter((line) => !line.includes('{') && !PENDING.has(line)));
const EXTRA_CLIPS = {
  "It's 清華 Fashion Week. I have eleven minutes for you. Use them.": '/audio/closet/menu/look_fashion_nthu_1.mp3',
  "清華 Fashion Week. I've seen better. Today, even.": '/audio/closet/menu/look_fashion_nthu_2.mp3',
};
const KEY = 'aura.closet.muted';
let muted = false; let said = ''; let clip = null;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }

// The same hash as scripts/closet_voice.py.
const file = (line) => { let h = 0; for (const ch of line) h = (h * 31 + ch.codePointAt(0)) >>> 0; return `/voice/${h.toString(36)}.mp3`; };

// A speaker: waves while he talks, a cross while muted (closet.css reads aria-pressed).
const SPEAKER = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3L12 5v14l-5-4.5H4z"/><path class="mute-waves" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/><path class="mute-cross" d="m16 9.5 5 5m0-5-5 5"/></svg>';
export const muteButton = () => `<button type="button" class="closet-mute" data-action="closet-mute" aria-label="Mute C.L.O.S.E.T." aria-pressed="${muted}">${SPEAKER}</button>`;

export function toggleMute() {
  muted = !muted;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* private mode */ }
  clip?.pause(); if (muted) said = '';
  for (const node of document.querySelectorAll('.closet-mute')) node.setAttribute('aria-pressed', muted);
}

function listen() {
  const line = (document.querySelector('.coach-guide.is-saying .closet-line') || document.querySelector('.closet-stage .closet-line') || document.querySelector('.closet-called .closet-line') || document.querySelector('.sanctum-speech.is-visible'))?.textContent || '';
  if (line === said) return;
  said = line; clip?.pause();
  const src = EXTRA_CLIPS[line] || (RECORDED.has(line) ? file(line) : '');
  // Browsers only allow sound after the player has tapped or typed.
  if (!src || muted || navigator.userActivation?.hasBeenActive === false) return;
  clip = new Audio(src);
  clip.play().catch(() => { /* blocked or offline: the line is on screen anyway */ });
}

if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
  new MutationObserver(listen).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
}
