import { S, enterOpen } from '../state.js';
import { e, I, plural } from '../lib/ui.js';
import { isWhole, fitStyle } from '../lib/fit.js';
import { EXPRESSIONS, MOOD_FACES, closet2dTag } from '../lib/closet2d.js';
import { getDemoWeather, matchWardrobeWeather } from '../lib/wardrobeWeather.js';
import { coinPill } from './coins.js';
import { isGuiding } from './tutorial.js';

const FILTERS = ['All pieces', 'Top', 'Bottom', 'Dress', 'Shoes', 'Outerwear', 'Accessory'];
const EMPTY_NAMES = { Top: 'tops', Bottom: 'bottoms', Dress: 'dresses', Shoes: 'shoes', Outerwear: 'outerwear', Accessory: 'accessories' };
const matches = (item, filter) => filter === 'All pieces' || String(item.category).toLowerCase() === filter.toLowerCase();

export function garmentCurtain(closed = true) {
  return `<div class="garment-curtain ${closed ? 'is-closed' : 'is-opening'}" aria-hidden="true"><span class="garment-curtain-rod"></span><span class="garment-curtain-panel curtain-left"></span><span class="garment-curtain-panel curtain-right"></span><span class="garment-curtain-valance"></span></div>`;
}

// A piece still saving in the background: covered by a velvet curtain until it's stored, then parts to reveal its photo.
function savingCard(job) {
  const failed = job.status === 'failed';
  const saving = job.status === 'saving';
  const photo = job.preview ? `<img class="wardrobe-photo" src="${e(job.preview)}" alt="${e(job.name)}, ${e(job.category)}">` : '';
  const curtain = failed ? '' : garmentCurtain(saving);
  const note = failed ? `<small class="saving-error">Not saved: ${e(job.error)}</small>` : `<small>${job.status === 'done' ? 'Saved' : 'Uploading…'}</small>`;
  const actions = failed ? `<div class="saving-actions"><button class="button primary" data-action="retry-save" data-id="${e(job.key)}">Retry</button><button class="button outline" data-action="dismiss-save" data-id="${e(job.key)}">Discard</button></div>` : '';
  return `<article class="wardrobe-card is-saving ${failed ? 'is-failed' : ''}" id="${e(job.key)}" aria-busy="${saving}"><div class="wardrobe-visual">${photo}${curtain}<span class="category-chip">${e(job.category[0]?.toUpperCase() + job.category.slice(1))}</span></div><div class="wardrobe-card-info"><strong>${e(job.name)}</strong>${note}</div>${actions}</article>`;
}

const SORTS = { newest: 'Newest', name: 'Name', looks: 'Most looks' };
// The server sends pieces newest first, so "newest" keeps its order.
const ORDER = { name: (a, b) => String(a.name).localeCompare(String(b.name)), looks: (a, b) => (b.count || 0) - (a.count || 0) };
export { FILTERS, matches };
export const found = (item, query) => !query || [item.name, item.color, item.category].join(' ').toLowerCase().includes(query);

// Every piece is always rendered; the filter and search only hide cards, so Flip can animate leavers out.
function wardrobeCard(item, index, shown) {
  const tilt = index % 2 ? 3 : -3;
  const critic = Boolean(S.criticMode);
  const picked = critic && (S.criticPick || []).includes(item.id);
  const generating = S.tidyingPieceId === item.id;
  const revealed = !generating && S.revealedPieceId === item.id;
  const curtain = generating || revealed ? garmentCurtain(generating) : '';
  const imgStyle = fitStyle(item);
  const hitAction = critic ? `data-action="critic-pick" data-id="${e(item.id)}" aria-pressed="${picked}"` : `data-modal="piece" data-id="${e(item.id)}" data-cursor="VIEW"`;
  return `<article class="wardrobe-card deal-tilt${picked ? ' is-critic-picked' : ''}${generating ? ' is-generating' : ''}" id="piece-${e(item.id)}" style="--i:${Math.min(index, 12)};--r:${tilt}deg" data-tilt ${generating ? 'aria-busy="true"' : ''} ${shown ? '' : 'hidden'}><button class="card-hit" ${hitAction} aria-label="${critic ? `Select ${e(item.name)} for harmony check` : `View ${e(item.name)}`}">${picked ? `<span class="critic-badge" aria-hidden="true">${I('Check', 13)}</span>` : ''}</button><div class="wardrobe-visual ${e(item.icon)}" data-grow>${item.image_url ? `<img class="wardrobe-photo ${isWhole(item) ? 'is-whole' : ''}"${imgStyle ? ` style="${imgStyle}"` : ''} src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}" loading="lazy" decoding="async">` : ''}${curtain}<span class="category-chip">${e(item.category)}</span><button class="dots-button" data-action="remove-item" data-id="${e(item.id)}" aria-label="Remove ${e(item.name)}">${I('Close', 18)}</button></div><div class="wardrobe-card-info"><strong>${e(item.name)}</strong><div><small>${e(item.color || 'Everyday favorite')}</small><span class="owned-count">${plural(item.count || 0, 'look')}</span></div></div></article>`;
}

