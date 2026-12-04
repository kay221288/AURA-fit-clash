// C.L.O.S.E.T. as the tutorial's guide: he rides a rail to a spot beside whatever the player has
// to use, and his arm stretches out from the shoulder until the finger is on it.
import { canCloset3D } from './closet3d.js';

const PAD = 8;
const HAND = 55; // wrist to fingertip
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ARM = `<path class="reach-edge"/><path class="reach-gold"/><path class="reach-joint"/><path class="reach-shine"/>
<circle class="reach-shoulder" r="6.5"/>
<g class="reach-hand"><path class="reach-finger-edge" d="M-31-7L-23-13-16-11M-22-3L5 0M-22 4L-15 6-21 9M-26 8L-21 11-28 13"/><path class="reach-finger" d="M-31-7L-23-13-16-11M-22-3L5 0M-22 4L-15 6-21 9M-26 8L-21 11-28 13"/><path class="reach-palm" d="M-41-5L-25-10Q-16-8-18 1L-23 9Q-30 12-41 5Z"/><path class="reach-seam" d="M-36-6V6M-13-5l-1 6M-4-4l-1 6"/></g>`;

const make = (tag, className) => { const node = document.createElement(tag); node.className = className; node.setAttribute('aria-hidden', 'true'); return node; };

// Beside the target: above it when there is room, otherwise below, and toward the middle of the screen.
function spotFor(aim, size, low) {
  const w = window.innerWidth; const h = window.innerHeight;
  const tx = aim.left + aim.width / 2; const ty = aim.top + aim.height / 2;
  const above = low && aim.bottom + size + 220 < h ? false : aim.top > size + 80; // low: keep off the question
  let y = above ? aim.top - size - 52 : aim.bottom + 40;
  const reach = Math.min(150, w * 0.32);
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
  return { x, y, tx, ty };
}

export function createGuide() {
  if (!canCloset3D()) return null;
  const rail = make('div', 'coach-rail');
  const rider = make('div', 'coach-guide');
  const bot = document.createElement('closet-3d');
  bot.setAttribute('mood', 'ready'); bot.setAttribute('data-who', 'coach'); bot.setAttribute('reach', '');
  rider.append(bot);
  const arm = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  arm.setAttribute('class', 'coach-reach'); arm.setAttribute('aria-hidden', 'true');
  arm.innerHTML = ARM;
  document.body.append(rail, rider, arm);
  const paths = [...arm.querySelectorAll(':scope > path')];
  const shoulder = arm.querySelector('.reach-shoulder'); const hand = arm.querySelector('.reach-hand');
  let at = null; let goal = null; let stretch = 0; let then = 0; let nudged = -1e9; let shown = false;

  const show = (on) => { shown = on; for (const node of [rail, rider, arm]) node.classList.toggle('is-on', on); };

  function follow(aim, low) {
    if (!aim) { leave(); return; }
    const now = performance.now(); const dt = Math.min((now - then) / 1000, 0.05); then = now;
    const calm = still(); const w = window.innerWidth;
    const size = w < 700 ? 108 : 132;
    const spot = spotFor(aim, size, low);
    if (goal && Math.hypot(spot.tx - goal.tx, spot.ty - goal.ty) > 60) stretch = calm ? 1 : Math.min(stretch, 0.15); // a new thing to point at
    goal = spot;
    if (!shown) { // he comes in from the nearer wall
      at = { x: calm ? spot.x : spot.x + size / 2 < w / 2 ? -size - 20 : w + 20, y: spot.y };
      stretch = calm ? 1 : 0; show(true);
    }
    const k = calm ? 1 : 1 - Math.exp(-dt * 5.5);
    at.x += (spot.x - at.x) * k; at.y += (spot.y - at.y) * k;
    const arrived = Math.hypot(spot.x - at.x, spot.y - at.y) < 26;
    if (arrived) stretch = calm ? 1 : Math.min(1, stretch + dt * 2.1);
    rider.style.width = rider.style.height = `${size}px`;
    rider.style.transform = `translate(${at.x}px, ${at.y}px)`;
    rail.style.transform = `translateY(${at.y + size * 0.028}px)`;

    // he is drawn pointing left; mirror him when the target is to his right
    const mirrored = spot.tx > at.x + size / 2;
    bot.style.transform = mirrored ? 'scaleX(-1)' : '';
    const s = bot.shoulder();
    const sx = at.x + size / 2 + (mirrored ? -s.x : s.x); const sy = at.y + s.y;
    bot.gaze = [(mirrored ? -1 : 1) * Math.max(-1, Math.min(1, (spot.tx - sx) / 200)), Math.max(-1, Math.min(1, (sy - spot.ty) / 200))];

    // the fingertip stops on the edge of the lit hole, on the line from the shoulder
    const dx = spot.tx - sx; const dy = spot.ty - sy; const far = Math.hypot(dx, dy) || 1;
    const inside = Math.min((aim.width / 2 + PAD) / (Math.abs(dx) || 1e-3), (aim.height / 2 + PAD) / (Math.abs(dy) || 1e-3), 0.9);
    const ex = spot.tx - dx * inside; const ey = spot.ty - dy * inside;
    // an elastic stretch that overshoots a touch, then a patient little jab
    const t = stretch - 1; const eased = stretch >= 1 ? 1 : 1 + t * t * (2.7 * t + 1.7);
    const since = (now - nudged) / 1000;
    const jab = calm || stretch < 1 ? 0 : Math.sin(now / 170) * 3.5 - 3.5 + (since < 0.9 ? Math.sin(since * 21) * 11 * (1 - since / 0.9) : 0);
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
    bot.setAttribute('mood', since < 1.4 ? 'mismatch' : 'ready'); // tap the wrong place and he minds
  }

  function leave() { if (shown) show(false); goal = null; }
  return { follow, leave, nudge: () => { nudged = performance.now(); } };
}

// After a wrong answer in a lesson his arm reaches to the right one. Never in an exam.
const RIGHT = '.loupe-spot.is-right, .option-button.is-right, .pick-card.is-right, .rack-piece.is-right';
let tutor = null; let aiming = 0;

export function coachLesson(run) {
  cancelAnimationFrame(aiming);
  if (!run?.checked || run.correct || run.stage === 'end' || document.querySelector('.has-coach-veil')) { tutor?.leave(); return; }
  tutor ||= createGuide();
  if (!tutor) return;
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
