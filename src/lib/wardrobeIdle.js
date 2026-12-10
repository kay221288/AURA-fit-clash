// Ambient & interactive 3D atelier idle habits for C.L.O.S.E.T. in Digital Wardrobe:
// Drives his real 3D rig (tie: straightens his 3D bow tie, polish: polishes his monocle eye,
// twirl: spins his 3D coat hanger, preen: smug brow arch, inspect: appraises hovered cards).
const IDLE_CYCLE = ['rack', 'swatch', 'loupe', 'tape', 'tie', 'polish', 'twirl', 'preen'];
const reduced = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

let timer = 0;
let index = 0;
let hoveringCard = false;
let bound = false;

function stage() {
  return document.querySelector('.wardrobe-idle-stage');
}

function playIdle(name) {
  const el = stage();
  if (!el || reduced()) return;
  el.dataset.idle = name;
  el.querySelector('closet-3d')?.performHabit?.(name);
}

function tick() {
  const el = stage();
  if (!el) { stopWardrobeIdle(); return; }
  if (!hoveringCard && !reduced()) {
    const next = IDLE_CYCLE[index % IDLE_CYCLE.length];
    index += 1;
    playIdle(next);
  }
  timer = setTimeout(tick, 5400);
}

export function stopWardrobeIdle() {
  clearTimeout(timer);
  timer = 0;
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
        if (!hoveringCard) {
          hoveringCard = true;
          playIdle('loupe');
        }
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
        playIdle(next);
      }
    });
  }
  if (!timer) {
    timer = setTimeout(tick, 800);
  }
}
