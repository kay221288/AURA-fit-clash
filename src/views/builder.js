import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';
import { piecePhoto } from '../lib/media.js';

function builderPage() {
  const outfit = S.builder || { name: '', items: [] };
  const picked = S.store.wardrobe.filter((item) => outfit.items.includes(item.id));
  return `<div class="page"><div class="page-header"><div><span class="eyebrow">BUILT FROM YOUR CLOSET</span><h1>Outfit Builder</h1><p>Every look starts with pieces you already own.</p></div><button class="button primary" data-action="save-outfit">Save look ${I('Arrow', 16)}</button></div><div class="builder-layout"><section class="builder-canvas"><div class="canvas-top"><span>YOUR LOOK</span><span>${picked.length} pieces selected</span></div><input class="look-name-input" id="outfit-name" maxlength="60" value="${e(outfit.name || '')}" placeholder="Name your look" aria-label="Look name"><div class="look-composition">${picked.length ? picked.map((item) => `<div class="selected-piece ${e(item.icon)}">${item.image_url ? `<img src="${e(item.image_url)}" alt="">` : `<img class="editorial" src="${piecePhoto(item.category, item.id, item.name)}" alt="" loading="lazy">`}<small>${e(item.name)}</small><button data-action="toggle-piece" data-id="${e(item.id)}" aria-label="Remove ${e(item.name)}">${I('Close', 14)}</button></div>`).join('') : `<div class="empty-composition">${sparkle()}<strong>Build your next favorite</strong><span>Pick pieces from the wardrobe below.</span></div>`}</div><div class="owned-only">${I('Check', 17)} Your wardrobe only · ownership is checked when you save</div></section><section class="builder-pieces"><div class="subsection-head"><h2>Choose your pieces</h2><span>${S.store.wardrobe.length} items</span></div><div class="piece-picker">${S.store.wardrobe.map((item) => `<button class="picker-piece ${outfit.items.includes(item.id) ? 'picked' : ''}" data-action="toggle-piece" data-id="${e(item.id)}"><div class="picker-visual ${e(item.icon)}">${item.image_url ? `<img src="${e(item.image_url)}" alt="">` : `<img class="editorial" src="${piecePhoto(item.category, item.id, item.name)}" alt="" loading="lazy">`}<span>${outfit.items.includes(item.id) ? I('Check', 15) : I('Plus', 15)}</span></div><strong>${e(item.name)}</strong><small>${e(item.category)}</small></button>`).join('')}</div></section></div></div>`;
}


export { builderPage };
