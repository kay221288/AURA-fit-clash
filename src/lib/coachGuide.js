// C.L.O.S.E.T. as the tutorial's guide: he flies to a spot beside whatever the player has
// to use, and his arm stretches out from the shoulder until the finger is on it.
import { canCloset3D, expectingModel, modelReady, preloadCloset3D } from './closet3d.js';
import { EXPRESSIONS } from './closet2d.js';
import { t, tDynamic } from './i18n.js';

const PAD = 8;
const HAND = 55; // wrist to fingertip
const SOCKET = [0.225, 0.61]; // the drawn guide's shoulder, as fractions of his picture
const WIND = 190; // ms the model coils before its arm goes
const GASP = 900; // ms he spends shocked before the drawn guide points
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ARM = `<path class="reach-edge"/><path class="reach-gold"/><path class="reach-joint"/><path class="reach-shine"/>
<circle class="reach-shoulder" r="6.5"/>
<g class="reach-hand"><g class="reach-hand-in"><path class="reach-finger-edge" d="M-22-4L5 0M-22 2L-14 2-14 5-21 5M-24 7L-17 7M-30 11L-23 10-17 9"/><path class="reach-finger" d="M-22-4L5 0M-22 2L-14 2-14 5-21 5M-24 7L-17 7M-30 11L-23 10-17 9"/><path class="reach-palm" d="M-41-5L-25-10Q-16-8-18 1L-23 9Q-30 12-41 5Z"/><path class="reach-seam" d="M-36-6V6"/></g></g>`;

const make = (tag, className) => { const node = document.createElement(tag); node.className = className; node.setAttribute('aria-hidden', 'true'); return node; };

