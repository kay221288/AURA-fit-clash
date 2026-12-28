// Outfit Verification full-room view (Desktop Ref 1 & Phone Ref 2).
// Preserves all existing rack, filter, selfie, and Gemini scan hooks ([data-closet], [data-closet-picker], [data-closet-form-slot]).
import { S, enterOpen } from '../state.js';
import { e, I } from '../lib/ui.js';
import { RACK_MAX, rackBlocked, rackPieces } from '../lib/closet.js';
import { isPhoneCamera } from '../lib/liveMirror.js';
import { isZh, t, tCategory, tDynamic } from '../lib/i18n.js';
import { FILTERS, found, matches } from './wardrobe.js';

const VERIFY_CAM_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H9l1.4-2h3.2L15 6h2.5A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.2"/></svg>';
const VERIFY_SAVE_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M4 19h16"/></svg>';

const CAMERA_HANGER_ICON = `<svg class="verify-mirror-icon" viewBox="0 0 48 36" width="44" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M27 8.5a3.2 3.2 0 1 1 5.4 2.3l-1.8 1.5 9.8 6.8a1.4 1.4 0 0 1-.8 2.5H27"/>
  <rect x="4" y="12" width="24" height="18" rx="3.2" fill="#efe6de"/>
  <path d="M10 12l2-3.5h8L22 12"/>
  <circle cx="16" cy="21" r="4.6"/>
</svg>`;

const EXPAND_ICON = `<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M11.5 2.5h4v4M15.5 2.5l-5 5M6.5 15.5h-4v-4M2.5 15.5l5-5"/>
</svg>`;

const SHRINK_ICON = `<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M10.5 7.5h4v-4M10.5 7.5l5-5M7.5 10.5h-4v4M7.5 10.5l-5 5"/>
</svg>`;

function openEnterableClashes() {
  return (S.store?.challenges || []).filter((row) => {
    const lobby = S.store?.lobby?.[row.id];
    return row.status !== 'settled' && Boolean(lobby?.canEnter) && !lobby.entered && !lobby.stalled;
  });
}

function themeLabel(challenge) {
  if (!challenge) return '';
  const raw = String(challenge.theme || challenge.title || '').trim();
  const capped = raw ? raw[0].toUpperCase() + raw.slice(1) : '';
  return tDynamic(capped);
}

export function verifyRack(scan = S.closetScan) {
  const pieces = rackPieces(S.rack, S.store.wardrobe || []);
  const verdict = scan?.verdict || 'idle';
  const locked = ['scanning', 'verified', 'entered', 'saving-diary'].includes(verdict);
  const bad = new Set(verdict === 'mismatch' ? scan.slots || [] : []);
  const totalSlots = Math.max(5, Math.min(RACK_MAX, pieces.length + 1));

  const slots = Array.from({ length: totalSlots }, (_, index) => {
    const piece = pieces[index];
    const isNextAdd = !piece && index === pieces.length;
    const state = piece
      ? (bad.has(index) ? 'is-mismatch' : verdict === 'verified' ? 'is-ok' : 'is-filled')
      : isNextAdd ? 'is-add' : 'is-empty';

    const card = piece
      ? `<button type="button" class="verify-card is-filled" data-action="rack-toggle" data-id="${e(piece.id)}" aria-label="${e(t('verify.removeFromRack', 'Remove {name} from rack', { name: piece.name }))}" ${locked ? 'disabled' : ''}>
          <span class="verify-card-img">${piece.image_url ? `<img src="${e(piece.image_url)}" alt="" loading="lazy" decoding="async">` : I('Wardrobe', 22)}</span>
        </button>`
      : isNextAdd
        ? `<button type="button" class="verify-card is-add" data-action="verify-focus-wardrobe" aria-label="${e(t('verify.pickFromWardrobe', 'Pick a piece from your wardrobe'))}" ${locked ? 'disabled' : ''}>
            <span class="verify-plus" aria-hidden="true">+</span>
            <span class="verify-add-label">${e(t('verify.pickPiece', 'Pick piece'))}</span>
          </button>`
        : `<button type="button" class="verify-card is-empty" data-action="verify-focus-wardrobe" aria-label="${e(t('verify.emptySlotAria', 'Empty hanger slot, pick from wardrobe'))}" ${locked ? 'disabled' : ''}>
            <span class="verify-plus" aria-hidden="true">+</span>
          </button>`;

    return `<li class="verify-slot ${state}">
      <img class="verify-hanger" src="/room/hanger.webp" alt="" aria-hidden="true" draggable="false" data-no-develop>
      ${card}
    </li>`;
  }).join('');

  return `<div class="verify-rack-wrap" data-closet data-scan="${e(verdict)}">
    <div class="verify-rail" aria-hidden="true"></div>
    <ol class="verify-slots" aria-label="${e(t('verify.rackAria', 'Outfit rack, {n} of {max} pieces', { n: pieces.length, max: RACK_MAX }))}">${slots}</ol>
  </div>`;
}

