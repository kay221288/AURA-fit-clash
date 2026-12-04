// C.L.O.S.E.T.'s voice: a recorded clip per fixed line (scripts/closet_voice.py), played when the
// line appears. No clip (a line naming a piece, or written live by a scan) means he stays quiet.
import CLOSET from './closetLines.json';

// Only fixed lines are recorded; asking for any other clip would log a 404.
const strings = (node) => (typeof node === 'string' ? [node] : Object.values(node).flatMap(strings));
const RECORDED = new Set(strings(CLOSET).filter((line) => !line.includes('{')));
const KEY = 'aura.closet.muted';
let muted = false; let said = ''; let clip = null;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }

// The same hash as scripts/closet_voice.py.
const file = (line) => { let h = 0; for (const ch of line) h = (h * 31 + ch.codePointAt(0)) >>> 0; return `/voice/${h.toString(36)}.mp3`; };

export const muteButton = () => `<button type="button" class="closet-mute" data-action="closet-mute" aria-pressed="${muted}">${muted ? 'Voice off' : 'Voice on'}</button>`;

export function toggleMute() {
  muted = !muted;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* private mode */ }
  clip?.pause(); if (muted) said = '';
  for (const node of document.querySelectorAll('.closet-mute')) { node.setAttribute('aria-pressed', muted); node.textContent = muted ? 'Voice off' : 'Voice on'; }
}

function listen() {
  const line = (document.querySelector('.closet-stage .closet-line') || document.querySelector('.closet-called .closet-line'))?.textContent || '';
  if (line === said) return;
  said = line; clip?.pause();
  // Browsers only allow sound after the player has tapped or typed.
  if (!RECORDED.has(line) || muted || navigator.userActivation?.hasBeenActive === false) return;
  clip = new Audio(file(line));
  clip.play().catch(() => { /* blocked or offline: the line is on screen anyway */ });
}

if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
  new MutationObserver(listen).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
}
