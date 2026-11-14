import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';

const FILTERS = ['All pieces', 'Top', 'Bottom', 'Dress', 'Shoes', 'Outerwear', 'Accessory'];
const EMPTY_NAMES = { Top: 'tops', Bottom: 'bottoms', Dress: 'dresses', Shoes: 'shoes', Outerwear: 'outerwear', Accessory: 'accessories' };

function wardrobePage() {
  const all = S.filter === 'All pieces';
  const selected = all ? S.store.wardrobe : S.store.wardrobe.filter((item) => String(item.category).toLowerCase() === S.filter.toLowerCase());
  const noun = EMPTY_NAMES[S.filter];
  const empty = all || !S.store.wardrobe.length
    ? `<div class="empty-state">${sparkle()}<strong>Your wardrobe starts here.</strong><span>Add a few pieces, then build a look from what you own.</span><button class="button primary" data-modal="add-item">Add your first piece ${I('Arrow', 15)}</button></div>`
    : `<div class="empty-state">${sparkle()}<strong>No ${noun} yet.</strong><span>Add ${noun} to style them into a look.</span><button class="button primary" data-modal="add-item">Add ${noun} ${I('Arrow', 15)}</button></div>`;
  return `<div class="page wardrobe-page"><div class="page-header"><div><h1>My Wardrobe</h1><p>Everything you own, ready to style.</p></div><div class="page-actions"><button class="button outline" data-view="Outfit Builder">Build a look</button><button class="button primary" data-modal="add-item">${I('Plus', 16)} Add a piece</button></div></div><div class="wardrobe-toolbar"><div class="filter-pills">${FILTERS.map((name) => `<button class="${S.filter === name ? 'chosen' : ''}" data-filter="${e(name)}" aria-pressed="${S.filter === name}">${e(name)}</button>`).join('')}</div><span aria-live="polite">${plural(selected.length, 'piece')}</span></div><div class="wardrobe-grid">${selected.map((item) => `<article class="wardrobe-card"><div class="wardrobe-visual ${e(item.icon)}">${item.image_url ? `<img class="wardrobe-photo" src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}">` : ''}<span class="category-chip">${e(item.category)}</span><button class="dots-button" data-action="remove-item" data-id="${e(item.id)}" aria-label="Remove ${e(item.name)}">${I('Close', 18)}</button></div><div class="wardrobe-card-info"><div><strong>${e(item.name)}</strong><small>${e(item.color || 'Everyday favorite')}</small></div><span class="owned-count">${plural(item.count || 0, 'look')}</span></div></article>`).join('')}${selected.length ? '' : empty}</div><div class="wardrobe-footer"><button class="button primary" data-view="Outfit Builder">Continue to Outfit Builder ${I('Arrow', 15)}</button></div></div>`;
}


export { wardrobePage };
