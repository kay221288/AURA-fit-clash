import { S } from '../state.js';
import { e, I, plural } from '../lib/ui.js';
import { isWhole } from '../lib/fit.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';

const FILTERS = ['All pieces', 'Top', 'Bottom', 'Dress', 'Shoes', 'Outerwear', 'Accessory'];
const EMPTY_NAMES = { Top: 'tops', Bottom: 'bottoms', Dress: 'dresses', Shoes: 'shoes', Outerwear: 'outerwear', Accessory: 'accessories' };
const matches = (item, filter) => filter === 'All pieces' || String(item.category).toLowerCase() === filter.toLowerCase();

// A piece still saving in the background: an empty card until it's stored, then its photo.
function savingCard(job) {
  const failed = job.status === 'failed';
  const photo = job.preview ? `<img class="wardrobe-photo" src="${e(job.preview)}" alt="${e(job.name)}, ${e(job.category)}">` : `<span class="saving-shimmer" aria-hidden="true"></span>`;
  const busy = job.status === 'saving' ? closet2dTag(EXPRESSIONS.scanning, { kind: 'c2-saving' }) : '';
  const note = failed ? `<small class="saving-error">Not saved: ${e(job.error)}</small>` : `<small>${job.status === 'done' ? 'Saved' : 'Saving…'}</small>`;
  const actions = failed ? `<div class="saving-actions"><button class="button primary" data-action="retry-save" data-id="${e(job.key)}">Retry</button><button class="button outline" data-action="dismiss-save" data-id="${e(job.key)}">Discard</button></div>` : '';
  return `<article class="wardrobe-card is-saving ${failed ? 'is-failed' : ''}" id="${e(job.key)}" aria-busy="${job.status === 'saving'}"><div class="wardrobe-visual">${photo}${busy}<span class="category-chip">${e(job.category[0]?.toUpperCase() + job.category.slice(1))}</span></div><div class="wardrobe-card-info"><strong>${e(job.name)}</strong>${note}</div>${actions}</article>`;
}

const SORTS = { newest: 'Newest', name: 'Name', looks: 'Most looks' };
// The server sends pieces newest first, so "newest" keeps its order.
const ORDER = { name: (a, b) => String(a.name).localeCompare(String(b.name)), looks: (a, b) => (b.count || 0) - (a.count || 0) };
export { FILTERS, matches };
export const found = (item, query) => !query || [item.name, item.color, item.category].join(' ').toLowerCase().includes(query);

// Every piece is always rendered; the filter and search only hide cards, so Flip can animate leavers out.
function wardrobeCard(item, index, shown) {
  const tilt = index % 2 ? 3 : -3;
  return `<article class="wardrobe-card deal-tilt" id="piece-${e(item.id)}" style="--i:${Math.min(index, 12)};--r:${tilt}deg" data-tilt ${shown ? '' : 'hidden'}><button class="card-hit" data-modal="piece" data-id="${e(item.id)}" data-cursor="VIEW" aria-label="View ${e(item.name)}"></button><div class="wardrobe-visual ${e(item.icon)}" data-grow>${item.image_url ? `<img class="wardrobe-photo ${isWhole(item) ? 'is-whole' : ''}" src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}" loading="lazy" decoding="async">${item.ai_tidy ? '<span class="ai-tag" title="AI tidy photo">AI</span>' : ''}` : ''}<span class="category-chip">${e(item.category)}</span><button class="dots-button" data-action="remove-item" data-id="${e(item.id)}" aria-label="Remove ${e(item.name)}">${I('Close', 18)}</button></div><div class="wardrobe-card-info"><strong>${e(item.name)}</strong><div><small>${e(item.color || 'Everyday favorite')}</small><span class="owned-count">${plural(item.count || 0, 'look')}</span></div></div></article>`;
}

const curious = () => closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' });

function emptyShelf(wardrobe, query) {
  const noun = EMPTY_NAMES[S.filter];
  if (wardrobe.length && query) return `<div class="empty-state" id="empty-search">${curious()}<strong>No match.</strong></div>`;
  if (!noun || !wardrobe.length) return `<div class="empty-state">${curious()}<strong>Your wardrobe starts here.</strong><button class="button primary" data-modal="add-item">Add your first piece ${I('Arrow', 15)}</button></div>`;
  return `<div class="empty-state" id="empty-${noun}">${curious()}<strong>No ${noun} yet.</strong><span>Add ${noun} to style them into a look.</span><button class="button primary" data-modal="add-item" data-id="${e(S.filter.toLowerCase())}">Add ${noun} ${I('Arrow', 15)}</button></div>`;
}

function wardrobePage() {
  const wardrobe = S.store.wardrobe;
  const sort = SORTS[S.wardrobeSort] ? S.wardrobeSort : 'newest';
  const query = String(S.wardrobeQuery || '').trim().toLowerCase();
  const sorted = ORDER[sort] ? [...wardrobe].sort(ORDER[sort]) : wardrobe;
  const shown = (item) => matches(item, S.filter) && found(item, query);
  const count = wardrobe.filter(shown).length;
  const filled = count || S.saving?.length;
  const category = EMPTY_NAMES[S.filter] ? S.filter.toLowerCase() : '';
  const chips = FILTERS.map((name) => `<button class="${S.filter === name ? 'chosen' : ''}" data-filter="${e(name)}" aria-pressed="${S.filter === name}">${e(name)}</button>`).join('');
  const options = Object.entries(SORTS).map(([key, label]) => `<option value="${key}" ${sort === key ? 'selected' : ''}>${label}</option>`).join('');
  const addTile = `<button class="add-tile" data-modal="add-item" data-id="${e(category)}">${I('Plus', 28)}<span>Add piece</span></button>`;
  return `<div class="page wardrobe-page"><header class="wardrobe-head"><div class="room-board"><h1>My Wardrobe</h1></div><label class="wardrobe-search">${I('Search', 17)}<span class="sr-only">Search your wardrobe</span><input id="wardrobe-search" type="search" placeholder="Search your wardrobe" value="${e(S.wardrobeQuery || '')}" autocomplete="off"></label></header><section class="wall-case" aria-label="Your pieces"><div class="wardrobe-toolbar"><div class="filter-pills" role="group" aria-label="Filter by category">${chips}<span class="chip-ink" aria-hidden="true"></span></div><label class="wardrobe-sort"><span>Sort:</span><select id="wardrobe-sort">${options}</select></label><div class="page-actions"><button class="button primary" data-modal="add-item">${I('Plus', 16)} Add a piece</button></div></div><p class="sr-only" aria-live="polite">${plural(count, 'piece')}</p><div class="wardrobe-grid">${(S.saving || []).map(savingCard).join('')}${sorted.map((item, index) => wardrobeCard(item, index, shown(item))).join('')}${filled ? addTile : emptyShelf(wardrobe, query)}</div></section></div>`;
}


export { wardrobePage };
