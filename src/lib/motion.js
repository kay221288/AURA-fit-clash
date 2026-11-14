// Motion helpers. See the guide at the top of src/motion.css.
// State lives in data-js-* attributes, which the morph leaves alone (see MORPH in app.js).

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const coarsePointer = () => window.matchMedia('(hover: none) and (pointer: coarse)').matches;
const nextFrame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

// GSAP + Flip load on first use (and at idle), so they never sit in the first paint.
let gsapLoad = null;
function loadGsap() {
  gsapLoad ||= Promise.all([import('gsap'), import('gsap/Flip')]).then(([{ gsap }, { Flip }]) => {
    gsap.registerPlugin(Flip);
    return { gsap, Flip };
  });
  return gsapLoad;
}
(window.requestIdleCallback || ((work) => setTimeout(work, 1500)))(() => loadGsap().catch(() => {}));

// -- develop: a photo's first appearance this session --------------------------------

const developed = new Set(); // photo URLs without their signature, already discovered
const photoKey = (img) => (img.currentSrc || img.src || '').split('?')[0];
const SKIP = '.qr-pattern, .avatar-button, .avatar-initials, [data-no-develop]';

function develop(scope) {
  for (const img of scope.querySelectorAll('img')) {
    const key = photoKey(img);
    if (!key || img.dataset.jsKey === key || img.closest(SKIP)) continue;
    img.dataset.jsKey = key;
    if (developed.has(key) || reduced() && img.complete) { img.dataset.jsDev = 'in'; continue; }
    developed.add(key);
    img.dataset.jsDev = 'wait';
    const reveal = () => nextFrame().then(() => { if (img.dataset.jsKey === key) img.dataset.jsDev = 'in'; });
    if (img.complete) reveal();
    else { img.addEventListener('load', reveal, { once: true }); img.addEventListener('error', reveal, { once: true }); }
  }
}

// -- desktop: rose cursor dot with a label, magnetic buttons ---------------------------

const MAGNET = '.button.primary, .spark-button, [data-magnetic]';
const MAGNET_PX = 6;

function pointerEffects(root) {
  if (!finePointer()) return;
  const dot = document.createElement('div');
  dot.className = 'cursor-dot';
  dot.setAttribute('aria-hidden', 'true');
  dot.innerHTML = '<i></i><span></span>';
  document.body.appendChild(dot);
  const label = dot.querySelector('span');
  let magnet = null;
  let frame = 0;
  let last = null;

  const paint = () => {
    frame = 0;
    const event = last;
    dot.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
    const target = event.target instanceof Element ? event.target : null;
    const word = target?.closest('[data-cursor]')?.dataset.cursor || '';
    if (label.textContent !== word) label.textContent = word;
    dot.classList.toggle('has-label', Boolean(word));
    const next = target?.closest(MAGNET) || null;
    if (magnet && magnet !== next) magnet.style.translate = '';
    magnet = next && !next.disabled ? next : null;
    if (magnet) {
      const box = magnet.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width - 0.5) * 2 * MAGNET_PX;
      const y = ((event.clientY - box.top) / box.height - 0.5) * 2 * MAGNET_PX;
      magnet.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    }
  };

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || reduced()) { dot.classList.remove('is-on'); return; }
    last = event;
    dot.classList.add('is-on');
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: true });
  document.addEventListener('pointerleave', () => { dot.classList.remove('is-on'); if (magnet) magnet.style.translate = ''; });
  root.addEventListener('pointerdown', () => dot.classList.remove('has-label'));
}

// -- phones: a card tilts up to 4° toward the finger while it is pressed ----------------

const TILT_DEG = 4;

function touchTilt(root) {
  if (!coarsePointer()) return;
  let card = null;
  const release = () => { card?.style.removeProperty('--tilt-x'); card?.style.removeProperty('--tilt-y'); card = null; };
  root.addEventListener('pointerdown', (event) => {
    if (reduced()) return;
    card = event.target.closest('[data-tilt]');
    if (!card || card.closest('.duel-stage')) { card = null; return; }
    const box = card.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    card.style.setProperty('--tilt-x', `${(-y * 2 * TILT_DEG).toFixed(2)}deg`);
    card.style.setProperty('--tilt-y', `${(x * 2 * TILT_DEG).toFixed(2)}deg`);
  }, { passive: true });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => root.addEventListener(type, release, { passive: true }));
}

// -- Flip: items that stay glide, items that leave fade and shrink ----------------------
// `change` must show/hide items (hidden attribute) rather than remove them, so leavers can animate out.

async function flip(scope, selector, change) {
  if (reduced() || !gsapLoad) { change(); return; }
  const { gsap, Flip } = await loadGsap();
  const state = Flip.getState(scope().querySelectorAll(selector));
  change();
  Flip.from(state, {
    targets: scope().querySelectorAll(selector),
    duration: 0.45,
    ease: 'power3.out',
    absolute: true,
    onEnter: (items) => gsap.fromTo(items, { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.45, ease: 'power3.out' }),
    onLeave: (items) => gsap.to(items, { opacity: 0, scale: 0.9, duration: 0.25, ease: 'power2.in' }),
  });
}

// -- fly: a copy of one element travels to where another sits (builder pieces) ---------

async function fly(ghost, fromRect, to, { hideTarget = false } = {}) {
  if (reduced() || !ghost || !fromRect || !to) return;
  const { gsap } = await loadGsap();
  const toRect = to.getBoundingClientRect();
  Object.assign(ghost.style, { position: 'fixed', left: `${fromRect.left}px`, top: `${fromRect.top}px`, width: `${fromRect.width}px`, height: `${fromRect.height}px`, margin: '0', zIndex: '90', pointerEvents: 'none' });
  ghost.removeAttribute('id');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.classList.add('fly-ghost');
  document.body.appendChild(ghost);
  if (hideTarget) to.style.opacity = '0';
  gsap.to(ghost, {
    x: toRect.left - fromRect.left, y: toRect.top - fromRect.top,
    scaleX: toRect.width / fromRect.width, scaleY: toRect.height / fromRect.height,
    transformOrigin: '0 0', duration: 0.45, ease: 'power3.out',
    onComplete: () => { ghost.remove(); to.style.opacity = ''; },
  });
}

export { develop, flip, fly, loadGsap, pointerEffects, reduced, touchTilt };