export function verifyPicker() {
  const wardrobe = S.store.wardrobe || [];
  const full = S.rack.length >= RACK_MAX;
  const query = S.rackQuery.trim().toLowerCase();
  const shown = (item) => matches(item, S.rackCat) && found(item, query);

  const cards = wardrobe.map((item) => {
    const on = S.rack.includes(item.id);
    const noPhoto = !item.image_url;
    return `<button type="button" class="verify-w-card ${on ? 'is-on' : ''}" id="rack-${e(item.id)}" data-action="rack-toggle" data-id="${e(item.id)}" aria-pressed="${on}" aria-label="${e(item.name)}" title="${e(item.name)}" ${noPhoto || (full && !on) ? 'disabled' : ''} ${shown(item) ? '' : 'hidden'}>
      ${on ? `<span class="verify-check" aria-hidden="true">${I('Check', 11)}</span>` : ''}
      <span class="verify-w-img">${item.image_url ? `<img src="${e(item.image_url)}" alt="" loading="lazy" decoding="async">` : I('Plus', 20)}</span>
      <span class="verify-w-cap" aria-hidden="true">${e(item.name)}</span>
    </button>`;
  }).join('');

  const empty = !wardrobe.length
    ? `<p class="verify-w-empty">${e(t('verify.emptyWardrobe', 'No pieces yet. Tap + Add a piece.'))}</p>`
    : !wardrobe.some(shown)
      ? `<p class="verify-w-empty" role="status">${e(t('verify.noMatchingPieces', 'No matching pieces.'))}</p>`
      : '';

  return `<div class="verify-w-grid" data-closet-picker>${cards}${empty}</div>`;
}

