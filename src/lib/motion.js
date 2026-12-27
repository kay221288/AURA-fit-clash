// Motion helpers. See the guide at the top of src/motion.css.
// State lives in data-js-* attributes, which the morph leaves alone (see MORPH in app.js).
import { playSfx } from './sfx.js';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const coarsePointer = () => window.matchMedia('(hover: none) and (pointer: coarse)').matches;
const nextFrame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

// GSAP + Flip load on first use (or warmed once signed in), so they never sit in first paint or logged-out views.
let gsapLoad = null;
function loadGsap() {
  gsapLoad ||= Promise.all([import('gsap'), import('gsap/Flip')]).then(([{ gsap }, { Flip }]) => {
    gsap.registerPlugin(Flip);
    return { gsap, Flip };
  }).catch((error) => { gsapLoad = null; throw error; }); // a failed chunk load can be retried
  return gsapLoad;
}
let gsapWarmed = false;
function warmGsap() {
  if (gsapWarmed || reduced()) return;
  gsapWarmed = true;
  const schedule = window.requestIdleCallback || ((work) => setTimeout(work, 1800));
  schedule(() => loadGsap().catch(() => { gsapWarmed = false; }));
}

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
    // Already-cached photos appear immediately instead of artificially blurring/re-fading like a refresh.
    if (developed.has(key) || (img.complete && img.naturalWidth > 0) || reduced()) {
      developed.add(key);
      img.dataset.jsDev = 'in';
      continue;
    }
    developed.add(key);
    img.dataset.jsDev = 'wait';
    const reveal = () => nextFrame().then(() => { if (img.dataset.jsKey === key) img.dataset.jsDev = 'in'; });
    img.addEventListener('load', reveal, { once: true });
    img.addEventListener('error', reveal, { once: true });
  }
}

// -- desktop: rose cursor dot with a label, magnetic buttons ---------------------------

const MAGNET = '.button.primary, .spark-button, [data-magnetic]';
const MAGNET_PX = 6;

function pointerEffects(root) {
  if (!finePointer()) return;
  // Legacy bubblegum-pink cursor dot retired to match the oxblood/brass couture palette; keep subtle magnetic buttons only.
  let magnet = null;
  let frame = 0;
  let last = null;

  const paint = () => {
    frame = 0;
    const event = last;
    const target = event.target instanceof Element ? event.target : null;
    const next = target?.closest(MAGNET) || null;
    const box = next && !next.disabled ? next.getBoundingClientRect() : null;
    if (magnet && magnet !== next) magnet.style.translate = '';
    magnet = next && !next.disabled ? next : null;
    if (magnet && box) {
      const x = ((event.clientX - box.left) / box.width - 0.5) * 2 * MAGNET_PX;
      const y = ((event.clientY - box.top) / box.height - 0.5) * 2 * MAGNET_PX;
      magnet.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    }
  };

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || reduced()) return;
    last = event;
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: true });
  document.addEventListener('pointerleave', () => { if (magnet) magnet.style.translate = ''; });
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
  if (reduced()) { change(); return; }
  let gsap, Flip;
  try { ({ gsap, Flip } = await loadGsap()); } catch { change(); return; } // the change must land even without GSAP
  const rootEl = scope();
  const prevNodes = rootEl.querySelectorAll(selector);
  // Prevent CSS entrance animations (.deal-tilt / .deal) from re-firing on cards un-hidden during a filter switch.
  prevNodes.forEach((node) => { node.dataset.jsDone = '1'; });
  const state = Flip.getState(prevNodes);
  change();
  const nextNodes = scope().querySelectorAll(selector);
  nextNodes.forEach((node) => { node.dataset.jsDone = '1'; });
  Flip.from(state, {
    targets: nextNodes,
    duration: 0.28,
    ease: 'power3.out',
    absoluteOnLeave: true,
    onEnter: (items) => gsap.fromTo(items, { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }),
    onLeave: (items) => gsap.to(items, { opacity: 0, scale: 0.96, duration: 0.16, ease: 'power2.in' }),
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

// Returns { done, skip, undo }. `done` resolves after the red wax stamp lands (~0.75s), or at once when skipped.
function crownBeat(stage, side) {
  const chosen = stage?.querySelector(side === 'left' ? '.duel-card-back' : '.duel-card-front');
  const other = stage?.querySelector(side === 'left' ? '.duel-card-front' : '.duel-card-back');
  if (!stage || !chosen) return { done: Promise.resolve(), skip() {}, undo() {} };
  playSfx('stamp');

  let finish;
  const done = new Promise((resolve) => { finish = resolve; });
  let tl = null;
  let timer = 0;
  let skipped = false;
  const skip = () => { skipped = true; clearTimeout(timer); if (tl) tl.progress(1); else finish(); };
  const undo = () => { skipped = true; clearTimeout(timer); tl?.kill(); if (other) other.style.cssText = ''; };

  if (reduced()) {
    timer = setTimeout(() => finish(), 500);
    return { done, skip, undo };
  }
  loadGsap().then(({ gsap }) => {
    if (skipped) return;
    const dir = side === 'left' ? -1 : 1;
    tl = gsap.timeline({ onComplete: () => { setTimeout(finish); } });
    if (other) tl.to(other, { x: -dir * Math.max(window.innerWidth * 0.6, 320), rotation: -dir * 16, opacity: 0, duration: 0.5, ease: 'power2.in', transition: 'none' }, 0);
    tl.to({}, { duration: 0.72 }, 0);
  }).catch(() => { finish(); });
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
    if (to.isConnected) gsap.fromTo(to, { scale: 1.09 }, { scale: 1, duration: 0.36, ease: 'power3.out', clearProps: 'transform' });
  } });
  sparks.forEach((spark, index) => {
    // fan out first, then converge, so the five read as a burst and not a line
    tl.to(spark, { x: sx + (ex - sx) * 0.3 + (index - 2) * 44, y: sy + (ey - sy) * 0.3 - 54, scale: 1, duration: 0.32, ease: 'power2.out' }, index * 0.05)
      .to(spark, { x: ex, y: ey, scale: 0.3, duration: 0.5, ease: 'power2.in' }, index * 0.05 + 0.32);
  });
}