const curious = () => closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' });

function emptyShelf(wardrobe, query) {
  const noun = EMPTY_NAMES[S.filter];
  if (wardrobe.length && query) return `<div class="empty-state" id="empty-search">${curious()}<strong>No match.</strong></div>`;
  if (!noun || !wardrobe.length) return `<div class="empty-state">${curious()}<strong>Your wardrobe starts here.</strong><button class="button primary" data-modal="add-item">Add your first piece ${I('Arrow', 15)}</button></div>`;
  return `<div class="empty-state" id="empty-${noun}">${curious()}<strong>No ${noun} yet.</strong><span>Add ${noun} to style them into a look.</span><button class="button primary" data-modal="add-item" data-id="${e(S.filter.toLowerCase())}">Add ${noun} ${I('Arrow', 15)}</button></div>`;
}

const SPEAKER_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3L12 5v14l-5-4.5H4z"/><path class="mute-waves" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/><path class="mute-cross" d="m16 9.5 5 5m0-5-5 5"/></svg>';
const PLAY_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>';

const IDLE_PROPS = `<div class="wardrobe-idle-props" aria-hidden="true">
  <svg class="idle-prop prop-swatch" viewBox="0 0 46 46"><g transform="translate(8 38)"><rect class="sw-card sw-1" x="0" y="-30" width="12" height="30" rx="2.5" fill="#2c1816" stroke="#e3bf76" stroke-width="1"/><rect class="sw-card sw-2" x="0" y="-30" width="12" height="30" rx="2.5" fill="#8f1828" stroke="#e3bf76" stroke-width="1"/><rect class="sw-card sw-3" x="0" y="-30" width="12" height="30" rx="2.5" fill="#e3bf76" stroke="#7a4c18" stroke-width="1"/><rect class="sw-card sw-4" x="0" y="-30" width="12" height="30" rx="2.5" fill="#f7e8d6" stroke="#c89a4b" stroke-width="1"/><circle cx="6" cy="-4" r="2" fill="#e3bf76"/></g></svg>
  <svg class="idle-prop prop-loupe" viewBox="0 0 40 40"><circle cx="17" cy="17" r="10.5" fill="rgba(255,244,218,.28)" stroke="#d9ad52" stroke-width="2.6"/><circle cx="17" cy="17" r="7.5" fill="none" stroke="#fff4d6" stroke-width="1" stroke-dasharray="6 14"/><line x1="25" y1="25" x2="35" y2="35" stroke="#8a5a1e" stroke-width="3.6" stroke-linecap="round"/></svg>
  <svg class="idle-prop prop-hanger" viewBox="0 0 42 42"><path d="M10 28a14 14 0 1 1 22-4" fill="none" stroke="#e3bf76" stroke-width="2" stroke-dasharray="4 4" stroke-linecap="round"/><path class="lint-spark" d="M31 11l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#fff2c8"/></svg>
  <svg class="idle-prop prop-tape" viewBox="0 0 76 18"><rect x="2" y="4" width="72" height="10" rx="2" fill="#efd089" stroke="#8a5a1e" stroke-width="1.2"/><path d="M10 4v4M18 4v6M26 4v4M34 4v6M42 4v4M50 4v6M58 4v4M66 4v6" stroke="#6b3e14" stroke-width="1.2"/></svg>
  <svg class="idle-prop prop-bowtie" viewBox="0 0 36 22"><path d="M18 11 5 4v14zM18 11l13-7v14z" fill="#9e1b24" stroke="#f5d88e" stroke-width="1.2"/><circle cx="18" cy="11" r="2.8" fill="#5e0d14"/><path class="bow-glint" d="M29 2l1.2 3.2L33.5 6.5l-3.3 1.2L29 11l-1.2-3.3-3.3-1.2 3.3-1.3z" fill="#fff4d6"/></svg>
</div>`;

