// Ambient & interactive atelier idle animations for C.L.O.S.E.T. in Digital Wardrobe:
// swatch (Pantone fan), loupe (cursor-tracking inspection), hanger (spin + lapel flick),
// tape (tailor's measuring tape), and bowtie (bow-tie straighten + smug glint).
const IDLE_CYCLE = ['swatch', 'hanger', 'tape', 'bowtie', 'loupe'];
const reduced = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

let timer = 0;
let clearTimer = 0;
let index = 0;
let hoveringCard = false;
let bound = false;

function stage() {
  return document.querySelector('.wardrobe-idle-stage');
}

function playIdle(name, holdMs = 2700) {
  const el = stage();
  if (!el || reduced()) return;
  clearTimeout(clearTimer);
  el.dataset.idle = '';
  // force animation restart when cycling manually
  void el.offsetWidth;
  el.dataset.idle = name;
  if (holdMs > 0) {
    clearTimer = setTimeout(() => {
      const cur = stage();
      if (cur && !hoveringCard && cur.dataset.idle === name) cur.dataset.idle = '';
    }, holdMs);
  }
}

function tick() {
  const el = stage();
  if (!el) { stopWardrobeIdle(); return; }
  if (!hoveringCard && !reduced()) {
    const next = IDLE_CYCLE[index % IDLE_CYCLE.length];
    index += 1;
    playIdle(next, 2700);
  }
  timer = setTimeout(tick, 5200);
}

export function stopWardrobeIdle() {
  clearTimeout(timer);
  clearTimeout(clearTimer);
  timer = 0;
  clearTimer = 0;
  hoveringCard = false;
}

export function syncWardrobeIdle() {
  const el = stage();
  if (!el || reduced()) { stopWardrobeIdle(); return; }
  if (!bound && typeof document !== 'undefined') {
    bound = true;
    document.addEventListener('pointerover', (event) => {
      if (!stage()) return;
      if (event.target.closest?.('.wardrobe-card')) {
        hoveringCard = true;
        playIdle('loupe', 0);
      }
    });
    document.addEventListener('pointerout', (event) => {
      if (!hoveringCard) return;
      if (event.target.closest?.('.wardrobe-card') && !event.relatedTarget?.closest?.('.wardrobe-card')) {
        hoveringCard = false;
        const cur = stage();
        if (cur && cur.dataset.idle === 'loupe') cur.dataset.idle = '';
      }
    });
    document.addEventListener('click', (event) => {
      if (event.target.closest?.('.wardrobe-idle-stage')) {
        const next = IDLE_CYCLE[index % IDLE_CYCLE.length];
        index += 1;
        playIdle(next, 2700);
      }
    });
  }
  if (!timer) {
    // Show first fun animation quickly after entering Wardrobe so it feels alive right away.
    timer = setTimeout(tick, 900);
  }
}