// -- Wardrobe <-> Verify Outfit atelier room choreography -----------------------------

let activeVerifyTl = null;

function snapRect(el) {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
}

function captureWardrobeOrigin(scope) {
  return {
    box: snapRect(scope?.querySelector('.wardrobe-page .wall-case')),
    board: snapRect(scope?.querySelector('.wardrobe-head .room-board')),
  };
}

function captureVerifyOrigin(scope) {
  return {
    box: snapRect(scope?.querySelector('.verify-wardrobe')),
    board: snapRect(scope?.querySelector('.verify-plaque')),
  };
}

function morphFrom(gsap, tl, el, fromRect, duration, position = 0) {
  if (!el || !fromRect) return;
  const toRect = snapRect(el);
  if (!toRect) return;
  const dx = fromRect.left - toRect.left;
  const dy = fromRect.top - toRect.top;
  const sx = fromRect.width / toRect.width;
  const sy = fromRect.height / toRect.height;
  tl.fromTo(
    el,
    { x: dx, y: dy, scaleX: sx, scaleY: sy, transformOrigin: '0 0' },
    { x: 0, y: 0, scaleX: 1, scaleY: 1, duration, ease: 'power3.out', clearProps: 'transform,transformOrigin' },
    position,
  );
}

async function animateWardrobeLeave(scope) {
  if (reduced() || !scope) return;
  let gsap;
  try { ({ gsap } = await loadGsap()); } catch { return; }
  activeVerifyTl?.kill();
  const headerExtras = scope.querySelectorAll('.wardrobe-search-toggle, .wardrobe-search, .wardrobe-head .coin-pill, .wardrobe-closet-host');
  const cards = scope.querySelectorAll('.wardrobe-page .wardrobe-card');
  if (!headerExtras.length && !cards.length) return;
  await new Promise((resolve) => {
    const tl = gsap.timeline({ onComplete: resolve });
    activeVerifyTl = tl;
    if (headerExtras.length) tl.to(headerExtras, { y: -10, opacity: 0, duration: 0.16, ease: 'power2.in' }, 0);
    if (cards.length) tl.to(cards, { opacity: 0.25, scale: 0.97, duration: 0.16, ease: 'power2.in' }, 0);
  });
}

