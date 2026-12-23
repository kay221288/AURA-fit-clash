// The Day Streak wax seal, in the sidebar and the phone bar. At rest it is still. It is stamped once when
// today's streak is earned, and a gold shine crosses it on mouse or pen hover and on keyboard focus.
import { S } from '../state.js';
import { reduced } from './motion.js';
import { playSfx } from './sfx.js';

// A new lesson or a mirror photo keeps the day.
export const keptToday = () => Boolean(S.store.today?.streakPaid || S.store.mirrorToday);

const milestone = (n) => n === 7 || n === 30 || (n >= 100 && n % 100 === 0);
const look = (streak, kept) => ({ state: !streak ? 'sleep' : kept ? 'kept' : 'waiting', gold: Boolean(streak) && milestone(streak) });

let seen = null; // what the seal last showed: { who, kept, streak }
let pending = null; // a stamp still to play, holding the count from before today
let stamping = false;
let retry = 0;
let drawn = 0; // the count the last render asked for

// The look and count to draw. While a stamp waits, that is still yesterday's.
export function sealFace(streak, kept) {
  const who = S.user?.id;
  if (!seen || seen.who !== who || !kept || reduced()) pending = null;
  if (seen && seen.who === who && kept && !seen.kept && !reduced()) pending = { from: seen.streak };
  seen = { who, kept, streak };
  const count = pending ? pending.from : streak;
  drawn = count;
  return { count, ...look(count, kept && !pending) };
}

// The wax is one gold image (public/room/seal-gold.webp), which also masks the shine (arena.css).
export const sealArt = (count) => `<span class="streak-seal" aria-hidden="true"><i class="seal-wax"></i><i class="seal-gleam"><i class="seal-shine"></i></i><strong>${count}</strong><i class="seal-spread"></i></span>`;

// Covered by a sheet, a veil or the edge of the screen: the stamp waits.
function inSight(orbit) {
  const box = orbit.querySelector('.streak-seal').getBoundingClientRect();
  return box.width > 0 && !document.hidden && orbit.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
}

const run = (node, frames, options) => node.animate(frames, options).finished.catch(() => {});

async function stamp(orbit) {
  const seal = orbit.querySelector('.streak-seal');
  const { count, state, gold } = { count: seen.streak, ...look(seen.streak, true) };
  pending = null; stamping = true;
  try {
    const high = 'scale(1.15)'; const low = 'scale(.93, .87)';
    await run(seal, [{ transform: 'scale(1)', filter: 'drop-shadow(0 2px 2px #0006)' }, { transform: high, filter: 'drop-shadow(0 12px 9px #0008)' }], { duration: 200, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'forwards' });
    await run(seal, [{ transform: high, filter: 'drop-shadow(0 12px 9px #0008)' }, { transform: low, filter: 'drop-shadow(0 1px 1px #0006)' }], { duration: 100, easing: 'cubic-bezier(.55, 0, 1, .45)', fill: 'forwards' });
    // impact
    orbit.classList.remove('is-sleep', 'is-waiting', 'is-kept');
    orbit.classList.add(`is-${state}`);
    orbit.classList.toggle('is-milestone', gold);
    seal.querySelector('strong').textContent = String(count);
    seal.getAnimations().forEach((anim) => anim.cancel());
    await Promise.all([
      run(seal.querySelector('.seal-spread'), [{ transform: 'scale(.9)', opacity: .9 }, { transform: 'scale(1.6)', opacity: 0 }], { duration: 300, easing: 'ease-out' }),
      // eases out to rest and stops: only the crown overshoots (DESIGN.md)
      run(seal, [{ transform: low }, { transform: low, offset: .2 }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' }),
    ]);
  } finally { stamping = false; }
}

// After every render. Until the seal can be seen, look again shortly.
export function playStamp(root) {
  clearTimeout(retry);
  if (stamping) return;
  const orbit = root.querySelector('.streak-orbit');
  // the morph leaves a focused button's children alone, so the number is set here as well
  const figure = orbit?.querySelector('strong');
  if (figure && figure.textContent !== String(drawn)) figure.textContent = String(drawn);
  if (!pending) return;
  if (orbit && !S.modal && inSight(orbit)) { playSfx('stamp'); stamp(orbit); return; }
  retry = setTimeout(() => playStamp(root), 400);
}

function shine(orbit) {
  if (stamping || pending || reduced()) return;
  const bar = orbit.querySelector('.seal-shine');
  if (bar.getAnimations().length) return;
  const timing = { duration: 700, easing: 'cubic-bezier(.45, 0, .55, 1)' };
  bar.animate([{ transform: 'translateX(-140%) rotate(25deg)', opacity: 1 }, { transform: 'translateX(300%) rotate(25deg)', opacity: 1 }], timing);
  orbit.querySelector('.streak-seal strong').animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.6)', offset: .5 }, { filter: 'brightness(1)' }], timing);
}

if (typeof document !== 'undefined') {
  let over = false; // one shine per visit of the pointer, even if the seal is redrawn under it
  const orbitOf = (node) => node?.closest?.('.streak-orbit');
  document.addEventListener('pointerover', (event) => {
    const orbit = orbitOf(event.target);
    if (!orbit || event.pointerType === 'touch' || over) return;
    over = true; shine(orbit);
  });
  document.addEventListener('pointerout', (event) => { if (orbitOf(event.target) && !orbitOf(event.relatedTarget)) over = false; });
  document.addEventListener('focusin', (event) => { const orbit = orbitOf(event.target); if (orbit?.matches(':focus-visible')) shine(orbit); });
}