export function verifySubmitHtml(challengeId) {
  const pieces = rackPieces(S.rack, S.store.wardrobe || []);
  const ready = !rackBlocked(pieces.map((p) => p.category));
  const verdict = S.closetScan?.verdict;
  const diaryMode = Boolean(S.verifyDiary && !challengeId);
  const busy = verdict === 'scanning' || verdict === 'saving-diary';
  const hasPhoto = Boolean(S.mirrorShot || document.querySelector?.('#enter-challenge-form input[name="worn_photo"]')?.files?.length);

  if (diaryMode) {
    if (verdict === 'diary-saved') {
      const canClash = enterOpen() && openEnterableClashes().length > 0;
      const alt = canClash
        ? `<button type="button" class="verify-cta-alt" data-action="verify-pick-clash">${e(t('verify.orEnterClash', 'Or enter a Clash ▾'))}</button>`
        : '';
      const line = S.closetScan?.line ? `<p class="verify-status is-verified" role="status">${e(tDynamic(S.closetScan.line))}</p>` : '';
      return `<div class="verify-cta-row"><button class="verify-cta" type="button" data-action="verify-open-diary">${e(t('verify.openDiary', 'Open Style Diary'))} ${I('Arrow', 16)}</button>${alt}</div>${line}`;
    }
    const note = S.closetScan?.line && verdict !== 'saving-diary'
      ? `<p class="verify-status is-${e(verdict || 'note')}" role="status">${e(tDynamic(S.closetScan.line))}</p>`
      : '';
    const checklist = !busy && !note && !hasPhoto
      ? `<p class="verify-checklist" role="status">${e(t('verify.addMirrorPhoto', 'Add mirror photo'))}</p>`
      : '';
    return `<button class="verify-cta" type="submit" ${busy ? 'disabled' : ''}>${busy ? e(t('verify.saving', 'Saving…')) : `${e(t('verify.saveToDiary', 'Save to Diary'))} ${I('Arrow', 16)}`}</button>${note || checklist}`;
  }

  if (verdict === 'verified' || verdict === 'entered') {
    return `<button class="verify-cta" type="button" data-action="watch-challenge" data-id="${e(challengeId)}">${e(t('verify.goToBattle', 'Go to Battle'))} ${I('Arrow', 16)}</button>`;
  }
  const note = S.closetScan?.line && verdict !== 'scanning'
    ? `<p class="verify-status is-${e(verdict || 'note')}" role="status">${e(tDynamic(S.closetScan.line))}</p>`
    : '';
  const missing = [
    !challengeId ? t('verify.pickClashOrDiary', 'Pick a clash or diary') : '',
    !ready ? t('verify.addTwoPieces', 'Add 2+ pieces') : '',
    !hasPhoto ? t('verify.addMirrorPhoto', 'Add mirror photo') : '',
  ].filter(Boolean);
  const checklist = !busy && !note && missing.length
    ? `<p class="verify-checklist" role="status">${e(missing.join(' · '))}</p>`
    : '';

  return `<button class="verify-cta" type="submit" ${ready && !busy ? '' : 'disabled'}>${busy ? e(t('verify.scanning', 'Scanning…')) : `${e(t('verify.runFitCheck', 'Run Fit-Check'))} ${I('Arrow', 16)}`}</button>${note || checklist}`;
}

function verifyClashPickerModal() {
  if (!S.verifyPickOpen) return '';
  const diaryActive = Boolean(S.verifyDiary && !S.challengeId);
  const diaryRow = `<button type="button" class="verify-clash-opt is-diary ${diaryActive ? 'is-active' : ''}" data-action="verify-select-diary">
    <strong>${e(t('verify.diaryTitle', 'Style Diary'))}</strong>
    <small>${e(t('verify.diarySub', 'Save mirror selfie to today’s diary'))}</small>
  </button>`;
  const clashOpen = enterOpen();
  const clashes = clashOpen ? openEnterableClashes() : [];
  const rows = clashes.map((c) => {
    const active = c.id === S.challengeId;
    const scope = c.gender_scope === 'male'
      ? t('verify.scopeMale', 'Male')
      : c.gender_scope === 'female'
        ? t('verify.scopeFemale', 'Female')
        : t('verify.scopeAll', 'All genders');
    return `<button type="button" class="verify-clash-opt ${active ? 'is-active' : ''}" data-action="verify-select-clash" data-id="${e(c.id)}">
      <strong>${e(themeLabel(c))}</strong>
      <small>${e(scope)}${c.time ? ` · ${e(tDynamic(c.time))}` : ''}</small>
    </button>`;
  }).join('');
  const clashBody = !clashOpen
    ? `<p class="verify-picker-empty">${e(t('verify.clashesAfterCh1', 'Clashes open after Chapter I.'))}</p>`
    : rows || `<p class="verify-picker-empty">${e(t('verify.noOpenClashesNow', 'No open clashes available right now.'))}</p>`;
  return `<div class="verify-picker-backdrop">
    <div class="verify-picker-scrim" data-action="verify-picker-close" aria-hidden="true"></div>
    <div class="verify-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="verify-picker-h">
      <div class="verify-picker-head">
        <h2 id="verify-picker-h">${e(t('verify.pickerTitle', 'Diary or Clash'))}</h2>
        <button type="button" class="verify-picker-x" data-action="verify-picker-close" aria-label="${e(t('verify.closePicker', 'Close picker'))}">${I('Close', 18)}</button>
      </div>
      <div class="verify-picker-list">${diaryRow}<span class="verify-picker-label">${e(t('verify.orEnterClashLabel', 'Or enter a Clash'))}</span>${clashBody}</div>
    </div>
  </div>`;
}