async function animateVerifyEnter(scope, origin) {
  if (reduced() || !scope) return;
  let gsap;
  try { ({ gsap } = await loadGsap()); } catch { return; }
  activeVerifyTl?.kill();
  const phone = window.matchMedia('(max-width: 920px)').matches;
  const box = scope.querySelector('.verify-wardrobe');
  const plaque = scope.querySelector('.verify-plaque');
  const closeBtn = scope.querySelector('.verify-close');
  const rail = scope.querySelector('.verify-rail');
  const slots = scope.querySelectorAll('.verify-slot:not(.is-empty), .verify-slot');
  const visibleSlots = [...slots].filter((el) => getComputedStyle(el).display !== 'none');
  const mirror = scope.querySelector('.verify-mirror-area');
  const cta = scope.querySelector('.verify-cta-slot');

  const tl = gsap.timeline({ onComplete: () => { if (activeVerifyTl === tl) activeVerifyTl = null; } });
  activeVerifyTl = tl;

  if (origin?.box && box) {
    morphFrom(gsap, tl, box, origin.box, 0.46, 0);
  } else if (box) {
    tl.fromTo(box, { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.42, ease: 'power3.out', clearProps: 'transform,opacity' }, 0.04);
  }

  if (origin?.board && plaque) {
    morphFrom(gsap, tl, plaque, origin.board, 0.42, 0);
  } else if (plaque) {
    tl.fromTo(plaque, { y: -18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.38, ease: 'power3.out', clearProps: 'transform,opacity' }, 0);
  }

  if (closeBtn) {
    tl.fromTo(closeBtn, { scale: 0.7, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.3, ease: 'back.out(1.6)', clearProps: 'transform,opacity' }, 0.1);
  }
  if (rail) {
    tl.fromTo(rail, { scaleX: 0.12, opacity: 0, transformOrigin: '50% 50%' }, { scaleX: 1, opacity: 1, duration: 0.42, ease: 'power3.out', clearProps: 'transform,opacity,transformOrigin' }, 0.04);
  }
  if (visibleSlots.length) {
    tl.fromTo(
      visibleSlots,
      { y: -22, rotation: -3.5, opacity: 0, transformOrigin: '50% 0%' },
      { y: 0, rotation: 0, opacity: 1, duration: 0.44, stagger: 0.045, ease: 'back.out(1.25)', clearProps: 'transform,opacity,transformOrigin' },
      0.08,
    );
  }
  if (mirror) {
    tl.fromTo(
      mirror,
      { x: phone ? -72 : 92, opacity: 0 },
      { x: 0, opacity: 1, duration: 0.48, ease: 'power3.out', clearProps: 'transform,opacity' },
      0.06,
    );
  }
  if (cta) {
    tl.fromTo(cta, { y: 16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.34, ease: 'power2.out', clearProps: 'transform,opacity' }, 0.16);
  }
}

async function animateVerifyExit(scope) {
  if (reduced() || !scope) return null;
  const origin = captureVerifyOrigin(scope);
  let gsap;
  try { ({ gsap } = await loadGsap()); } catch { return origin; }
  activeVerifyTl?.kill();
  const phone = window.matchMedia('(max-width: 920px)').matches;
  const mirror = scope.querySelector('.verify-mirror-area');
  const rack = scope.querySelector('.verify-rack-area');
  const cta = scope.querySelector('.verify-cta-slot');
  const closeBtn = scope.querySelector('.verify-close');
  const scrim = scope.querySelector('.verify-wardrobe-scrim');

  await new Promise((resolve) => {
    const tl = gsap.timeline({ onComplete: resolve });
    activeVerifyTl = tl;
    if (mirror) tl.to(mirror, { x: phone ? -70 : 88, opacity: 0, duration: 0.22, ease: 'power2.in' }, 0);
    if (rack) tl.to(rack, { y: -22, opacity: 0, duration: 0.2, ease: 'power2.in' }, 0);
    if (cta) tl.to(cta, { y: 14, opacity: 0, duration: 0.18, ease: 'power2.in' }, 0);
    if (closeBtn) tl.to(closeBtn, { scale: 0.72, opacity: 0, duration: 0.16, ease: 'power2.in' }, 0);
    if (scrim) tl.to(scrim, { opacity: 0, duration: 0.18, ease: 'power2.in' }, 0);
  });
  return origin;
}

