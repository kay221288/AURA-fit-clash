import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';

// Pieces are keyed (sel-*, pick-*) so a piece can fly from the picker into the look and back.
function builderPage() {
  const outfit = S.builder || { name: '', items: [] };
  const picked = S.store.wardrobe.filter((item) => outfit.items.includes(item.id));
  const count = picked.length;
  const photo = (item) => (item.image_url ? `<img src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}" loading="lazy" decoding="async">` : '');
  return `<div class="page builder-page"><div class="page-header"><div><h1>Outfit Builder</h1><p>Every look starts with pieces you already own.</p></div><div class="save-wrap"><button class="button primary" data-action="save-outfit" ${count ? '' : 'disabled aria-describedby="save-hint"'}>Save look ${I('Arrow', 16)}</button>${count ? '' : '<small id="save-hint" class="save-hint">Pick at least one piece to save a look.</small>'}</div></div><div class="builder-layout"><section class="builder-canvas"><div class="canvas-top"><span>YOUR LOOK</span><span class="piece-count" aria-live="polite"><span class="count-roll"><b id="count-${count}">${count}</b></span> ${count === 1 ? 'piece' : 'pieces'} selected</span></div><input class="look-name-input" id="outfit-name" maxlength="60" value="${e(outfit.name || '')}" placeholder="Name your look" aria-label="Look name"><div class="look-composition">${count ? picked.map((item) => `<div class="selected-piece ${e(item.icon)}" id="sel-${e(item.id)}">${photo(item)}<small>${e(item.name)}</small><button data-action="toggle-piece" data-id="${e(item.id)}" aria-label="Remove ${e(item.name)} from the look">${I('Close', 14)}</button></div>`).join('') : `<div class="empty-composition">${sparkle()}<strong>Build your next favorite</strong><span>Pick pieces from the wardrobe below.</span></div>`}</div><div class="owned-only">${I('Check', 17)} Your wardrobe only · ownership is checked when you save</div></section><section class="builder-pieces"><div class="subsection-head"><h2>Choose your pieces</h2><span>${S.store.wardrobe.length === 1 ? '1 item' : `${S.store.wardrobe.length} items`}</span></div><div class="piece-picker">${S.store.wardrobe.map((item, index) => { const on = outfit.items.includes(item.id); return `<button class="picker-piece deal ${on ? 'picked' : ''}" style="--i:${Math.min(index, 12)}" id="pick-${e(item.id)}" data-action="toggle-piece" data-id="${e(item.id)}" aria-pressed="${on}" data-cursor="${on ? '' : 'ADD'}"><div class="picker-visual ${e(item.icon)}">${photo(item)}<span>${on ? I('Check', 15) : I('Plus', 15)}</span></div><strong>${e(item.name)}</strong><small>${e(item.category)}</small></button>`; }).join('')}</div></section></div>${savedLooks(photo)}</div>`;
}

// The looks saved so far, by name, so a saved look can be found and entered later.
function savedLooks(photo) {
  const outfits = S.store.outfits || [];
  const byId = new Map(S.store.wardrobe.map((item) => [item.id, item]));
  const body = outfits.length
    ? `<div class="saved-looks">${outfits.map((outfit) => { const pieces = (outfit.pieces || []).map((id) => byId.get(id)).filter(Boolean); return `<article class="saved-look"><div class="saved-look-pieces">${pieces.slice(0, 4).map((item) => `<span class="${e(item.icon)}">${photo(item)}</span>`).join('')}</div><strong>${e(outfit.name || 'Untitled look')}</strong><small>${plural(pieces.length, 'piece')}</small></article>`; }).join('')}</div>`
    : `<p class="saved-looks-empty">No saved looks yet. Name a look above and save it: it shows up here, and in the Saved outfit list when you enter a challenge.</p>`;
  return `<section class="saved-looks-section" aria-labelledby="saved-looks-title"><div class="subsection-head"><h2 id="saved-looks-title">Your saved looks</h2>${outfits.length ? `<button class="text-link" data-view="Explore">ENTER A CHALLENGE ${I('Arrow', 14)}</button>` : ''}</div>${body}</section>`;
}


export { builderPage };
