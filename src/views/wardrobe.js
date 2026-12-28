import { S, enterOpen } from '../state.js';
import { e, I } from '../lib/ui.js';
import { isWhole, fitStyle } from '../lib/fit.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';
import { getDemoWeather, matchWardrobeWeather, weatherIconInfo } from '../lib/wardrobeWeather.js';
import { t, tCategory, tCount, tDynamic, tText } from '../lib/i18n.js';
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
  const catLabel = tCategory(job.category[0]?.toUpperCase() + job.category.slice(1));
  const photo = job.preview ? `<img class="wardrobe-photo" src="${e(job.preview)}" alt="${e(job.name)}, ${e(catLabel)}">` : '';
  const curtain = failed ? '' : garmentCurtain(saving);
  const note = failed
    ? `<small class="saving-error">${e(t('wardrobe.notSaved', 'Not saved: {error}', { error: tDynamic(job.error) }))}</small>`
    : `<small>${e(job.status === 'done' ? t('wardrobe.saved', 'Saved') : t('wardrobe.uploading', 'Uploading…'))}</small>`;
  const actions = failed
    ? `<div class="saving-actions"><button class="button primary" data-action="retry-save" data-id="${e(job.key)}">${e(t('wardrobe.retry', 'Retry'))}</button><button class="button outline" data-action="dismiss-save" data-id="${e(job.key)}">${e(t('wardrobe.discard', 'Discard'))}</button></div>`
    : '';
  return `<article class="wardrobe-card is-saving ${failed ? 'is-failed' : ''}" id="${e(job.key)}" aria-busy="${saving}"><div class="wardrobe-visual">${photo}${curtain}<span class="category-chip">${e(catLabel)}</span></div><div class="wardrobe-card-info"><strong>${e(job.name)}</strong>${note}</div>${actions}</article>`;
}

const SORTS = { newest: 'Newest', name: 'Name', looks: 'Most looks' };
const sortLabel = (key) => ({
  newest: t('wardrobe.sortNewest', 'Newest'),
  name: t('wardrobe.sortName', 'Name'),
  looks: t('wardrobe.sortLooks', 'Most looks'),
}[key] || SORTS[key]);
const ORDER = { name: (a, b) => String(a.name).localeCompare(String(b.name)), looks: (a, b) => (b.count || 0) - (a.count || 0) };
export { FILTERS, matches };
export const found = (item, query) => !query || [item.name, item.color, item.category, tCategory(item.category)].join(' ').toLowerCase().includes(query);

// Every piece is always rendered; the filter and search only hide cards, so Flip can animate leavers out.
function wardrobeCard(item, index, shown) {
  const tilt = index % 2 ? 3 : -3;
  const critic = Boolean(S.criticMode);
  const picked = critic && (S.criticPick || []).includes(item.id);
  const generating = S.tidyingPieceId === item.id;
  const revealed = !generating && S.revealedPieceId === item.id;
  const curtain = generating || revealed ? garmentCurtain(generating) : '';
  const imgStyle = fitStyle(item);
  const catLabel = tCategory(item.category);
  const hitAction = critic ? `data-action="critic-pick" data-id="${e(item.id)}" aria-pressed="${picked}"` : `data-modal="piece" data-id="${e(item.id)}" data-cursor="VIEW"`;
  return `<article class="wardrobe-card deal-tilt${picked ? ' is-critic-picked' : ''}${generating ? ' is-generating' : ''}" id="piece-${e(item.id)}" style="--i:${Math.min(index, 12)};--r:${tilt}deg" data-tilt ${generating ? 'aria-busy="true"' : ''} ${shown ? '' : 'hidden'}><button class="card-hit" ${hitAction} aria-label="${e(critic ? t('wardrobe.selectForHarmony', 'Select {name} for harmony check', { name: item.name }) : t('wardrobe.viewPiece', 'View {name}', { name: item.name }))}"></button><div class="wardrobe-visual ${e(item.icon)}" data-grow>${item.image_url ? `<img class="wardrobe-photo ${isWhole(item) ? 'is-whole' : ''}"${imgStyle ? ` style="${imgStyle}"` : ''} src="${e(item.image_url)}" alt="${e(item.name)}, ${e(catLabel)}" loading="lazy" decoding="async">` : ''}${curtain}<span class="category-chip">${e(catLabel)}</span>${picked ? `<span class="critic-badge" aria-hidden="true">${I('Check', 13)}</span>` : ''}<button class="dots-button" data-action="remove-item" data-id="${e(item.id)}" aria-label="${e(t('wardrobe.removePiece', 'Remove {name}', { name: item.name }))}">${I('Close', 18)}</button></div><div class="wardrobe-card-info"><strong>${e(item.name)}</strong><div><small>${e(item.color || t('wardrobe.everydayFavorite', 'Everyday favorite'))}</small><span class="owned-count">${e(tCount(item.count || 0, 'look', 'look'))}</span></div></div></article>`;
}

