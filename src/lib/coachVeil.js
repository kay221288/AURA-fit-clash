// The tutorial's spotlight: a dark veil over the whole app with holes cut around the
// elements the player has to use, and C.L.O.S.E.T. riding in on a rail, stretching his arm to
// the main one. Without WebGL only his hand shows, bobbing at it.
// The veil is one SVG path filled even-odd: the holes are unpainted, so clicks pass
// through them to the page, and every other click lands on the veil and goes nowhere.

import { createGuide } from './coachGuide.js';

const PAD = 8;
const RADIUS = 14;
// C.L.O.S.E.T.'s hand, index finger down: tux cuff, chrome palm, three fingers curled away.
const HAND = `<svg viewBox="0 0 44 46"><defs><linearGradient id="cl-hand" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fbfaf8"/><stop offset=".55" stop-color="#cfcac4"/><stop offset="1" stop-color="#8c8680"/></linearGradient></defs>
<g fill="url(#cl-hand)" stroke="#121011" stroke-width="1.2" stroke-linejoin="round"><rect x="28" y="20" width="7" height="10" rx="3.5"/><rect x="23" y="21" width="7" height="12" rx="3.5"/><rect x="18" y="22" width="7" height="13" rx="3.5"/>
<path d="M11 14h22l1.5 8q.5 5-5 6H17l-7-4z"/><path d="M12 15q-8 4-6 11 2 4 5 1l5-7z"/><rect x="10" y="20" width="9" height="25" rx="4.5"/></g>
<rect x="9" y="1" width="26" height="9" rx="3" fill="#1d1719" stroke="#f8efe9" stroke-width="1.4"/><rect x="12" y="10" width="20" height="5" rx="1.5" fill="#f8efe9"/></svg>`;
let veil = null; let path = null; let arrow = null; let guide = null;
let targets = []; let pointAt = null; let frame = 0; let drawn = '';

function build() {
  veil = document.createElement('div');
  veil.className = 'coach-veil';
  veil.setAttribute('aria-hidden', 'true');
  veil.innerHTML = '<svg><path fill-rule="evenodd"></path></svg>';
  path = veil.querySelector('svg path');
  // the arrow lives outside the veil so it can sit above the tutorial dock (a tab-bar target is right under it)
  arrow = document.createElement('div');
  arrow.className = 'coach-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.innerHTML = HAND;
  // a tap on the dark part nudges the arrow toward where to tap
  path.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    arrow.classList.remove('is-nudge'); void arrow.offsetWidth; arrow.classList.add('is-nudge');
    guide?.nudge();
  });
  document.body.append(veil, arrow);
  guide = createGuide();
}

function rounded({ left, top, width, height }) {
  const x = left - PAD; const y = top - PAD; const w = width + PAD * 2; const h = height + PAD * 2;
  const r = Math.min(RADIUS, w / 2, h / 2);
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}

// Redraw each frame while shown: targets move as cards deal in, pages scroll and sheets close.
function tick() {
  frame = requestAnimationFrame(tick);
  const w = window.innerWidth; const h = window.innerHeight;
  const rects = targets.filter((node) => node.isConnected).map((node) => node.getBoundingClientRect()).filter((rect) => rect.width && rect.height);
  const aim = pointAt?.isConnected ? pointAt.getBoundingClientRect() : null;
  const key = `${w}x${h}|${rects.map((r) => `${r.left|0},${r.top|0},${r.width|0},${r.height|0}`).join(';')}|${aim ? `${aim.left|0},${aim.top|0},${aim.width|0}` : ''}`;
  // he moves every frame; the veil only when something under it did
  guide?.follow(aim && aim.width ? aim : null);
  if (key === drawn) return;
  drawn = key;
  path.setAttribute('d', `M0 0H${w}V${h}H0Z${rects.map(rounded).join('')}`);
  veil.firstElementChild.setAttribute('viewBox', `0 0 ${w} ${h}`);
  // a target at the foot of the screen (a phone tab) sends the tutorial dock to the top, out of the arrow's way
  document.documentElement.toggleAttribute('data-coach-low', Boolean(aim && aim.top > h - 150));
  if (guide || !aim || !aim.width) { arrow.hidden = true; return; }
  arrow.hidden = false;
  const below = aim.top < 120; // near the top, point up from underneath
  arrow.classList.toggle('is-up', below);
  arrow.style.left = `${Math.round(aim.left + aim.width / 2 - 22)}px`;
  arrow.style.top = `${Math.round(below ? aim.bottom + PAD + 6 : aim.top - PAD - 54)}px`;
}

function showVeil(nextTargets, nextPoint) {
  if (!veil) build();
  targets = nextTargets; pointAt = nextPoint; drawn = '';
  veil.classList.add('is-on'); arrow.classList.add('is-on');
  document.documentElement.classList.add('has-coach-veil');
  if (!frame) frame = requestAnimationFrame(tick);
}

function hideVeil() {
  if (!veil || !veil.classList.contains('is-on')) return;
  cancelAnimationFrame(frame); frame = 0; targets = []; pointAt = null;
  veil.classList.remove('is-on'); arrow.classList.remove('is-on');
  document.documentElement.classList.remove('has-coach-veil');
  document.documentElement.removeAttribute('data-coach-low');
  guide?.leave();
}

export { hideVeil, showVeil };