// Beside the target: above it when there is room, otherwise below, and toward the middle of the screen.
function spotFor(aim, size, low, near) { // near: the model flies closer, so its arm stretches less
  const w = window.innerWidth; const h = window.innerHeight;
  const tx = aim.left + aim.width / 2; const ty = aim.top + aim.height / 2;
  // a comment: under Send, off the question and tags, where that clears the bars below
  const floor = Math.min(h, ...[...document.querySelectorAll('.coach-dock, .mobile-tabbar')].map((bar) => bar.getBoundingClientRect().top || h));
  const form = document.querySelector('.is-comment .comment-form');
  const formRect = form?.getBoundingClientRect();
  const comment = Boolean(formRect) && formRect.bottom + 14 + size <= floor;
  const above = comment || (low && aim.bottom + size + 220 < h) ? false : aim.top > size + 80; // low: keep off the question
  let y = comment ? formRect.bottom + 14 : (above ? aim.top - size - (near ? 26 : 52) : aim.bottom + (near ? 18 : 40));
  const reach = near ? Math.min(112, w * 0.27) : Math.min(150, w * 0.32);
  let x = (tx > w / 2 ? tx - reach : tx + reach) - size / 2;
  x = Math.max(2, Math.min(w - size - 2, x));
  y = Math.max(2, Math.min(h - size - 2, y));
  // keep off the tutorial's own bar
  const dock = document.querySelector('.coach-dock, .lesson-foot')?.getBoundingClientRect();
  if (dock && x < dock.right && x + size > dock.left && y < dock.bottom && y + size > dock.top) {
    const lifted = dock.top > h / 2 ? dock.top - size - 6 : dock.bottom + 6;
    if (lifted + size < aim.top - PAD || lifted > aim.bottom + PAD) y = lifted;
    else x = Math.max(2, Math.min(w - size - 2, dock.right + 6));
  }
  if (formRect && !comment) x = Math.min(w - size - 6, Math.max(formRect.right + 14, w - size - 6)); // clear of comment form
  // Avoid blocking open modal dialogs, Clash look mirrors, comment buttons, and wardrobe toolbar controls.
  const dialog = document.querySelector('.modal-backdrop [role="dialog"]');
  const dialogRect = dialog?.getBoundingClientRect();
  const sideRight = (document.querySelector('.sidebar')?.getBoundingClientRect().right || 0) + 12;
  if (dialogRect && dialogRect.width > 0 && dialogRect.height > 0) {
    const pad = 10;
    const candidates = [
      { pos: [dialogRect.right + pad, Math.max(12, Math.min(floor - size - 12, ty - size / 2))], side: 0 },
      { pos: [dialogRect.left - size - pad, Math.max(12, Math.min(floor - size - 12, ty - size / 2))], side: 0 },
      { pos: [Math.max(sideRight, Math.min(w - size - 12, tx - size / 2)), dialogRect.top - size - 16], side: 1 },
      { pos: [Math.max(sideRight, Math.min(w - size - 12, tx - size / 2)), dialogRect.bottom + 14], side: 2 },
    ].filter(({ pos: [cx, cy] }) => cx >= 4 && cx + size <= w - 4 && cy >= 4 && cy + size <= floor - 4);
    const dialogOverlap = (cx, cy) => {
      const ox = Math.max(0, Math.min(cx + size + 6, dialogRect.right) - Math.max(cx - 6, dialogRect.left));
      const oy = Math.max(0, Math.min(cy + size + 6, dialogRect.bottom) - Math.max(cy - 6, dialogRect.top));
      return ox * oy;
    };
    if (candidates.length && dialogOverlap(x, y) > 0) {
      candidates.sort((a, b) => (dialogOverlap(a.pos[0], a.pos[1]) - dialogOverlap(b.pos[0], b.pos[1])) || (a.side - b.side) || (Math.hypot(a.pos[0] - tx, a.pos[1] - ty) - Math.hypot(b.pos[0] - tx, b.pos[1] - ty)));
      [x, y] = candidates[0].pos;
    }
  }
  const blockers = [...document.querySelectorAll('.duel-card, .comment-form .button.primary, .wardrobe-toolbar')].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
  if (blockers.length && !dialogRect) {
    const overlap = (cx, cy) => blockers.reduce((sum, r) => {
      const ox = Math.max(0, Math.min(cx + size + 8, r.right) - Math.max(cx - 8, r.left));
      const oy = Math.max(0, Math.min(cy + size + 8, r.bottom) - Math.max(cy - 8, r.top));
      return sum + ox * oy;
    }, 0);
    if (overlap(x, y) > 0) {
      const candidates = [
        [Math.max(10, sideRight), Math.max(10, aim.bottom + 14)], // near sidebar target
        [Math.max(10, sideRight), Math.max(10, aim.top - 10)],   // top-left beside header
        [Math.max(10, sideRight), floor - size - 14],            // bottom-left
        [w - size - 14, Math.max(10, aim.top - 10)],             // top-right beside theme header
        [w - size - 14, floor - size - 14],                      // bottom-right corner
        [Math.max(10, Math.min(w - size - 10, tx - size / 2)), aim.bottom + 76], // below toolbar
      ].map(([cx, cy]) => [Math.max(4, Math.min(w - size - 4, cx)), Math.max(4, Math.min(floor - size - 4, cy))]);
      const dist = (cx, cy) => Math.hypot(cx + size / 2 - tx, cy + size / 2 - ty);
      candidates.sort((a, b) => (overlap(a[0], a[1]) - overlap(b[0], b[1])) || (dist(a[0], a[1]) - dist(b[0], b[1])));
      if (overlap(candidates[0][0], candidates[0][1]) < overlap(x, y)) [x, y] = candidates[0];
    }
  }
  return { x, y, tx, ty };
}

