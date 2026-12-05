// The hanging tags are pendulums: a mouse sweep, a swipe along the rail, a tap or keyboard focus
// pushes one, and a damped spring settles it in about 1.5s. Only `rotate` changes (room.css).
import { reduced } from './motion.js';

const STIFF = 55; const DAMP = 4.5; const MAX = 12;
const bodies = new Map(); // swinging tag -> { angle, speed }
let frame = 0; let then = 0;
const within = (value, limit) => Math.max(-limit, Math.min(limit, value));
const narrow = () => window.matchMedia('(max-width: 920px)').matches;

function push(tag, speed) {
  const chained = narrow(); // phones: tags hang in a chain, so they swing less and the exam board stays put
  if (!tag?.classList.contains('tag') || reduced() || (chained && tag.classList.contains('is-exam'))) return;
  const heavy = tag.matches('.is-locked, .is-rest, .is-soon') ? 0.5 : 1;
  const body = bodies.get(tag) || { angle: 0, speed: 0 };
  body.speed = within(body.speed + speed * heavy, 100 * heavy);
  bodies.set(tag, body);
  if (!frame) { then = performance.now(); frame = requestAnimationFrame(step); }
}

function step(now) {
  const dt = Math.min(0.032, Math.max(0, now - then) / 1000); then = now;
  for (const [tag, body] of bodies) {
    body.speed -= (STIFF * body.angle + DAMP * body.speed) * dt;
    body.angle = within(body.angle + body.speed * dt, narrow() ? 5 : MAX);
    const rest = !tag.isConnected || (Math.abs(body.angle) < 0.1 && Math.abs(body.speed) < 1);
    tag.style.rotate = rest ? '' : `${body.angle.toFixed(2)}deg`;
    if (rest) bodies.delete(tag);
  }
  frame = bodies.size ? requestAnimationFrame(step) : 0;
}

export function initSwing(root = document) {
  let mouse = null; const rails = new WeakMap();
  const tagOf = (node) => node.closest?.('.tag');
  root.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    const tag = tagOf(event.target); const last = mouse;
    mouse = { x: event.clientX, t: event.timeStamp, tag };
    if (!tag || !last || tag === last.tag) return;
    // clockwise moves a hanging body's foot left, so a push to the right is negative
    const speed = -within(((event.clientX - last.x) / Math.max(8, event.timeStamp - last.t)) * 60, 90);
    push(tag, speed); push(tag.previousElementSibling, speed * 0.2); push(tag.nextElementSibling, speed * 0.2);
  }, { passive: true });
  root.addEventListener('pointerdown', (event) => { if (event.pointerType !== 'mouse') push(tagOf(event.target), 55); }, { passive: true });
  // a sideways finger across the tags; passive, so the page still scrolls
  let finger = null;
  root.addEventListener('touchstart', (event) => { finger = event.touches[0].clientX; }, { passive: true });
  root.addEventListener('touchmove', (event) => {
    const { clientX: x, clientY: y } = event.touches[0];
    const tag = tagOf(document.elementFromPoint(x, y) || document.body);
    const moved = x - (finger ?? x); finger = x;
    if (tag && Math.abs(moved) > 2) push(tag, -within(moved * 4, 40));
  }, { passive: true });
  // swiping the rail: the tags trail behind the way their hooks move
  root.addEventListener('scroll', (event) => {
    const rail = event.target;
    if (!rail.classList?.contains('tags')) return;
    const moved = rail.scrollLeft - (rails.get(rail) ?? 0);
    rails.set(rail, rail.scrollLeft);
    for (const tag of rail.children) push(tag, -within(moved * 1.6, 40));
  }, { capture: true, passive: true });
  root.addEventListener('focusin', (event) => { if (event.target.matches(':focus-visible')) push(tagOf(event.target), 24); });
}
