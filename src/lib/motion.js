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
  }).catch((error) => { gsapLoad = null; throw error; }); // a failed chunk load can be retried
  return gsapLoad;
}
(window.requestIdleCallback || ((work) => setTimeout(work, 1500)))(() => loadGsap().catch(() => {}));

// -- develop: a photo's first appearance this session --------------------------------

const developed = new Set(); // photo URLs without their signature, already discovered
const photoKey = (img) => (img.currentSrc || img.src || '').split('?')[0];
// A photo inside a card that deals in has its entrance already: developing it too, once it loads, plays a second animation.
const SKIP = '.qr-pattern, .avatar-button, .avatar-initials, [data-no-develop], .deal, .deal-tilt, .deal-left, .rise';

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
  let gsap, Flip;
  try { ({ gsap, Flip } = await loadGsap()); } catch { change(); return; } // the change must land even without GSAP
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
  let gsap;
  try { ({ gsap } = await loadGsap()); } catch { return; } // no GSAP: the piece simply appears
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

// -- the battle showpiece: loser flies off, crown drops, particles -----------------------

const CROWN = '<svg viewBox="0 0 48 36" aria-hidden="true"><path d="M4 30 2 8l12 10L24 2l10 16L46 8l-2 22H4Z"/><rect x="4" y="31" width="40" height="4" rx="1.5"/></svg>';
const PARTICLES = 8;

// Elo expected score: how likely the crowd's ratings made this pick, before the vote.
const forecast = (mine = 1000, theirs = 1000) => Math.round(100 / (1 + 10 ** ((theirs - mine) / 400)));

// Returns { done, skip, undo }. `done` resolves after ~1.1s, or at once when skipped.
function crownBeat(stage, side) {
  const chosen = stage?.querySelector(side === 'left' ? '.duel-card-back' : '.duel-card-front');
  const other = stage?.querySelector(side === 'left' ? '.duel-card-front' : '.duel-card-back');
  if (!stage || !chosen) return { done: Promise.resolve(), skip() {}, undo() {} };

  const rect = chosen.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.className = 'crown-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.setProperty('--cx', `${rect.left + rect.width / 2}px`);
  layer.style.setProperty('--cy', `${rect.top + 18}px`);
  layer.innerHTML = `<span class="crown">${CROWN}</span>${'<i class="crown-spark"></i>'.repeat(PARTICLES)}`;
  document.body.appendChild(layer);
  let finish;
  const done = new Promise((resolve) => { finish = resolve; });
  let tl = null;
  const cleanup = () => { layer.remove(); };
  // skipped before GSAP arrives: never build the timeline over the next pair
  let skipped = false;
  const skip = () => { skipped = true; if (tl) tl.progress(1); else { cleanup(); finish(); } };
  const undo = () => { skipped = true; tl?.kill(); cleanup(); if (other) other.style.cssText = ''; };

  if (reduced()) {
    layer.classList.add('is-still');
    setTimeout(() => { cleanup(); finish(); }, 700);
    return { done, skip, undo };
  }
  loadGsap().then(({ gsap }) => {
    if (skipped) return;
    const dir = side === 'left' ? -1 : 1;
    const sparks = layer.querySelectorAll('.crown-spark');
    // finish in a fresh task, so the next pair's render never lands inside GSAP's frame
    tl = gsap.timeline({ onComplete: () => { cleanup(); setTimeout(finish); } });
    if (other) tl.to(other, { x: -dir * Math.max(window.innerWidth * 0.6, 320), rotation: -dir * 16, opacity: 0, duration: 0.5, ease: 'power2.in', transition: 'none' }, 0);
    tl.fromTo(layer.querySelector('.crown'), { y: -80, scale: 1.4, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.45, ease: 'back.out(2.2)' }, 0.12);
    tl.fromTo(sparks, { x: 0, y: 0, scale: 0.4, opacity: 1 }, {
      x: (index) => Math.cos((index / PARTICLES) * Math.PI * 2) * (54 + (index % 3) * 14),
      y: (index) => Math.sin((index / PARTICLES) * Math.PI * 2) * (40 + (index % 2) * 16),
      scale: 1, opacity: 0, duration: 0.6, ease: 'power2.out',
    }, 0.45);
    tl.to({}, { duration: 0.1 });
  }).catch(() => { cleanup(); finish(); });
  return { done, skip, undo };
}

// -- earned AURA flies home: sparks leave the crowned look and land on the level ring ----

async function flyAura(from, to) {
  if (reduced() || !from || !to) return;
  let gsap;
  try { ({ gsap } = await loadGsap()); } catch { return; }
  const end = to.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.className = 'aura-fly';
  layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<i></i>'.repeat(5);
  document.body.appendChild(layer);
  const [sx, sy] = [from.left + from.width / 2, from.top + from.height * 0.4];
  const [ex, ey] = [end.left + end.width / 2, end.top + end.height / 2];
  const sparks = [...layer.children];
  gsap.set(sparks, { x: sx, y: sy, scale: 0 });
  const tl = gsap.timeline({ onComplete: () => {
    layer.remove();
    if (to.isConnected) gsap.fromTo(to, { scale: 1.16 }, { scale: 1, duration: 0.5, ease: 'back.out(3)', clearProps: 'transform' });
  } });
  sparks.forEach((spark, index) => {
    // fan out first, then converge, so the five read as a burst and not a line
    tl.to(spark, { x: sx + (ex - sx) * 0.3 + (index - 2) * 44, y: sy + (ey - sy) * 0.3 - 54, scale: 1, duration: 0.32, ease: 'power2.out' }, index * 0.05)
      .to(spark, { x: ex, y: ey, scale: 0.3, duration: 0.5, ease: 'power2.in' }, index * 0.05 + 0.32);
  });
}

export { crownBeat, develop, flip, fly, flyAura, forecast, loadGsap, pointerEffects, reduced, touchTilt };
