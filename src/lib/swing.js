// The hanging tags are pendulums: a mouse sweep, a swipe along the rail, a tap or keyboard focus
// pushes one, and a damped spring settles it in about 1.5s. Only `rotate` changes (room.css).
import { reduced } from './motion.js';
import { playSfx } from './sfx.js';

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

const carousels = new WeakMap(); // .tags -> { angle, target, vel, raf, dragging, moved, startX, lastX, lastT, count }
const TWO_PI = Math.PI * 2;
const wrapPi = (a) => { let r = (a + Math.PI) % TWO_PI; if (r < 0) r += TWO_PI; return r - Math.PI; };

function layoutCarousel(list, st) {
  const items = [...list.children];
  const n = items.length;
  if (!n) return;
  st.count = n;
  if (!narrow()) {
    items.forEach((tag) => {
      tag.style.removeProperty('transform');
      tag.style.removeProperty('z-index');
      tag.style.removeProperty('opacity');
      tag.style.removeProperty('filter');
      tag.classList.remove('is-centered', 'is-back');
    });
    return;
  }
  const railW = list.clientWidth || 358;
  const wheelW = Math.min(railW - 56, 296);
  const wheelH = wheelW * (283 / 960) * 0.58;
  const rx = wheelW * 0.44;
  const ry = wheelH * 0.43;
  const cy = 42 + wheelH * 0.49;
  const stepAngle = TWO_PI / n;
  const tilt = within(-st.vel * 1.4, 8);
  let best = 0; let bestCos = -2;
  items.forEach((tag, i) => {
    const theta = wrapPi(i * stepAngle - st.angle);
    const s = Math.sin(theta);
    const c = Math.cos(theta);
    if (c > bestCos) { bestCos = c; best = i; }
    const depth = (c + 1) / 2; // 0 back -> 1 front
    const scale = 0.56 + 0.44 * depth;
    const x = s * rx;
    const y = cy + c * ry + 12;
    const rotY = -s * 20;
    const back = c < 0;
    tag.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)}) perspective(800px) rotateY(${rotY.toFixed(1)}deg)${Math.abs(tilt) > 0.15 ? ` rotateZ(${tilt.toFixed(2)}deg)` : ''}`;
    tag.style.zIndex = String(back ? 7 + Math.round(depth * 12) : 20 + Math.round(depth * 20));
    tag.style.opacity = back ? (0.48 + 0.36 * depth).toFixed(2) : '1';
    tag.style.filter = back ? `brightness(${(0.76 + 0.16 * depth).toFixed(2)}) drop-shadow(0 6px 6px rgba(32,14,6,.28))` : `brightness(${(0.92 + 0.08 * depth).toFixed(2)})`;
    tag.classList.toggle('is-back', back);
  });
  items.forEach((tag, i) => tag.classList.toggle('is-centered', i === best));
  const dots = list.closest('.chapter')?.querySelectorAll('.rail-dot');
  dots?.forEach((dot, i) => dot.classList.toggle('is-active', i === best));
}

function animateCarousel(list, st) {
  if (st.raf) return;
  let last = performance.now();
  const tick = (now) => {
    const dt = Math.min(0.032, Math.max(0.004, (now - last) / 1000));
    last = now;
    if (!list.isConnected || !narrow()) { st.raf = 0; return; }
    if (!st.dragging && st.target != null) {
      const diff = st.target - st.angle;
      st.vel = (st.vel + diff * 210 * dt) * Math.exp(-24 * dt);
      st.angle += st.vel * dt;
      if (Math.abs(diff) < 0.003 && Math.abs(st.vel) < 0.03) {
        st.angle = st.target; st.vel = 0; st.target = null;
      }
    }
    layoutCarousel(list, st);
    st.raf = (st.dragging || st.target != null) ? requestAnimationFrame(tick) : 0;
  };
  st.raf = requestAnimationFrame(tick);
}

function spinTo(list, index) {
  const st = carousels.get(list);
  if (!st || !st.count) return;
  playSfx('hanger');
  const stepAngle = TWO_PI / st.count;
  const desired = index * stepAngle;
  const diff = wrapPi(desired - st.angle);
  if (reduced()) {
    st.angle += diff; st.target = null; st.vel = 0;
    layoutCarousel(list, st);
  } else {
    st.target = st.angle + diff;
    animateCarousel(list, st);
  }
}

export function syncRailFocus(rail) {
  if (!rail) return;
  const list = rail.classList.contains('tags') ? rail : rail.querySelector('.tags');
  if (!list) return;
  let st = carousels.get(list);
  if (!st) {
    const items = [...list.children];
    const currentIdx = Math.max(0, items.findIndex((t) => t.matches('.is-now, .is-rest, .is-current')));
    const stepAngle = items.length ? TWO_PI / items.length : 0;
    st = { angle: currentIdx * stepAngle, target: null, vel: 0, raf: 0, dragging: false, moved: false, startX: 0, lastX: 0, lastT: 0, lastMoveT: 0, count: items.length };
    carousels.set(list, st);
  }
  layoutCarousel(list, st);
}

export function initSwing(root = document) {
  let mouse = null; let activeList = null; const rails = new WeakMap();
  const tagOf = (node) => node.closest?.('.tag');
  root.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    const tag = tagOf(event.target); const last = mouse;
    mouse = { x: event.clientX, t: event.timeStamp, tag };
    if (!tag || !last || tag === last.tag) return;
    const speed = -within(((event.clientX - last.x) / Math.max(8, event.timeStamp - last.t)) * 60, 90);
    push(tag, speed); push(tag.previousElementSibling, speed * 0.2); push(tag.nextElementSibling, speed * 0.2);
  }, { passive: true });
  root.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' && !narrow()) push(tagOf(event.target), 55);
    if (!narrow()) return;
    const list = event.target?.closest?.('.tag-rail')?.querySelector('.tags');
    if (!list) return;
    syncRailFocus(list);
    const st = carousels.get(list);
    activeList = list;
    st.dragging = true; st.moved = false; st.target = null; st.vel = 0;
    st.startX = st.lastX = event.clientX; st.lastT = event.timeStamp; st.lastMoveT = performance.now();
  }, { passive: true });
  window.addEventListener('pointermove', (event) => {
    if (!narrow()) return;
    const list = activeList;
    const st = list && carousels.get(list);
    if (!st?.dragging) return;
    const dx = event.clientX - st.lastX;
    if (Math.abs(event.clientX - st.startX) > 6) st.moved = true;
    if (!st.moved) return;
    const dt = Math.max(0.008, (event.timeStamp - st.lastT) / 1000);
    const dAngle = -dx * 0.0105;
    st.angle += dAngle;
    const instantVel = within(dAngle / dt, 10);
    st.vel = st.vel * 0.4 + instantVel * 0.6;
    st.lastX = event.clientX; st.lastT = event.timeStamp;
    if (Math.abs(dx) > 0.5) st.lastMoveT = performance.now();
    layoutCarousel(list, st);
  }, { passive: true });
  const endDrag = () => {
    const list = activeList;
    activeList = null;
    const st = list && carousels.get(list);
    if (!st?.dragging) return;
    st.dragging = false;
    if (st.count) {
      const stepAngle = TWO_PI / st.count;
      const fresh = (performance.now() - st.lastMoveT) < 90;
      const recentVel = fresh ? st.vel : 0;
      const lead = st.moved ? within(recentVel * 0.12, stepAngle * 0.8) : 0;
      const target = Math.round((st.angle + lead) / stepAngle) * stepAngle;
      if (reduced()) {
        st.angle = target; st.target = null; st.vel = 0;
        layoutCarousel(list, st);
      } else if (Math.abs(target - st.angle) > 0.002 || Math.abs(recentVel) > 0.05) {
        st.target = target;
        st.vel = within(recentVel, 6);
        animateCarousel(list, st);
      }
      if (st.moved) setTimeout(() => { st.moved = false; }, 60);
    }
  };
  window.addEventListener('pointerup', endDrag, { passive: true });
  window.addEventListener('pointercancel', endDrag, { passive: true });
  // Tap a non-centered tag, a dot, or a chevron on phone to spin it to front-center
  root.addEventListener('click', (event) => {
    if (!narrow()) return;
    const stepBtn = event.target?.closest?.('.rail-step');
    if (stepBtn) {
      const list = stepBtn.closest('.chapter')?.querySelector('.tags');
      const st = list && carousels.get(list);
      if (st && st.count) {
        const stepAngle = TWO_PI / st.count;
        const cur = ((Math.round((st.target ?? st.angle) / stepAngle) % st.count) + st.count) % st.count;
        const delta = Number(stepBtn.dataset.step) || 0;
        spinTo(list, (cur + delta + st.count) % st.count);
      }
      return;
    }
    const dot = event.target?.closest?.('.rail-dot');
    if (dot) {
      const list = dot.closest('.chapter')?.querySelector('.tags');
      if (list) spinTo(list, Number(dot.dataset.dot) || 0);
      return;
    }
    const tag = tagOf(event.target);
    const list = tag?.closest?.('.tags');
    const st = list && carousels.get(list);
    if (!st) return;
    if (st.moved) { event.preventDefault(); event.stopPropagation(); return; }
    if (!tag.classList.contains('is-centered')) {
      event.preventDefault(); event.stopPropagation();
      spinTo(list, [...list.children].indexOf(tag));
    }
  }, { capture: true });
  window.addEventListener('resize', () => { root.querySelectorAll('.learn-page .tags').forEach(syncRailFocus); }, { passive: true });
  root.addEventListener('scroll', (event) => {
    const rail = event.target;
    if (!rail.classList?.contains('tags') && !rail.classList?.contains('tag-rail')) return;
    const moved = rail.scrollLeft - (rails.get(rail) ?? 0);
    rails.set(rail, rail.scrollLeft);
    const list = rail.classList.contains('tag-rail') ? rail.querySelector('.tags') : rail;
    if (!list) return;
    for (const tag of list.children) push(tag, -within(moved * 1.6, 40));
  }, { capture: true, passive: true });
  root.addEventListener('focusin', (event) => {
    const tag = tagOf(event.target);
    if (event.target.matches(':focus-visible')) push(tag, 24);
    if (narrow() && tag) {
      const list = tag.closest('.tags');
      if (list) spinTo(list, [...list.children].indexOf(tag));
    }
  });
}
