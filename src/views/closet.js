// The clash entry with C.L.O.S.E.T.: wardrobe → Inspection Rack → mirror selfie → laser scan.
// The rack lives in S.rack (piece ids) so a refresh repaint keeps it; app.js repaints only the
// stage and the picker on a tap, so the chosen selfie file survives.
import { S } from '../state.js';
import { e, I } from '../lib/ui.js';
import { MOOD_FACES, closet2dTag } from '../lib/closet2d.js';
import { RACK_MAX, callLine, hanger, rackBlocked, rackLine, rackPieces } from '../lib/closet.js';
import '../lib/closet3d.js';
import { dayPanel } from '../lib/closetDay.js';
import { muteButton } from '../lib/closetVoice.js';
import { voiceSupported } from '../lib/closetVoiceCmd.js';
import { FILTERS, found, matches } from './wardrobe.js';
import { currentStep, duelStep, duelTutorialOn, tutorialOn } from './tutorial.js';

const SLOTS = RACK_MAX;
// Rack tags must fit a phone-width slot at 11px.
const SHORT_TAG = { outerwear: 'outer', accessory: 'extra' };
// Which 3D face goes with each scan state; before a scan it depends on the rack being a whole outfit.
const FACE = { scanning: 'scanning', mismatch: 'mismatch', blocked: 'mismatch', verified: 'verified', entered: 'verified', photo: 'retake', busy: 'retake', error: 'retake' };
// The drawn one stays inside as the fallback where WebGL is off.
const bot = (mood, who) => `<closet-3d mood="${mood}" data-who="${who}" aria-hidden="true">${closet2dTag(MOOD_FACES[mood] || 'idle', { play: true, who: `2d-${who}` })}</closet-3d>`;

// scan: { verdict: 'scanning' | 'verified' | 'mismatch' | 'busy' | 'blocked' | 'photo' | 'error', line, slots, unlisted }
export function closetStage(scan = S.closetScan, full = !(S.store.wardrobe || []).length) {
  const pieces = rackPieces(S.rack, S.store.wardrobe || []);
  const said = scan?.line ? { line: scan.line } : rackLine(pieces);
  const verdict = scan?.verdict || 'idle';
  const bad = new Set(scan?.verdict === 'mismatch' ? scan.slots || [] : []);
  // He hovers over the last piece hung, or over the first hanger that failed the scan.
  const at = bad.size ? Math.min(...bad) : Math.min(Math.max(pieces.length - 1, 0), SLOTS - 1);
  const slot = (index) => {
    const piece = pieces[index];
    const state = piece ? (bad.has(index) ? 'is-mismatch' : verdict === 'verified' ? 'is-stamped' : 'is-filled') : 'is-empty';
    const garment = piece
      ? `<button type="button" class="closet-garment" data-action="rack-toggle" data-id="${e(piece.id)}" aria-label="Take ${e(piece.name)} off the rack" ${['scanning', 'verified', 'entered'].includes(verdict) ? 'disabled' : ''}>${piece.image_url ? `<img src="${e(piece.image_url)}" alt="" loading="lazy" decoding="async">` : I('Wardrobe', 22)}</button><span class="closet-tag">${e(SHORT_TAG[String(piece.category).toLowerCase()] || piece.category)}</span>`
      : '';
    const stamp = state === 'is-stamped' ? `<span class="closet-stamp is-ok" aria-hidden="true">${I('Check', 12)}</span>` : state === 'is-mismatch' ? `<span class="closet-stamp is-bad" aria-hidden="true">${I('Close', 12)}</span>` : '';
    return `<li class="closet-slot ${state}" style="--i:${index}">${hanger}${garment}${stamp}</li>`;
  };
  const unlisted = (scan?.unlisted || []).length ? `<span class="closet-unlisted">${scan.unlisted.map((item) => `<em>${I('Close', 11)} ${e(item)}</em>`).join('')}</span>` : '';
  const seal = verdict === 'verified' ? '<strong class="closet-seal is-ok">FIT-CHECK VERIFIED</strong>' : verdict === 'mismatch' ? '<strong class="closet-seal is-bad">ARCHIVE MISMATCH</strong>' : verdict === 'photo' ? '<strong class="closet-seal is-bad">RETAKE</strong>' : '';
  const ready = !rackBlocked(pieces.map((p) => p.category));
  const mood = FACE[verdict] || (ready ? 'ready' : 'idle');
  return `<div class="closet-stage" data-closet data-scan="${verdict}"${ready ? ' data-ready' : ''} style="--at:${at}; --slots:${SLOTS}">
  <div class="closet-bot ${full ? 'is-full' : ''}">${bot(mood, 'stage')}</div>
  <p class="closet-bubble" role="status" aria-live="polite"><span class="closet-name">C.L.O.S.E.T.</span>${seal}<span class="closet-line">${e(said.line)}</span>${unlisted}</p>
  <ol class="closet-rack" aria-label="Inspection rack, ${pieces.length} of ${SLOTS}"><span class="closet-rail" aria-hidden="true"></span>${Array.from({ length: SLOTS }, (_, index) => slot(index)).join('')}</ol>
  ${ready && verdict !== 'scanning' ? '<button type="button" class="button closet-wear" data-action="closet-wear-rack">Wearing this</button>' : ''}
  ${muteButton()}
  <span class="closet-laser" aria-hidden="true"></span>
</div>`;
}