// drawn: the 2D body under the same arm. gasp: he arrives shocked, then points.
export function createGuide({ drawn = !canCloset3D(), gasp = false } = {}) {
  if (!drawn) preloadCloset3D();
  const rider = make('div', 'coach-guide');
  const bot = document.createElement(drawn ? 'closet-2d' : 'closet-3d');
  if (drawn) bot.setAttribute('name', EXPRESSIONS.guide);
  else { bot.setAttribute('mood', 'ready'); bot.setAttribute('data-who', 'coach'); bot.setAttribute('reach', ''); }
  const face = (name) => { if (bot.getAttribute('name') !== name) bot.setAttribute('name', name); };
  const talk = make('div', 'coach-say');
  talk.innerHTML = '<span class="closet-name">C.L.O.S.E.T.</span> <span class="closet-line"></span><button type="button" class="coach-say-next" hidden></button>';
  let nextCb = null;
  const nextBtn = talk.querySelector('.coach-say-next');
  nextBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    nextCb?.();
  });
  rider.append(bot, talk);
  // tap him to poke; drag him to park him anywhere on screen while his arm still points at the target
  let drag = null; let pinned = null;
  const clampPos = (x, y) => {
    const size = window.innerWidth < 700 ? 108 : 132;
    return { x: Math.max(4, Math.min(window.innerWidth - size - 4, x)), y: Math.max(4, Math.min(window.innerHeight - size - 4, y)) };
  };
  rider.addEventListener('pointerdown', (event) => {
    if (event.target.closest?.('.coach-say-next')) return;
    event.preventDefault();
    const cur = at || { x: 0, y: 0 };
    drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, originX: cur.x, originY: cur.y, moved: false };
  });
  window.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.startX; const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    rider.classList.add('is-dragging');
    pinned = clampPos(drag.originX + dx, drag.originY + dy);
    at = { ...pinned }; vel.x = 0; vel.y = 0; flying = false;
  });
  const endDrag = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const wasDrag = drag.moved; drag = null;
    rider.classList.remove('is-dragging');
    if (!wasDrag) { nudged = performance.now(); rider.dispatchEvent(new CustomEvent('closet-poked', { bubbles: true })); }
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  const arm = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  arm.setAttribute('class', 'coach-reach'); arm.setAttribute('aria-hidden', 'true');
  arm.innerHTML = ARM;
  const solid = make('canvas', 'coach-solid'); // the model, body and arm together
  document.body.append(rider, arm, solid);
  const ink = solid.getContext('2d');
  const paths = [...arm.querySelectorAll(':scope > path')];
  const shoulder = arm.querySelector('.reach-shoulder'); const hand = arm.querySelector('.reach-hand'); const inner = arm.querySelector('.reach-hand-in');
  let coiled = 0;
  const vel = { x: 0, y: 0 }; let landed = -1e9; let flying = false; // the model's flight
  let born = 0; let at = null; let goal = null; let stretch = 0; let then = 0; let nudged = -1e9; let tapped = -1e9; let settled = false; let shown = false;

  const show = (on) => {
    shown = on;
    rider.classList.toggle('is-on', on);
    if (!on) { arm.classList.remove('is-on'); solid.classList.remove('is-on'); }
  };

  function follow(aim, low) {
    if (!aim) { leave(); return; }
    const now = performance.now(); const dt = Math.min((now - then) / 1000, 0.05); then = now;
    const calm = still(); const w = window.innerWidth;
    const size = w < 700 ? 108 : 132;
    const model = !drawn && modelReady();
    const waitingForModel = !drawn && !model && expectingModel();
    rider.classList.toggle('is-solid', model);
    const spot = pinned
      ? { ...clampPos(pinned.x, pinned.y), tx: aim.left + aim.width / 2, ty: aim.top + aim.height / 2 }
      : spotFor(aim, size, low, model || waitingForModel);
    if (goal && Math.hypot(spot.tx - goal.tx, spot.ty - goal.ty) > 60) stretch = calm ? 1 : Math.min(stretch, 0.15); // a new thing to point at
    goal = spot;
    if (!shown) { // he flies up from the lower right
      at = { x: calm ? spot.x : spot.x + 70, y: calm ? spot.y : spot.y + 140 };
      stretch = calm ? 1 : 0; born = now; show(true);
      vel.x = calm ? 0 : -520; vel.y = 0; flying = !calm; // thrown sideways, so he comes in on an arc
    }
    const gasping = drawn && gasp && !calm && now - born < GASP;
    // Never flash the 2D SVG hand while the 3D GLB model is still loading.
    arm.classList.toggle('is-on', !gasping && !model && !waitingForModel);
    solid.classList.toggle('is-on', model);
    if (model && !calm) { // a weighted spring: he overshoots once and settles
      for (let left = dt; left > 0; left -= 0.008) {
        const step = Math.min(left, 0.008); const hold = Math.exp(-11.5 * step);
        vel.x = (vel.x + (spot.x - at.x) * 62 * step) * hold; vel.y = (vel.y + (spot.y - at.y) * 62 * step) * hold;
        at.x += vel.x * step; at.y += vel.y * step;
      }
      const near = Math.hypot(spot.x - at.x, spot.y - at.y);
      if (near > 60) flying = true; else if (flying && near < 14) { flying = false; landed = now; }
    } else {
      const k = calm ? 1 : 1 - Math.exp(-dt * 5.5);
      at.x += (spot.x - at.x) * k; at.y += (spot.y - at.y) * k;
    }
    const arrived = Math.hypot(spot.x - at.x, spot.y - at.y) < 26;
    if (gasping || waitingForModel) stretch = 0;
    else if (arrived) {
      if (model && !calm && stretch === 0) { coiled ||= now; } // winds up first
      if (!model || calm || stretch > 0 || (coiled && now - coiled > WIND)) { stretch = calm ? 1 : Math.min(1, stretch + dt * (model ? 1.9 : 2.1)); coiled = 0; }
    }
    if (stretch >= 1 && !settled) { settled = true; tapped = now; } else if (stretch < 1) settled = false; // arrives, then taps twice
    rider.style.width = rider.style.height = `${size}px`;
    rider.style.transform = `translate(${at.x}px, ${at.y}px)`;
    // his bubble stays on the screen, whichever side he is on
    const floor = Math.min(window.innerHeight, ...[...document.querySelectorAll('.coach-dock, .mobile-tabbar')].map((bar) => bar.getBoundingClientRect().top || window.innerHeight));
    talk.style.left = `${Math.max(8, Math.min(w - 218, at.x + size / 2 - 105)) - at.x}px`;
    const wantBelow = at.y < 110 || aim.top + aim.height / 2 < at.y;
    talk.classList.toggle('is-below', wantBelow && at.y + size + 140 < floor); // never clip behind the bottom bar

    // he is drawn pointing left; mirror him when the target is to his right
    const mirrored = spot.tx > at.x + size / 2;
    bot.style.transform = mirrored && !model ? 'scaleX(-1)' : ''; // the model mirrors itself
    const s = drawn ? { x: (SOCKET[0] - 0.5) * size, y: SOCKET[1] * size } : bot.shoulder();
    const sx = at.x + size / 2 + (mirrored ? -s.x : s.x); const sy = at.y + s.y;
    if (!drawn) bot.gaze = [(mirrored ? -1 : 1) * Math.max(-1, Math.min(1, (spot.tx - sx) / 200)), Math.max(-1, Math.min(1, (sy - spot.ty) / 200))];

    // the fingertip stops on the edge of the lit hole, on the line from the shoulder
    const dx = spot.tx - sx; const dy = spot.ty - sy; const far = Math.hypot(dx, dy) || 1;
    const inside = Math.min((aim.width / 2 + PAD) / (Math.abs(dx) || 1e-3), (aim.height / 2 + PAD) / (Math.abs(dy) || 1e-3), 0.9);
    const ex = spot.tx - dx * inside; const ey = spot.ty - dy * inside;
    // an elastic stretch that overshoots a touch, then a patient little jab
    const t = stretch - 1; const eased = stretch >= 1 ? 1 : 1 + t * t * (2.7 * t + 1.7);
    const since = (now - nudged) / 1000;
    let tapT = (now - tapped) / 1000; // two sharp jabs, then back to the patient one
    if (model && stretch >= 1) tapT %= 3.4; // the model holds the point, and raps twice now and then
    const knock = calm || tapT > 0.5 ? 0 : Math.max(0, Math.sin(tapT * 4 * Math.PI)) ** 0.6 * 9;
    const jab = calm || stretch < 1 ? 0 : (tapT > 0.5 ? Math.sin(now / (model ? 620 : 170)) * (model ? 1.2 : 3.5) - 3.5 : -3.5) + knock;
    const length = Math.max(HAND + 4, (Math.hypot(ex - sx, ey - sy) + jab) * Math.max(eased, 0));
    const ux = dx / far; const uy = dy / far;
    const tipX = sx + ux * length; const tipY = sy + uy * length;
    const bend = Math.min(34, length * 0.2) * (ux > 0 ? 1 : -1);
    const cx = (sx + tipX) / 2 - uy * bend; const cy = (sy + tipY) / 2 + ux * bend;
    const angle = Math.atan2(tipY - cy, tipX - cx);
    const flip = Math.cos(angle) < 0 ? -1 : 1;
    const wx = tipX - Math.cos(angle) * HAND + Math.sin(angle) * 4 * flip;
    const wy = tipY - Math.sin(angle) * HAND - Math.cos(angle) * 4 * flip;
    const d = `M${sx} ${sy}Q${cx} ${cy} ${wx} ${wy}`;
    for (const node of paths) node.setAttribute('d', d);
    shoulder.setAttribute('cx', sx); shoulder.setAttribute('cy', sy);
    hand.setAttribute('transform', `translate(${tipX} ${tipY}) rotate(${angle * 180 / Math.PI}) scale(1.22 ${1.22 * flip})`);
    // wrong tap: the finger wags "no" about the knuckle, side to side, fading out
    const lasts = model ? 1.35 : 0.9; // the model takes its time disapproving
    const wag = calm || since > lasts ? 0 : Math.sin(since * (model ? 17 : 30)) * (model ? 26 : 20) * (1 - since / lasts);
    inner.setAttribute('transform', `rotate(${wag} -26 0)`);
    // tap the wrong place and he minds
    if (drawn) face(gasping || since < 1.4 ? EXPRESSIONS.wrong : EXPRESSIONS.guide);
    else bot.setAttribute('mood', since < 1.4 ? 'mismatch' : 'ready');
    if (!model) return;
    const scale = Math.min((window.devicePixelRatio || 1) * 1.15, 2);
    const shake = calm || since > lasts ? 0 : Math.sin(since * 9.5) * 0.34 * (1 - since / lasts);
    const coil = coiled ? Math.sin(Math.min(1, (now - coiled) / WIND) * Math.PI / 2) : 0;
    const settle = (now - landed) / 1000;
    const squash = calm || settle > 0.22 ? 0 : Math.sin((settle / 0.22) * Math.PI) * 0.05; // one press, no jiggle
    const shot = bot.guide(now / 1000, dt, { body: { x: at.x, y: at.y, size }, tip: { x: tipX, y: tipY }, angle, stretch, mirrored, wag, shake, coil, squash }, scale);
    if (!shot) return;
    const { box, w: pw, h: ph } = shot;
    if (solid.width !== pw || solid.height !== ph) { solid.width = pw; solid.height = ph; }
    solid.style.width = `${box.w}px`; solid.style.height = `${box.h}px`; solid.style.transform = `translate(${box.x}px, ${box.y}px)`;
    ink.clearRect(0, 0, pw, ph); ink.drawImage(shot.source, 0, shot.top, pw, ph, 0, 0, pw, ph);
  }

  const say = (line, { nextLabel = '', onNext = null } = {}) => {
    const slot = talk.querySelector('.closet-line');
    if (slot) {
      slot.dataset.voiceLine = line || '';
      slot.textContent = line ? tDynamic(line) : '';
    }
    nextCb = onNext;
    if (nextLabel && onNext) {
      nextBtn.textContent = nextLabel === 'Next →' ? t('tutorial.nextArrow', 'Next →') : nextLabel === 'Got it' ? t('tutorial.gotIt', 'Got it') : tDynamic(nextLabel);
      nextBtn.hidden = false;
    } else {
      nextBtn.hidden = true;
      nextBtn.textContent = '';
    }
    rider.classList.toggle('is-saying', Boolean(line));
  };
  function leave() { if (shown) show(false); rider.classList.remove('is-saying', 'is-dragging'); nextCb = null; nextBtn.hidden = true; goal = null; settled = false; coiled = 0; drag = null; pinned = null; }
  return { follow, leave, say };
}

// After a wrong answer in a lesson his arm reaches to the right one. Never in an exam.
const RIGHT = '.loupe-spot.is-right, .option-button.is-right, .pick-card.is-right, .rack-piece.is-right';
let tutor = null; let aiming = 0;

export function coachLesson(run) {
  cancelAnimationFrame(aiming);
  if (!run?.checked || run.correct || run.stage === 'end' || document.querySelector('.has-coach-veil')) { tutor?.leave(); return; }
  tutor ||= createGuide({ gasp: true }); // add drawn: true to use the 2D guide with WebGL too
  const answer = run.lesson.stages.find((stage) => stage.id === run.queue[0])?.answer;
  const aim = () => {
    let box = document.querySelector(RIGHT)?.getBoundingClientRect();
    const ruler = !box && document.querySelector('.slider-range');
    if (ruler) { // the spot on the ruler where the thumb should have been
      const r = ruler.getBoundingClientRect(); const part = (answer - ruler.min) / (ruler.max - ruler.min);
      box = new DOMRect(r.left + 14 + part * (r.width - 28) - 14, r.top, 28, r.height);
    }
    tutor.follow(box, true);
    if (box) aiming = requestAnimationFrame(aim);
  };
  aim();
}
