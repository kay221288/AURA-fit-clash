// The one wall behind Learn, Clash, Wardrobe and Me (room.css). The four sections sit side by side
// in sidebar order, so a tab change slides toward the section it opens.
import { S, CLASH_VIEWS } from '../state.js';

const SECTIONS = ['learn', 'clash', 'wardrobe', 'me'];

export function section(view = S.view) {
  if (CLASH_VIEWS.has(view)) return 'clash';
  return view === 'Wardrobe' ? 'wardrobe' : view === 'Profile' ? 'me' : 'learn';
}

// 'next' (to the right along the wall), 'prev', or '' within one section.
export function slideTo(from, to = section()) {
  const step = SECTIONS.indexOf(to) - SECTIONS.indexOf(from);
  return !from || !step ? '' : step > 0 ? 'next' : 'prev';
}

// Decoration only. Idiomorph keeps this node across renders, so its images never reload.
export const roomLayer = () => `<div class="room" id="room" aria-hidden="true"><div class="room-lamps">${'<i></i>'.repeat(4)}</div><div class="room-floor"></div></div><div class="room-front" id="room-front" aria-hidden="true"></div><div class="room-drape" id="room-drape" aria-hidden="true"><span class="room-curtain curtain-start"></span><span class="room-curtain curtain-end"></span></div>`;