const MENU_ICONS = {
  weather: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v2M5.6 5.6l1.4 1.4M3 12h2M17.5 19H7a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 10a3.5 3.5 0 0 1 .5 9z"/></svg>',
  dress: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7a2 2 0 1 0-2-2c0 1.5 2 2 2 3.5L3.5 16a1.5 1.5 0 0 0 1 2.5h15a1.5 1.5 0 0 0 1-2.5L12 8.5"/></svg>',
  audit: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/></svg>',
  critic: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" opacity=".25"/></svg>',
  diary: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  music: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  dark: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  verify: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 7v6c0 5 3.4 7.7 8 9 4.6-1.3 8-4 8-9V7l-8-4Z"/><path d="m9 12 2 2 4-4"/></svg>',
  voice: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5v4M8.5 21.5h7"/></svg>',
};

// A lesson or exam keeps its own top bar clear: he isn't offered while one is playing.
export const closetCallButton = ({ dock = 'floating' } = {}) => {
  if (S.view === 'Learn' && (S.lesson || S.exam)) return '';
  const open = Boolean(S.closetMenuOpen);
  const listening = Boolean(S.voiceListening);
  const awake = Boolean(S.voiceAwake);
  const playingMusic = S.musicTrack >= 0;
  const inner = dock === 'sidebar'
    ? '<img src="/room/robot-button.webp" alt="" width="28" height="28" draggable="false" data-no-develop><span class="closet-call-label">C.L.O.S.E.T.</span>'
    : dock === 'tabbar'
      ? '<span class="closet-tab-orb"><img src="/room/robot-button.webp" alt="" width="48" height="48" draggable="false" data-no-develop></span><span class="closet-call-caption">C.L.O.S.E.T.</span>'
      : '<img src="/room/robot-button.webp" alt="" width="52" height="53" draggable="false" data-no-develop>';
  return `<div class="closet-call-wrap is-dock-${e(dock)}${open ? ' is-open' : ''}${listening ? ' is-listening' : ''}${awake ? ' is-awake' : ''}${playingMusic ? ' is-playing-music' : ''}"><button type="button" class="closet-call" data-action="closet-call" aria-label="C.L.O.S.E.T. menu" title="C.L.O.S.E.T." aria-haspopup="menu" aria-expanded="${open}">${inner}</button></div>`;
};