const curious = () => closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' });

function emptyShelf(wardrobe, query) {
  const noun = EMPTY_NAMES[S.filter];
  const catZh = tCategory(S.filter);
  const mascot = isGuiding() ? '' : curious();
  if (wardrobe.length && query) return `<div class="empty-state" id="empty-search">${mascot}<strong>${e(t('wardrobe.noMatch', 'No match.'))}</strong></div>`;
  if (!noun || !wardrobe.length) return `<div class="empty-state">${mascot}<strong>${e(t('wardrobe.emptyStart', 'Your wardrobe starts here.'))}</strong><button class="button primary" data-modal="add-item">${e(t('wardrobe.addFirstPiece', 'Add your first piece'))} ${I('Arrow', 15)}</button></div>`;
  return `<div class="empty-state" id="empty-${noun}">${mascot}<strong>${e(t('wardrobe.emptyCategoryTitle', `No ${noun} yet.`, { cat: catZh }))}</strong><span>${e(t('wardrobe.emptyCategorySub', `Add ${noun} to style them into a look.`, { cat: catZh }))}</span><button class="button primary" data-modal="add-item" data-id="${e(S.filter.toLowerCase())}">${e(t('wardrobe.addCategory', `Add ${noun}`, { cat: catZh }))} ${I('Arrow', 15)}</button></div>`;
}

const SPEAKER_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3L12 5v14l-5-4.5H4z"/><path class="mute-waves" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/><path class="mute-cross" d="m16 9.5 5 5m0-5-5 5"/></svg>';
const PLAY_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>';
const PIN_ICON = '<svg class="weather-pin-icon" viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 17.5s5.2-4.6 5.2-9a5.2 5.2 0 1 0-10.4 0c0 4.4 5.2 9 5.2 9z"/><circle cx="10" cy="8.5" r="2"/></svg>';
const STAR_DIVIDER = '<svg class="weather-star-divider" viewBox="0 0 320 28" aria-hidden="true" fill="none"><path d="M16 7h116M188 7h116" stroke="#c3a476" stroke-width="1.2" stroke-linecap="round"/><path d="M114 7c7 0 10 9 18 9 5 0 8-3 8-6.5 0-2.5-2-4.5-4.5-4.5-2 0-3.5 1.5-3.5 3.3M206 7c-7 0-10 9-18 9-5 0-8-3-8-6.5 0-2.5 2-4.5 4.5-4.5 2 0 3.5 1.5 3.5 3.3" stroke="#b38c56" stroke-width="1.25" stroke-linecap="round"/><path d="M160 2l2.3 7.6 7.7-3.1-4.8 6.5 7.3 2.5-7.6 1.8 3.6 7.2-6.4-4.7L160 26l-2.1-6.2-6.4 4.7 3.6-7.2-7.6-1.8 7.3-2.5-4.8-6.5 7.7 3.1z" fill="#b38c56"/></svg>';

const CONDITION_KEYS = {
  Clear: 'weather.condClear',
  Storm: 'weather.condStorm',
  Snow: 'weather.condSnow',
  'Heavy rain': 'weather.condHeavyRain',
  'Light rain': 'weather.condLightRain',
  Foggy: 'weather.condFoggy',
  'Cloudy night': 'weather.condCloudyNight',
  'Clear night': 'weather.condClearNight',
  Windy: 'weather.condWindy',
  Cloudy: 'weather.condCloudy',
  'Partly cloudy': 'weather.condPartlyCloudy',
};

