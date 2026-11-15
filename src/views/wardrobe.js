import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';

const FILTERS = ['All pieces', 'Top', 'Bottom', 'Dress', 'Shoes', 'Outerwear', 'Accessory'];
const EMPTY_NAMES = { Top: 'tops', Bottom: 'bottoms', Dress: 'dresses', Shoes: 'shoes', Outerwear: 'outerwear', Accessory: 'accessories' };
const matches = (item, filter) => filter === 'All pieces' || String(item.category).toLowerCase() === filter.toLowerCase();

// A piece still saving in the background: an empty card until it's stored, then its photo.
function savingCard(job) {
  const failed = job.status === 'failed';
  const photo = job.preview ? `<img class="wardrobe-photo" src="${e(job.preview)}" alt="${e(job.name)}, ${e(job.category)}">` : `<span class="saving-shimmer" aria-hidden="true"></span>`;
  const note = failed ? `<small class="saving-error">Not saved: ${e(job.error)}</small>` : `<small>${job.status === 'done' ? 'Saved' : 'Saving…'}</small>`;
  const actions = failed ? `<div class="saving-actions"><button class="button primary" data-action="retry-save" data-id="${e(job.key)}">Retry</button><button class="button outline" data-action="dismiss-save" data-id="${e(job.key)}">Discard</button></div>` : '';
  return `<article class="wardrobe-card is-saving ${failed ? 'is-failed' : ''}" id="${e(job.key)}" aria-busy="${job.status === 'saving'}"><div class="wardrobe-visual">${photo}<span class="category-chip">${e(job.category[0]?.toUpperCase() + job.category.slice(1))}</span></div><div class="wardrobe-card-info"><div><strong>${e(job.name)}</strong>${note}</div></div>${actions}</article>`;
}

// Every piece is always rendered; the filter only hides cards, so Flip can animate leavers out.
function wardrobeCard(item, index, shown) {
  const tilt = index % 2 ? 3 : -3;
  return `<article class="wardrobe-card deal-tilt" id="piece-${e(item.id)}" style="--i:${Math.min(index, 12)};--r:${tilt}deg" data-tilt ${shown ? '' : 'hidden'}><button class="card-hit" data-modal="piece" data-id="${e(item.id)}" data-cursor="VIEW" aria-label="View ${e(item.name)}"></button><div class="wardrobe-visual ${e(item.icon)}" data-grow>${item.image_url ? `<img class="wardrobe-photo" src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}" loading="lazy" decoding="async">` : ''}<span class="category-chip">${e(item.category)}</span><button class="dots-button" data-action="remove-item" data-id="${e(item.id)}" aria-label="Remove ${e(item.name)}">${I('Close', 18)}</button></div><div class="wardrobe-card-info"><div><strong>${e(item.name)}</strong><small>${e(item.color || 'Everyday favorite')}</small></div><span class="owned-count">${plural(item.count || 0, 'look')}</span></div></article>`;
}

function wardrobePage() {
  const wardrobe = S.store.wardrobe;
  const selected = wardrobe.filter((item) => matches(item, S.filter));
  const noun = EMPTY_NAMES[S.filter];
  const empty = !noun || !wardrobe.length
    ? `<div class="empty-state">${sparkle()}<strong>Your wardrobe starts here.</strong><span>Add a few pieces, then build a look from what you own.</span><button class="button primary" data-modal="add-item">Add your first piece ${I('Arrow', 15)}</button></div>`
    : `<div class="empty-state" id="empty-${noun}">${sparkle()}<strong>No ${noun} yet.</strong><span>Add ${noun} to style them into a look.</span><button class="button primary" data-modal="add-item" data-id="${e(S.filter.toLowerCase())}">Add ${noun} ${I('Arrow', 15)}</button></div>`;
  const chips = FILTERS.map((name) => `<button class="${S.filter === name ? 'chosen' : ''}" data-filter="${e(name)}" aria-pressed="${S.filter === name}">${e(name)}</button>`).join('');
  return `<div class="page wardrobe-page"><div class="page-header"><div><h1>My Wardrobe</h1><p>Everything you own, ready to style.</p></div><div class="page-actions"><button class="button outline" data-view="Outfit Builder">Build a look</button><button class="button primary" data-modal="add-item">${I('Plus', 16)} Add a piece</button></div></div><div class="wardrobe-toolbar"><div class="filter-pills" role="group" aria-label="Filter by category">${chips}<span class="chip-ink" aria-hidden="true"></span></div><span aria-live="polite">${plural(selected.length, 'piece')}</span></div><div class="wardrobe-grid">${(S.saving || []).map(savingCard).join('')}${wardrobe.map((item, index) => wardrobeCard(item, index, matches(item, S.filter))).join('')}${selected.length || S.saving?.length ? '' : empty}</div><div class="wardrobe-footer"><button class="button primary" data-view="Outfit Builder">Continue to Outfit Builder ${I('Arrow', 15)}</button></div></div>`;
}


export { wardrobePage };