// Rendered outside .sidebar / .mobile-tabbar so contain:layout + overflow:hidden can never clip it.
export const closetCallPopover = () => {
  if (S.view === 'Learn' && (S.lesson || S.exam)) return '';
  const open = Boolean(S.closetMenuOpen);
  const listening = Boolean(S.voiceListening);
  const awake = Boolean(S.voiceAwake);
  const playingMusic = S.musicTrack >= 0;
  const item = (key, label, pressed = null, i = 0) => `<button type="button" class="closet-menu-item${pressed ? ' is-on' : ''}" role="menuitem" style="--i:${i}" data-action="closet-menu-${key}"${pressed != null ? ` aria-pressed="${pressed}"` : ''}>${MENU_ICONS[key]}<span>${label}</span></button>`;
  const voiceItem = voiceSupported() ? item('voice', listening ? 'Voice: On' : 'Voice', listening, 6) : '';
  const pill = S.voiceHeard ? `<span class="closet-voice-pill" role="status">“${e(S.voiceHeard)}”</span>` : awake ? '<span class="closet-voice-pill is-awake" role="status">Listening…</span>' : '';
  return `<div class="closet-popover-host${open ? ' is-open' : ''}">${pill}<div class="closet-menu" role="menu" aria-label="C.L.O.S.E.T. controls"${open ? '' : ' hidden'}><div class="closet-menu-group"><span class="closet-menu-label">Stylist</span><div class="closet-menu-grid">${item('dress', 'Dress me', null, 0)}${item('weather', 'Weather', null, 1)}${item('audit', 'Audit closet', null, 2)}${item('critic', 'Color critic', Boolean(S.criticMode), 3)}${item('diary', 'Style diary', null, 4)}</div></div><div class="closet-menu-group"><span class="closet-menu-label">Atelier</span><div class="closet-menu-row">${item('music', 'Music', playingMusic, 5)}${voiceItem}</div></div></div></div>`;
};

// C.L.O.S.E.T. when called, outside the entry sheet. The live region stays in the page while he
// is away, so a screen reader hears the line when he arrives.
export function closetCalled() {
  // Never duplicate C.L.O.S.E.T. while a tutorial guide step or a modal sheet is on screen. A
  // tutorial saved as "on" with no step to show has no guide, so he must still come when called.
  const guiding = (tutorialOn() && currentStep()) || (duelTutorialOn() && duelStep());
  if (!S.closetCalled) { S.closetSaid = ''; S.closetHome = null; } else if (S.closetHome == null) S.closetHome = S.view === 'Wardrobe' ? ' is-on-wardrobe' : '';
  if (guiding || S.modal) {
    return '<div class="closet-summon"><span class="closet-said" role="status"></span></div>';
  }
  const line = S.closetCalled ? S.closetDay?.line || S.closetGreet?.line || (S.closetSaid ||= callLine(S.view, S.closetTurn)) : '';
  // He stays as he is across pages: no new line, no fresh entrance, no second copy of him
  const home = S.closetHome ?? '';
  const placed = S.closetPos ? ' is-placed' : '';
  const posStyle = S.closetPos ? ` style="left:${Math.round(S.closetPos.left)}px;top:${Math.round(S.closetPos.top)}px"` : '';
  const panel = line ? `<div class="closet-called${home}${placed}" data-turn="${S.closetTurn}"${posStyle}><span class="closet-swoop-rail" aria-hidden="true"></span><div class="closet-bot">${bot(S.closetGreet?.face || 'idle', 'called')}</div><p class="closet-bubble"><span class="closet-name">C.L.O.S.E.T.</span><span class="closet-line" aria-hidden="true">${e(line)}</span></p><button type="button" class="closet-dismiss" data-action="closet-dismiss" aria-label="Send C.L.O.S.E.T. away">${I('Close', 16)}</button>${muteButton()}${dayPanel()}</div>` : '';
  return `<div class="closet-summon"><span class="closet-said" role="status">${e(line)}</span>${panel}</div>`;
}

const addButton = (label = 'Add a piece') => `<button type="button" class="button outline closet-add" data-action="closet-add">${I('Plus', 16)} ${label}</button>`;

// Finding a piece without scrolling the lot: search, category chips, and a way to add a forgotten one.
// It sits outside the picker, so repainting the pieces never disturbs the box being typed in.
export function closetTools() {
  const chips = FILTERS.map((name) => `<button type="button" class="${S.rackCat === name ? 'chosen' : ''}" data-action="rack-filter" data-id="${e(name)}" aria-pressed="${S.rackCat === name}">${e(name === 'All pieces' ? 'All' : name)}</button>`).join('');
  return `<div class="closet-tools"><div class="closet-find"><label class="closet-search">${I('Search', 16)}<span class="sr-only">Search your wardrobe</span><input id="rack-search" type="search" placeholder="Search" value="${e(S.rackQuery)}" autocomplete="off"></label>${addButton()}</div><div class="closet-cats" role="group" aria-label="Filter by category">${chips}</div></div>`;
}