export function weatherStylistCard(wardrobe) {
  const w = S.wardrobeWeather || getDemoWeather();
  const header = `<header class="weather-board-head"><img class="weather-board-crest" src="/weather/crest.webp" alt="" aria-hidden="true" draggable="false" data-no-develop><h2 class="weather-board-title">${e(t('weather.title', 'Weather & Forecast'))}</h2>${STAR_DIVIDER}</header>`;
  if (!w || w.status === 'loading') {
    return `<section class="weather-stylist weather-board is-loading" aria-label="${e(t('weather.aria', 'C.L.O.S.E.T. Weather & Forecast'))}"><img class="weather-board-frame" src="/weather/frame.webp" alt="" aria-hidden="true" draggable="false" data-no-develop><div class="weather-board-inner">${header}<div class="weather-board-hero is-loading"><img class="weather-hero-icon" src="/weather/icons/sunny-wind.webp" alt="" aria-hidden="true" data-no-develop><div class="weather-hero-readout"><span class="weather-hero-temp">--°C</span><span class="weather-hero-loc">${PIN_ICON}<span>${e(t('weather.readingSky', 'Reading the sky…'))}</span></span></div></div><p class="weather-board-line">${e(t('weather.readingForecast', 'C.L.O.S.E.T. is reading the forecast…'))}</p></div></section>`;
  }
  const result = matchWardrobeWeather(wardrobe, w);
  const iconInfo = weatherIconInfo(w);
  const condLabel = CONDITION_KEYS[iconInfo.condition] ? t(CONDITION_KEYS[iconInfo.condition], iconInfo.condition) : iconInfo.condition;
  const locParts = [condLabel, w.place || ''].filter(Boolean);
  const subParts = [w.wind ? t('weather.windSpeed', '{wind} km/h wind', { wind: w.wind }) : '', w.precipitation > 0 ? `${w.precipitation} mm` : ''].filter(Boolean);
  const locLine = locParts.join(' · ') + (subParts.length ? ` · ${subParts.join(' · ')}` : '');
  const missingCat = result.missing[0] && ['outerwear', 'shoes', 'top', 'bottom', 'dress'].includes(result.missing[0]) ? result.missing[0] : '';
  const missingText = result.missing.map((m) => tCategory(m)).join(` ${t('weather.andJoin', '&')} `) || t('weather.wardrobePieces', 'wardrobe pieces');
  const piecesHtml = result.ok && result.pieces.length
    ? `<ul class="weather-board-picks" aria-label="${e(t('weather.recommendedAria', 'Recommended outfit'))}">${result.pieces.map((item) => `<li><button type="button" data-modal="piece" data-id="${e(item.id)}" aria-label="${e(item.name)}"><span class="weather-pick-thumb">${item.image_url ? `<img src="${e(item.image_url)}" alt="" loading="lazy" decoding="async">` : I('Wardrobe', 22)}</span><span class="weather-pick-name">${e(item.name)}</span></button></li>`).join('')}</ul>`
    : `<p class="weather-board-missing">${e(t('weather.missingForWeather', 'Missing {missing} for today’s weather.', { missing: missingText }))}</p>`;
  const ctaHtml = result.ok && result.pieces.length
    ? `<button type="button" class="weather-board-cta" data-action="weather-wear" data-ids="${e(result.pieces.map((item) => item.id).join(','))}">${e(t('weather.wearingThis', 'Wearing this'))} ${I('Arrow', 16)}</button>`
    : `<button type="button" class="weather-board-cta" data-modal="add-item" data-id="${e(missingCat)}">${e(t('weather.uploadMissing', 'Upload missing piece'))} ${I('Arrow', 16)}</button>`;
  const controls = `<div class="weather-stylist-audio"><button type="button" class="weather-icon-btn" data-action="weather-audio-play" data-audio="${e(result.audio)}" data-line="${e(result.line)}" aria-label="${e(t('weather.replayVoice', 'Replay C.L.O.S.E.T. forecast voice'))}" title="${e(t('weather.replayTitle', 'Replay voice'))}">${PLAY_ICON}</button><button type="button" class="weather-icon-btn weather-mute" data-action="weather-audio-mute" data-audio="${e(result.audio)}" aria-label="${e(w.muted ? t('weather.unmuteVoice', 'Unmute forecast voice') : t('weather.muteVoice', 'Mute forecast voice'))}" aria-pressed="${Boolean(w.muted)}" title="${e(w.muted ? t('weather.unmuteVoice', 'Unmute') : t('weather.muteVoice', 'Mute'))}">${SPEAKER_ICON}</button></div>`;
  const note = w.audioNote ? `<small class="weather-audio-note">${e(tDynamic(w.audioNote))}</small>` : '';
  return `<section class="weather-stylist weather-board is-${result.ok ? 'ok' : 'missing'}" data-weather-state="${e(result.state)}" data-weather-icon="${e(iconInfo.icon)}" aria-label="${e(t('weather.aria', 'C.L.O.S.E.T. Weather & Forecast'))}"><img class="weather-board-frame" src="/weather/frame.webp" alt="" aria-hidden="true" draggable="false" data-no-develop><div class="weather-board-inner">${controls}${header}<div class="weather-board-hero"><img class="weather-hero-icon" src="${e(iconInfo.src)}" alt="${e(condLabel)}" data-no-develop><div class="weather-hero-readout"><span class="weather-hero-temp">${e(w.temp)}°C</span><span class="weather-hero-loc">${PIN_ICON}<span>${e(locLine)}</span></span></div></div><p class="weather-board-line" data-voice-line="${e(result.line)}">${e(tText(result.line))}</p>${note}<div class="weather-board-box"><span class="weather-box-corners" aria-hidden="true"></span>${piecesHtml}${ctaHtml}</div></div></section>`;
}

