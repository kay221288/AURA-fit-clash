// The tutorial's pointer: C.L.O.S.E.T. rides in on a rail and stretches his arm to the one
// thing the step needs. It never locks the page; only level-locked sections stay shut.
// Without WebGL only his hand shows, bobbing at it.

import { createGuide } from './coachGuide.js';

const PAD = 8;
// C.L.O.S.E.T.'s hand, index finger down: tux cuff, chrome palm, three fingers curled away.
const HAND = `<svg viewBox="0 0 44 46"><defs><linearGradient id="cl-hand" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fbfaf8"/><stop offset=".55" stop-color="#cfcac4"/><stop offset="1" stop-color="#8c8680"/></linearGradient></defs>
<g fill="url(#cl-hand)" stroke="#121011" stroke-width="1.2" stroke-linejoin="round"><rect x="28" y="20" width="7" height="10" rx="3.5"/><rect x="23" y="21" width="7" height="12" rx="3.5"/><rect x="18" y="22" width="7" height="13" rx="3.5"/>
<path d="M11 14h22l1.5 8q.5 5-5 6H17l-7-4z"/><path d="M12 15q-8 4-6 11 2 4 5 1l5-7z"/><rect x="10" y="20" width="9" height="25" rx="4.5"/></g>
<rect x="9" y="1" width="26" height="9" rx="3" fill="#1d1719" stroke="#f8efe9" stroke-width="1.4"/><rect x="12" y="10" width="20" height="5" rx="1.5" fill="#f8efe9"/></svg>`;
let arrow = null; let guide = null;
let pointAt = null; let frame = 0; let shown = false;

function build() {
  arrow = document.createElement('div');
  arrow.className = 'coach-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.innerHTML = HAND;
  document.body.append(arrow);
  guide = createGuide();
}

// Every frame while shown: targets move as cards deal in, pages scroll and sheets close.
function tick() {
  frame = requestAnimationFrame(tick);
  const aim = pointAt?.isConnected ? pointAt.getBoundingClientRect() : null;
  guide?.follow(aim && aim.width ? aim : null);
  // a target at the foot of the screen (a phone tab) sends the tutorial dock to the top, out of the arrow's way
  document.documentElement.toggleAttribute('data-coach-low', Boolean(aim && aim.top > window.innerHeight - 150));
  if (guide || !aim || !aim.width) { arrow.hidden = true; return; }
  arrow.hidden = false;
  const below = aim.top < 120; // near the top, point up from underneath
  arrow.classList.toggle('is-up', below);
  arrow.style.left = `${Math.round(aim.left + aim.width / 2 - 22)}px`;
  arrow.style.top = `${Math.round(below ? aim.bottom + PAD + 6 : aim.top - PAD - 54)}px`;
}

function showVeil(nextPoint, line = '', options = {}) {
  if (!arrow) build();
  pointAt = nextPoint; shown = true;
  guide?.say?.(line, options);
  arrow.classList.add('is-on');
  document.documentElement.classList.add('has-coach-veil');
  if (!frame) frame = requestAnimationFrame(tick);
}

function hideVeil() {
  if (!shown) return;
  cancelAnimationFrame(frame); frame = 0; pointAt = null; shown = false;
  arrow.classList.remove('is-on');
  document.documentElement.classList.remove('has-coach-veil');
  document.documentElement.removeAttribute('data-coach-low');
  guide?.leave();
}

export { hideVeil, showVeil };