export function weatherStylistCard(wardrobe) {
  const w = S.wardrobeWeather || getDemoWeather();
  if (!w || w.status === 'loading') {
    const bot = `<div class="weather-stylist-bot wardrobe-idle-stage" title="Tap C.L.O.S.E.T."><closet-3d mood="idle" data-who="wardrobe-weather" aria-hidden="true">${closet2dTag('idle', { play: true, who: '2d-wardrobe-weather' })}</closet-3d>${IDLE_PROPS}</div>`;
    return `<section class="weather-stylist is-loading" aria-label="C.L.O.S.E.T. Weather Stylist">${bot}<div class="weather-stylist-copy"><span class="weather-stylist-eyebrow">TODAY'S FORECAST</span><p class="weather-stylist-line">C.L.O.S.E.T. is reading the sky…</p></div></section>`;
  }
  const result = matchWardrobeWeather(wardrobe, w);
  const meta = [result.label, w.wind ? `${w.wind} km/h wind` : '', w.precipitation > 0 ? `${w.precipitation} mm` : '', w.place || ''].filter(Boolean).join(' · ');
  const missingCat = result.missing[0] && ['outerwear', 'shoes', 'top', 'bottom', 'dress'].includes(result.missing[0]) ? result.missing[0] : '';
  const piecesHtml = result.ok
    ? `<ul class="weather-stylist-picks" aria-label="Recommended outfit">${result.pieces.map((item) => `<li><button type="button" data-modal="piece" data-id="${e(item.id)}" aria-label="${e(item.name)}">${item.image_url ? `<img src="${e(item.image_url)}" alt="" loading="lazy" decoding="async">` : I('Wardrobe', 18)}<span>${e(item.name)}</span></button></li>`).join('')}</ul>`
    : `<button type="button" class="button primary weather-upload-cta" data-modal="add-item" data-id="${e(missingCat)}">${I('Plus', 15)} UPLOAD MISSING PIECE</button>`;
  const bot = `<div class="weather-stylist-bot wardrobe-idle-stage" title="Tap C.L.O.S.E.T."><closet-3d mood="${e(result.mood)}" data-who="wardrobe-weather" aria-hidden="true">${closet2dTag(MOOD_FACES[result.mood] || 'idle', { play: true, who: '2d-wardrobe-weather' })}</closet-3d>${IDLE_PROPS}</div>`;
  const controls = `<div class="weather-stylist-audio"><button type="button" class="weather-icon-btn" data-action="weather-audio-play" data-audio="${e(result.audio)}" data-line="${e(result.line)}" aria-label="Play C.L.O.S.E.T. forecast voice" title="Play voice">${PLAY_ICON}</button><button type="button" class="weather-icon-btn weather-mute" data-action="weather-audio-mute" data-audio="${e(result.audio)}" aria-label="${w.muted ? 'Unmute forecast voice' : 'Mute forecast voice'}" aria-pressed="${Boolean(w.muted)}" title="${w.muted ? 'Unmute' : 'Mute'}">${SPEAKER_ICON}</button></div>`;
  const note = w.audioNote ? `<small class="weather-audio-note">${e(w.audioNote)}</small>` : '';
  return `<section class="weather-stylist is-${result.ok ? 'ok' : 'missing'}" data-weather-state="${e(result.state)}" aria-label="C.L.O.S.E.T. Weather Stylist">${bot}<div class="weather-stylist-copy"><div class="weather-stylist-top"><span class="weather-stylist-eyebrow">TODAY'S FORECAST · ${e(w.temp)}°C</span><span class="weather-stylist-meta">${e(meta)}</span></div><p class="weather-stylist-line">${e(result.line)}</p>${note}</div><div class="weather-stylist-side">${piecesHtml}${controls}</div></section>`;
}

