// The tutorial's spotlight: a dark veil over the whole app with holes cut around the
// elements the player has to use, and an arrow bobbing at the main one.
// The veil is one SVG path filled even-odd: the holes are unpainted, so clicks pass
// through them to the page, and every other click lands on the veil and goes nowhere.

const PAD = 8;
const RADIUS = 14;
let veil = null; let path = null; let arrow = null;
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
  arrow.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3v15M5 12l7 7 7-7"/></svg>';
  // a tap on the dark part nudges the arrow toward where to tap
  path.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    arrow.classList.remove('is-nudge'); void arrow.offsetWidth; arrow.classList.add('is-nudge');
  });
  document.body.append(veil, arrow);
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
  if (key === drawn) return;
  drawn = key;
  path.setAttribute('d', `M0 0H${w}V${h}H0Z${rects.map(rounded).join('')}`);
  veil.firstElementChild.setAttribute('viewBox', `0 0 ${w} ${h}`);
  // a target at the foot of the screen (a phone tab) sends the tutorial dock to the top, out of the arrow's way
  document.documentElement.toggleAttribute('data-coach-low', Boolean(aim && aim.top > h - 150));
  if (!aim || !aim.width) { arrow.hidden = true; return; }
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
}

export { hideVeil, showVeil };