async function animateWardrobeReturn(scope, origin) {
  if (reduced() || !scope) return;
  let gsap;
  try { ({ gsap } = await loadGsap()); } catch { return; }
  activeVerifyTl?.kill();
  const surface = scope.querySelector('.wardrobe-page .wall-case');
  const board = scope.querySelector('.wardrobe-head .room-board');
  const headerExtras = scope.querySelectorAll('.wardrobe-search-toggle, .wardrobe-head .coin-pill');
  const cards = scope.querySelectorAll('.wardrobe-page .wardrobe-card');
  const rackIdle = scope.querySelector('.wardrobe-closet-host');

  const tl = gsap.timeline({ onComplete: () => { if (activeVerifyTl === tl) activeVerifyTl = null; } });
  activeVerifyTl = tl;

  if (origin?.box && surface) {
    morphFrom(gsap, tl, surface, origin.box, 0.44, 0);
  } else if (surface) {
    tl.fromTo(surface, { y: 18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: 'power3.out', clearProps: 'transform,opacity' }, 0);
  }
  if (origin?.board && board) {
    morphFrom(gsap, tl, board, origin.board, 0.4, 0);
  }
  if (headerExtras.length) {
    tl.fromTo(headerExtras, { y: -10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.32, stagger: 0.04, ease: 'power2.out', clearProps: 'transform,opacity' }, 0.08);
  }
  if (cards.length) {
    tl.fromTo(cards, { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.34, stagger: 0.025, ease: 'power2.out', clearProps: 'transform,opacity' }, 0.08);
  }
  if (rackIdle) {
    tl.fromTo(rackIdle, { y: 20, opacity: 0 }, { y: 0, opacity: 1, duration: 0.38, ease: 'power2.out', clearProps: 'transform,opacity' }, 0.14);
  }
}

// -- Modal & overlay exit animations --------------------------------------------------

function animateModalExit(scope, duration = 185) {
  if (reduced() || !scope) return Promise.resolve();
  const backdrop = scope.querySelector('.modal-backdrop');
  if (!backdrop || backdrop.classList.contains('is-closing')) return Promise.resolve();
  backdrop.classList.add('is-closing');
  return new Promise((resolve) => setTimeout(resolve, duration));
}

function animateVerifyOverlayExit(scope, kind, duration = 190) {
  if (reduced() || !scope) return Promise.resolve();
  if (kind === 'picker') {
    const el = scope.querySelector('.verify-picker-backdrop');
    if (!el || el.classList.contains('is-closing')) return Promise.resolve();
    el.classList.add('is-closing');
    return new Promise((resolve) => setTimeout(resolve, duration));
  }
  if (kind === 'wardrobe') {
    const scrim = scope.querySelector('.verify-wardrobe-scrim');
    const win = scope.querySelector('.verify-wardrobe.is-window');
    if (!scrim && !win) return Promise.resolve();
    scrim?.classList.add('is-closing');
    win?.classList.add('is-closing');
    return new Promise((resolve) => setTimeout(resolve, duration));
  }
  return Promise.resolve();
}

// -- Verify Outfit: garment flight onto wooden hanger + damped pendulum sway ----------

function swayHanger(gsap, slot, deg = 5.5) {
  if (!slot || !slot.isConnected) return;
  gsap.killTweensOf(slot);
  const tl = gsap.timeline({ onComplete: () => gsap.set(slot, { clearProps: 'transform,transformOrigin' }) });
  tl.set(slot, { transformOrigin: '50% 4px' })
    .to(slot, { rotation: -deg, duration: 0.11, ease: 'power2.out' })
    .to(slot, { rotation: deg * 0.62, duration: 0.15, ease: 'sine.inOut' })
    .to(slot, { rotation: -deg * 0.3, duration: 0.15, ease: 'sine.inOut' })
    .to(slot, { rotation: 0, duration: 0.18, ease: 'sine.out' });
}