export function wardrobeFloatingCloset() {
  // Strictly one C.L.O.S.E.T. on any active page: yield to any active tutorial guide or open modals.
  if (isGuiding() || S.modal) return '';
  const called = Boolean(S.closetCalled);
  return `<div class="wardrobe-closet-host wardrobe-idle-stage${called ? ' is-called' : ''}" data-action="closet-call" role="button" tabindex="${called ? '-1' : '0'}" aria-label="Call C.L.O.S.E.T." title="Call C.L.O.S.E.T."${called ? ' aria-hidden="true"' : ''}><closet-rack-idle called="${called ? '1' : '0'}" aria-hidden="true">${closet2dTag('idle', { play: true, who: '2d-wardrobe-idle' })}</closet-rack-idle></div>`;
}

function wardrobePage() {
  const wardrobe = S.store.wardrobe;
  const sort = SORTS[S.wardrobeSort] ? S.wardrobeSort : 'newest';
  const query = String(S.wardrobeQuery || '').trim().toLowerCase();
  const sorted = ORDER[sort] ? [...wardrobe].sort(ORDER[sort]) : wardrobe;
  const shown = (item) => matches(item, S.filter) && found(item, query);
  const count = wardrobe.filter(shown).length;
  const filled = count || S.saving?.length;
  const chips = FILTERS.map((name) => `<button class="${S.filter === name ? 'chosen' : ''}" data-filter="${e(name)}" aria-pressed="${S.filter === name}">${e(name)}</button>`).join('');
  const options = Object.entries(SORTS).map(([key, label]) => `<option value="${key}" ${sort === key ? 'selected' : ''}>${label}</option>`).join('');
  const searchOpen = Boolean(S.wardrobeSearchOpen || S.wardrobeQuery);
  const verifyBtn = enterOpen() ? `<button type="button" class="button verify-mode-btn" data-action="open-verify">${I('Check', 15)} Verify fit</button>` : '';
  return `<div class="page wardrobe-page"><header class="wardrobe-head"><div class="wardrobe-head-row"><button type="button" class="wardrobe-search-toggle" data-action="wardrobe-search-toggle" aria-expanded="${searchOpen}" aria-controls="wardrobe-search" aria-label="Search your wardrobe">${I('Search', 18)}</button><div class="room-board"><h1>My Wardrobe</h1></div>${coinPill({ variant: 'wardrobe' })}</div><label class="wardrobe-search${searchOpen ? ' is-open' : ''}">${I('Search', 17)}<span class="sr-only">Search your wardrobe</span><input id="wardrobe-search" type="search" placeholder="Search your wardrobe" value="${e(S.wardrobeQuery || '')}" autocomplete="off"><button type="button" class="wardrobe-search-close" data-action="wardrobe-search-close" aria-label="Close search">${I('Close', 15)}</button></label></header><section class="wall-case" aria-label="Your pieces"><div class="wardrobe-toolbar"><div class="filter-pills" role="group" aria-label="Filter by category">${chips}<span class="chip-ink" aria-hidden="true"></span></div><label class="wardrobe-sort"><span>Sort:</span><select id="wardrobe-sort">${options}</select></label><div class="page-actions">${verifyBtn}<button class="button primary" data-modal="add-item">${I('Plus', 16)} Add a piece</button></div></div><p class="sr-only" aria-live="polite">${plural(count, 'piece')}</p><div class="wardrobe-grid">${(S.saving || []).map(savingCard).join('')}${sorted.map((item, index) => wardrobeCard(item, index, shown(item))).join('')}${filled ? '' : emptyShelf(wardrobe, query)}</div></section></div>`;
}

export { wardrobePage };