export function wardrobeFloatingCloset() {
  // Strictly one C.L.O.S.E.T. on any active page: yield to any active tutorial guide or open modals.
  if (isGuiding() || S.modal) return '';
  const called = Boolean(S.closetCalled);
  const label = t('wardrobe.callCloset', 'Call C.L.O.S.E.T.');
  return `<div class="wardrobe-closet-host wardrobe-idle-stage${called ? ' is-called' : ''}" data-action="closet-call" role="button" tabindex="${called ? '-1' : '0'}" aria-label="${e(label)}" title="${e(label)}"${called ? ' aria-hidden="true"' : ''}><closet-rack-idle called="${called ? '1' : '0'}" aria-hidden="true">${closet2dTag('idle', { play: true, who: '2d-wardrobe-idle' })}</closet-rack-idle></div>`;
}

function wardrobePage() {
  const wardrobe = S.store.wardrobe;
  const sort = SORTS[S.wardrobeSort] ? S.wardrobeSort : 'newest';
  const query = String(S.wardrobeQuery || '').trim().toLowerCase();
  const sorted = ORDER[sort] ? [...wardrobe].sort(ORDER[sort]) : wardrobe;
  const shown = (item) => matches(item, S.filter) && found(item, query);
  const count = wardrobe.filter(shown).length;
  const filled = count || S.saving?.length;
  const chips = FILTERS.map((name) => `<button class="${S.filter === name ? 'chosen' : ''}" data-filter="${e(name)}" aria-pressed="${S.filter === name}">${e(tCategory(name))}</button>`).join('');
  const options = Object.keys(SORTS).map((key) => `<option value="${key}" ${sort === key ? 'selected' : ''}>${e(sortLabel(key))}</option>`).join('');
  const searchOpen = Boolean(S.wardrobeSearchOpen || S.wardrobeQuery);
  const verifyBtn = enterOpen() ? `<button type="button" class="button verify-mode-btn" data-action="open-verify">${I('Check', 15)} ${e(t('wardrobe.verifyFit', 'Verify fit'))}</button>` : '';
  return `<div class="page wardrobe-page"><header class="wardrobe-head"><div class="wardrobe-head-row"><button type="button" class="wardrobe-search-toggle" data-action="wardrobe-search-toggle" aria-expanded="${searchOpen}" aria-controls="wardrobe-search" aria-label="${e(t('wardrobe.searchAria', 'Search your wardrobe'))}">${I('Search', 18)}</button><div class="room-board"><h1>${e(t('wardrobe.title', 'My Wardrobe'))}</h1></div>${coinPill({ variant: 'wardrobe' })}</div><label class="wardrobe-search${searchOpen ? ' is-open' : ''}">${I('Search', 17)}<span class="sr-only">${e(t('wardrobe.searchAria', 'Search your wardrobe'))}</span><input id="wardrobe-search" type="search" placeholder="${e(t('wardrobe.searchPlaceholder', 'Search your wardrobe'))}" value="${e(S.wardrobeQuery || '')}" autocomplete="off"><button type="button" class="wardrobe-search-close" data-action="wardrobe-search-close" aria-label="${e(t('wardrobe.closeSearch', 'Close search'))}">${I('Close', 15)}</button></label></header><section class="wall-case" aria-label="${e(t('wardrobe.yourPiecesAria', 'Your pieces'))}"><div class="wardrobe-toolbar"><div class="filter-pills" role="group" aria-label="${e(t('wardrobe.filterAria', 'Filter by category'))}">${chips}<span class="chip-ink" aria-hidden="true"></span></div><label class="wardrobe-sort"><span>${e(t('wardrobe.sortLabel', 'Sort:'))}</span><select id="wardrobe-sort">${options}</select></label><div class="page-actions">${verifyBtn}<button class="button primary" data-modal="add-item">${I('Plus', 16)} ${e(t('wardrobe.addPiece', 'Add a piece'))}</button></div></div><p class="sr-only" aria-live="polite">${e(tCount(count, 'piece', 'piece'))}</p><div class="wardrobe-grid">${(S.saving || []).map(savingCard).join('')}${sorted.map((item, index) => wardrobeCard(item, index, shown(item))).join('')}${filled ? '' : emptyShelf(wardrobe, query)}</div></section></div>`;
}

export { wardrobePage };