async function flyToHanger(ghost, fromRect, targetCard, targetSlot, shiftedSlot = null) {
  if (reduced() || !ghost || !fromRect || !targetCard) return;
  let gsap;
  try { ({ gsap } = await loadGsap()); } catch { return; }
  const toRect = snapRect(targetCard);
  if (!toRect) return;
  if (shiftedSlot?.el && shiftedSlot.el.isConnected && Math.abs(shiftedSlot.dx) >= 1) {
    gsap.fromTo(
      shiftedSlot.el,
      { x: shiftedSlot.dx, opacity: 0.72 },
      { x: 0, opacity: 1, duration: 0.3, ease: 'power3.out', clearProps: 'transform,opacity' },
    );
  }
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${fromRect.left}px`,
    top: `${fromRect.top}px`,
    width: `${fromRect.width}px`,
    height: `${fromRect.height}px`,
    margin: '0',
    zIndex: '92',
    pointerEvents: 'none',
    willChange: 'transform, opacity',
  });
  ghost.removeAttribute('id');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.classList.add('fly-ghost', 'verify-fly-ghost');
  document.body.appendChild(ghost);
  targetCard.style.opacity = '0';
  const dx = toRect.left - fromRect.left;
  const dy = toRect.top - fromRect.top;
  const sx = toRect.width / fromRect.width;
  const sy = toRect.height / fromRect.height;
  const dir = dx >= 0 ? 1 : -1;
  const finish = () => {
    ghost.remove();
    if (targetCard.isConnected) targetCard.style.opacity = '';
  };
  const tl = gsap.timeline({
    onComplete: () => {
      finish();
      swayHanger(gsap, targetSlot, 5.5 * dir);
    },
    onInterrupt: finish,
  });
  tl.to(ghost, {
    x: dx,
    y: dy,
    scaleX: sx,
    scaleY: sy,
    rotation: dir * 3,
    transformOrigin: '0 0',
    duration: 0.36,
    ease: 'power3.out',
  }).to(ghost, { rotation: 0, duration: 0.06, ease: 'power1.out' }, '-=0.06');
}

async function animateRackRemove(ghost, fromRect, backTarget, shiftedSlots = [], trailingEmpty = null) {
  if (reduced()) return;
  let gsap;
  try { ({ gsap } = await loadGsap()); } catch { return; }
  if (ghost && fromRect) {
    const toRect = snapRect(backTarget);
    Object.assign(ghost.style, {
      position: 'fixed',
      left: `${fromRect.left}px`,
      top: `${fromRect.top}px`,
      width: `${fromRect.width}px`,
      height: `${fromRect.height}px`,
      margin: '0',
      zIndex: '92',
      pointerEvents: 'none',
    });
    ghost.removeAttribute('id');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.classList.add('verify-slot-ghost');
    ghost.querySelectorAll('button').forEach((btn) => { btn.tabIndex = -1; });
    document.body.appendChild(ghost);
    const hasTarget = toRect && toRect.top > fromRect.top && toRect.top < window.innerHeight;
    const dropX = hasTarget ? (toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2)) * 0.45 : 0;
    const dropY = hasTarget ? Math.min(140, Math.max(84, toRect.top - fromRect.top)) : 104;
    const tilt = dropX < -10 ? -7 : 7;
    const tl = gsap.timeline({ onComplete: () => ghost.remove() });
    tl.set(ghost, { transformOrigin: '50% 4px' })
      .to(ghost, { y: -6, rotation: -tilt * 0.5, duration: 0.06, ease: 'power2.out' })
      .to(ghost, { x: dropX, y: dropY, rotation: tilt, scale: 0.84, opacity: 0, duration: 0.3, ease: 'power2.in' });
  }
  shiftedSlots.forEach(({ el, dx }, idx) => {
    if (!el || !el.isConnected || Math.abs(dx) < 1) return;
    gsap.fromTo(
      el,
      { x: dx, rotation: dx > 0 ? 2.4 : -2.4, transformOrigin: '50% 4px' },
      { x: 0, rotation: 0, duration: 0.3, delay: idx * 0.025, ease: 'power3.out', clearProps: 'transform,transformOrigin' },
    );
  });
  if (trailingEmpty && trailingEmpty.isConnected) {
    gsap.fromTo(
      trailingEmpty,
      { opacity: 0, y: -8 },
      { opacity: 1, y: 0, duration: 0.24, delay: 0.1, ease: 'power2.out', clearProps: 'transform,opacity' },
    );
  }
}

export {
  animateModalExit,
  animateRackRemove,
  animateVerifyEnter,
  animateVerifyExit,
  animateVerifyOverlayExit,
  animateWardrobeLeave,
  animateWardrobeReturn,
  captureVerifyOrigin,
  captureWardrobeOrigin,
  crownBeat,
  develop,
  flip,
  fly,
  flyAura,
  flyToHanger,
  forecast,
  loadGsap,
  pointerEffects,
  reduced,
  touchTilt,
  warmGsap,
};