export function verifyPage(challenge) {
  const theme = themeLabel(challenge);
  const diaryMode = Boolean(S.verifyDiary && !challenge);
  const plaqueText = theme || (diaryMode ? t('verify.plaqueDiary', 'Style Diary ▾') : t('verify.plaqueChoose', 'Choose a Clash ▾'));
  const plaqueAria = theme
    ? t('verify.plaqueAriaTheme', 'Theme: {theme}. Click to switch to Style Diary or another clash', { theme })
    : diaryMode
      ? t('verify.plaqueAriaDiary', 'Saving to Style Diary. Click to also choose a clash')
      : t('verify.plaqueAriaChoose', 'Choose Style Diary or a clash to enter');
  const heldShot = S.mirrorShot ? `<img src="${e(S.mirrorShotUrl)}" alt="" data-no-develop>` : '';
  const mirrorZhMask = isZh() && !S.mirrorShot
    ? `<span class="verify-mirror-zh-mask" aria-hidden="true">${CAMERA_HANGER_ICON}<strong>${e(t('verify.mirrorUploadTitle', '+ Upload Mirror Selfie'))}</strong><small>${e(t('verify.mirrorUploadSub', 'Head to toe'))}</small></span>`
    : '';
  const chips = FILTERS.map((name) => `<button type="button" class="verify-chip ${S.rackCat === name ? 'chosen' : ''}" data-action="rack-filter" data-id="${e(name)}" aria-pressed="${S.rackCat === name}">${e(tCategory(name))}</button>`).join('');
  const expanded = Boolean(S.verifyWardrobeOpen);
  const phone = isPhoneCamera();
  const saveBtn = S.mirrorShot
    ? `<button type="button" class="verify-cam-btn is-save" data-action="mirror-save" aria-label="${e(t('verify.saveMirrorAria', 'Save mirror photo'))}">${VERIFY_SAVE_ICON}<span>${e(t('verify.saveShort', 'Save'))}</span></button>`
    : '';
  const camTools = phone
    ? `<div class="verify-mirror-tools" role="group" aria-label="${e(t('verify.cameraOptsAria', 'Mirror camera options'))}">
        <label class="verify-cam-btn is-primary" aria-label="${e(t('verify.backCamAria', 'Take mirror photo with back camera'))}">${VERIFY_CAM_ICON}<span>${e(t('verify.backShort', 'Back'))}</span><input type="file" accept="image/*" capture="environment" data-mirror-input></label>
        <label class="verify-cam-btn" aria-label="${e(t('verify.frontCamAria', 'Take mirror photo with front camera'))}">${VERIFY_CAM_ICON}<span>${e(t('verify.frontShort', 'Front'))}</span><input type="file" accept="image/*" capture="user" data-mirror-input></label>
        ${saveBtn}
      </div>`
    : saveBtn
      ? `<div class="verify-mirror-tools">${saveBtn}</div>`
      : '';

  return `<section class="verify-room${expanded ? ' has-wardrobe-window' : ''}" aria-label="${e(t('verify.roomAria', 'Outfit Verification'))}">
    <header class="verify-header">
      <button type="button" class="verify-plaque ${theme || diaryMode ? '' : 'is-empty'}" data-action="verify-pick-clash" aria-label="${e(plaqueAria)}">
        <span class="verify-plaque-title" id="verify-theme-title">${e(plaqueText)}</span>
      </button>
      <button type="button" class="verify-close" data-action="verify-close" aria-label="${e(t('verify.closeVerifyAria', 'Close outfit verification'))}">${I('Close', 20)}</button>
    </header>

    <form class="verify-form" id="enter-challenge-form" data-closet-form novalidate>
      <div class="verify-layout">
        <div class="verify-rack-area">
          ${verifyRack()}
        </div>

        <div class="verify-mirror-area">
          <label class="verify-mirror closet-mirror" aria-label="${e(t('verify.chooseMirrorAria', 'Choose mirror selfie from photos'))}">
            <img class="verify-mirror-img" src="/room/verify-mirror.webp" alt="" aria-hidden="true" draggable="false" data-no-develop>
            ${mirrorZhMask}
            <span class="fit-shot" data-keep aria-hidden="true">${heldShot}</span>
            <input type="file" name="worn_photo" data-mirror-input ${S.mirrorShot ? '' : 'required'} accept="image/png,image/jpeg,image/webp">
          </label>
          ${camTools}
        </div>

        <div class="verify-wardrobe-area">
          ${expanded ? '<div class="verify-wardrobe-scrim" data-action="verify-wardrobe-expand" aria-hidden="true"></div>' : ''}
          <div class="verify-wardrobe${expanded ? ' is-window' : ''}" ${expanded ? `role="dialog" aria-modal="true" aria-label="${e(t('verify.myWardrobe', 'My Wardrobe'))}"` : ''}>
            <div class="verify-w-head">
              <div class="verify-w-title-wrap">
                <h2>${e(t('verify.myWardrobe', 'My Wardrobe'))}</h2>
                <span class="verify-rack-count" data-verify-rack-count>${e(t('verify.onRackCount', '{n}/{max} on rack', { n: S.rack.length, max: RACK_MAX }))}</span>
              </div>
              <div class="verify-head-tools">
                <label class="verify-search">
                  ${I('Search', 14)}
                  <span class="sr-only">${e(t('wardrobe.searchAria', 'Search your wardrobe'))}</span>
                  <input id="rack-search" type="search" placeholder="${e(t('verify.searchPlaceholder', 'Search your wardrobe...'))}" value="${e(S.rackQuery)}" autocomplete="off">
                </label>
                <button type="button" class="verify-search-toggle" data-action="verify-search-toggle" aria-label="${e(t('verify.searchWardrobeAria', 'Search wardrobe'))}">${I('Search', 15)}</button>
                <button type="button" class="verify-expand-toggle" data-action="verify-wardrobe-expand" aria-label="${e(expanded ? t('verify.shrinkWardrobe', 'Shrink wardrobe panel') : t('verify.enlargeWardrobe', 'Enlarge wardrobe into window'))}" title="${e(expanded ? t('verify.shrink', 'Shrink') : t('verify.enlarge', 'Enlarge'))}" aria-pressed="${expanded}">${expanded ? SHRINK_ICON : EXPAND_ICON}</button>
              </div>
            </div>
            <div class="verify-w-toolbar">
              <div class="verify-chips" role="group" aria-label="${e(t('wardrobe.filterAria', 'Filter by category'))}">${chips}</div>
              <div class="verify-w-actions">
                <button type="button" class="verify-back-wardrobe" data-action="verify-close" aria-label="${e(t('verify.backWardrobeAria', 'Back to Wardrobe'))}">${I('Wardrobe', 12)} ${e(t('verify.wardrobeShort', 'Wardrobe'))}</button>
                <button type="button" class="verify-add-piece" data-action="closet-add">${e(t('verify.addPieceShort', '+ Add a piece'))}</button>
              </div>
            </div>
            ${verifyPicker()}
          </div>

          <div class="verify-cta-slot" data-closet-form-slot>
            ${verifySubmitHtml(challenge?.id || S.challengeId)}
          </div>
        </div>
      </div>
    </form>
    ${verifyClashPickerModal()}
  </section>`;
}
