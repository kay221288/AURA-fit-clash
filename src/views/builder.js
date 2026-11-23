import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';
import { CATEGORIES } from '../lib/pieceQueue.js';

const SECTION_NAMES = { top: 'Tops', bottom: 'Bottoms', dress: 'Dresses', shoes: 'Shoes', outerwear: 'Outerwear', accessory: 'Accessories' };
const ADD_NAMES = { top: 'Top', bottom: 'Bottom', dress: 'Dress', shoes: 'Shoes', outerwear: 'Outerwear', accessory: 'Accessory' };

// The wardrobe by category, so a fit is built a part at a time: a top, a bottom, shoes...
// Pieces with a category outside the list go under Other. Missing categories become Add chips.
function pickerSections(outfit, photo) {
  const groups = [...CATEGORIES, 'other'].map((key) => ({
    key, items: S.store.wardrobe.filter((item) => (CATEGORIES.includes(item.category) ? item.category : 'other') === key),
  }));
  let index = 0;
  const piece = (item) => { const on = outfit.items.includes(item.id); const at = Math.min(index++, 12); return `<button class="picker-piece deal ${on ? 'picked' : ''}" style="--i:${at}" id="pick-${e(item.id)}" title="${e(item.name)}" data-action="toggle-piece" data-id="${e(item.id)}" aria-pressed="${on}" data-cursor="${on ? '' : 'ADD'}"><div class="picker-visual ${e(item.icon)}">${photo(item)}<span>${on ? I('Check', 15) : I('Plus', 15)}</span></div><strong>${e(item.name)}</strong></button>`; };
  const filled = groups.filter((group) => group.items.length).map((group) => {
    const chosen = group.items.filter((item) => outfit.items.includes(item.id)).length;
    return `<div class="picker-section" role="group" aria-labelledby="cat-${group.key}"><div class="picker-section-head"><h3 id="cat-${group.key}">${SECTION_NAMES[group.key] || 'Other'}</h3><span>${chosen ? `<b>${chosen}</b> / ` : ''}${group.items.length}</span></div><div class="piece-picker">${group.items.map(piece).join('')}</div></div>`;
  }).join('');
  const missing = groups.filter((group) => group.key !== 'other' && !group.items.length);
  const add = missing.length ? `<div class="picker-add" role="group" aria-label="Add a piece">${missing.map((group) => `<button type="button" class="picker-add-chip" data-modal="add-item" data-id="${group.key}">${I('Plus', 13)} ${ADD_NAMES[group.key]}</button>`).join('')}</div>` : '';
  return filled + add;
}


// Pieces are keyed (sel-*, pick-*) so a piece can fly from the picker into the look and back.
function builderPage() {
  const outfit = S.builder || { name: '', items: [] };
  const picked = S.store.wardrobe.filter((item) => outfit.items.includes(item.id));
  const count = picked.length; const min = S.store.minPieces || 2;
  const photo = (item) => (item.image_url ? `<img src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}" loading="lazy" decoding="async">` : '');
  return `<div class="page builder-page"><div class="page-header"><div><h1>Outfit Builder</h1></div></div><div class="builder-layout"><section class="builder-canvas"><div class="canvas-top"><span>YOUR LOOK</span><span class="piece-count" aria-live="polite"><span class="count-roll"><b id="count-${count}">${count}</b></span> ${count === 1 ? 'piece' : 'pieces'}${count < min ? ` · pick ${min - count} more` : ' selected'}</span></div><input class="look-name-input" id="outfit-name" maxlength="60" value="${e(outfit.name || '')}" placeholder="Name your look" aria-label="Look name"><div class="look-composition">${count ? picked.map((item) => `<div class="selected-piece ${e(item.icon)}" id="sel-${e(item.id)}">${photo(item)}<small title="${e(item.name)}">${e(item.name)}</small><button data-action="toggle-piece" data-id="${e(item.id)}" aria-label="Remove ${e(item.name)} from the look">${I('Close', 14)}</button></div>`).join('') : `<div class="empty-composition">${sparkle()}<strong>Build your next favorite</strong><span>Pick pieces from the wardrobe below.</span></div>`}</div><div class="save-wrap in-look"><button class="button primary" data-action="save-outfit" ${count >= min ? '' : 'disabled'}>Save look ${I('Arrow', 16)}</button></div><div class="owned-only">${I('Check', 17)} Your wardrobe only · ownership is checked when you save</div></section><section class="builder-pieces"><div class="subsection-head"><h2>Choose your pieces</h2><span>${S.store.wardrobe.length === 1 ? '1 item' : `${S.store.wardrobe.length} items`}</span></div>${pickerSections(outfit, photo)}</section></div>${savedLooks(photo)}</div>`;
}

// The looks saved so far, by name, so a saved look can be found and entered later.
function savedLooks(photo) {
  const outfits = S.store.outfits || [];
  const byId = new Map(S.store.wardrobe.map((item) => [item.id, item]));
  const body = outfits.length
    ? `<div class="saved-looks">${outfits.map((outfit) => { const pieces = (outfit.pieces || []).map((id) => byId.get(id)).filter(Boolean); const name = outfit.name || 'Untitled look'; return `<article class="saved-look" id="outfit-${e(outfit.id)}"><button class="card-hit" data-modal="outfit" data-id="${e(outfit.id)}" data-cursor="VIEW" aria-label="View ${e(name)}"></button><div class="saved-look-pieces" data-grow>${pieces.slice(0, 4).map((item) => `<span class="${e(item.icon)}">${photo(item)}</span>`).join('')}</div><strong>${e(name)}</strong><small>${plural(pieces.length, 'piece')}</small></article>`; }).join('')}</div>`
    : `<p class="saved-looks-empty">No saved looks yet.</p>`;
  return `<section class="saved-looks-section" aria-labelledby="saved-looks-title"><div class="subsection-head"><h2 id="saved-looks-title">Your saved looks</h2>${outfits.length ? `<button class="text-link" data-view="Explore">ENTER A CHALLENGE ${I('Arrow', 14)}</button>` : ''}</div>${body}</section>`;
}


export { builderPage };