// The player's own archive. Pieces without a photo can't be scanned, so they can't be hung.
export function closetPicker() {
  const wardrobe = S.store.wardrobe || [];
  const full = S.rack.length >= SLOTS;
  const query = S.rackQuery.trim().toLowerCase();
  const shown = (item) => matches(item, S.rackCat) && found(item, query);
  const saving = (S.saving || []).filter((job) => job.status === 'saving').map((job) => `<span class="closet-piece is-saving">${I('Wardrobe', 20)}<small>Saving…</small></span>`).join('');
  const pieces = wardrobe.map((item) => {
    const on = S.rack.includes(item.id); const noPhoto = !item.image_url;
    return `<button type="button" class="closet-piece ${on ? 'is-on' : ''}" id="rack-${e(item.id)}" data-action="rack-toggle" data-id="${e(item.id)}" aria-pressed="${on}" ${noPhoto || (full && !on) ? 'disabled' : ''} ${shown(item) ? '' : 'hidden'} aria-label="${e(item.name)}, ${e(item.category)}${noPhoto ? ', no photo' : ''}">${item.image_url ? `<img src="${e(item.image_url)}" alt="" loading="lazy" decoding="async">` : I('Plus', 20)}<small>${e(item.name)}</small></button>`;
  }).join('');
  const none = wardrobe.length && !wardrobe.some(shown) ? '<p class="closet-none" role="status">No match.</p>' : '';
  return `<div class="closet-archive" data-closet-picker>${saving}${pieces}${none}</div>`;
}

export const rackReady = () => !rackBlocked(rackPieces(S.rack, S.store.wardrobe || []).map((p) => p.category));

// A snapshot from the Clash mirror stands in for a chosen file until the player picks another.
export const heldShot = () => (S.mirrorShot ? `<img src="${e(S.mirrorShotUrl)}" alt="">` : '');

// The mirror drop and the submit stay locked until the rack is a whole outfit.
export function closetForm(challengeId) {
  const ready = rackReady(); const verdict = S.closetScan?.verdict;
  if (verdict === 'verified' || verdict === 'entered') {
    return `<div class="closet-done"><button class="button primary" type="button" data-action="watch-challenge" data-id="${e(challengeId)}">Go to Battle ${I('Arrow', 16)}</button></div>`;
  }
  const busy = verdict === 'scanning';
  return `<form class="form-stack closet-form" id="enter-challenge-form" data-closet-form>
  <label class="fit-drop closet-mirror ${ready ? '' : 'is-locked'} ${verdict === 'photo' ? 'is-bad' : ''}"><span class="fit-shot" data-keep aria-hidden="true">${heldShot()}</span><span class="fit-drop-copy"><strong>${ready ? 'Mirror selfie' : `${I('Lock', 14)} Mirror selfie`}</strong><small>Head to toe</small></span><input type="file" name="worn_photo" ${S.mirrorShot ? '' : 'required'} accept="image/png,image/jpeg,image/webp" ${ready && !busy ? '' : 'disabled'}></label>
  <button class="button primary" type="submit" ${ready && !busy ? '' : 'disabled'}>${busy ? 'Scanning…' : `Scan ${I('Arrow', 16)}`}</button>
  <p class="tidy-note closet-ai">${I('Check', 14)}<span>Scan by Google Gemini.</span></p>
</form>`;
}

export function closetSheetBody(challenge) {
  const head = `<span class="fit-eyebrow">${e(challenge.theme || 'CLASH')}</span><h2 id="entry-title">${e(challenge.title)}</h2>`;
  if (!(S.store.wardrobe || []).length && !(S.saving || []).length) {
    return `${head}${closetStage()}<div class="closet-done">${addButton('Add your first piece')}</div>`;
  }
  return `${head}${closetStage()}${closetTools()}${closetPicker()}<div data-closet-form-slot>${closetForm(challenge.id)}</div>`;
}
