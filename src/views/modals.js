import { S, enterOpen } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';
import { t, tCategory, tCount, tDynamic, tText } from '../lib/i18n.js';
import { challengeSheetBody, ranksPanel } from './challenges.js';
import { CATEGORIES, MAX_PHOTOS } from '../lib/pieceQueue.js';
import { garmentCurtain, weatherStylistCard } from './wardrobe.js';
import { coinIcon, coinShopBody, coinState, coinStrip } from './coins.js';
import { confetti, howToBody } from './guide.js';
import { duelDoneBody, duelUnlockBody, tutorialDoneBody, tutorialPair } from './tutorial.js';
import { calibrationBody } from './calibration.js';
import { heldShot } from './closet.js';
import { earnAuraBody, styleDiary } from './profile.js';
import { dressMeBoard } from '../lib/closetDay.js';
import { keptToday } from '../lib/seal.js';
import { isPhoneCamera } from '../lib/liveMirror.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';

const MODAL_CAM_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H9l1.4-2h3.2L15 6h2.5A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.2"/></svg>';
const MODAL_SAVE_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M4 19h16"/></svg>';

function dailyFitBody() {
  const streak = S.store.streak || 0; const next = keptToday() ? streak : streak + 1;
  const reward = 5 * Math.min(Math.max(next, 1), 7);
  const gain = keptToday()
    ? `${I('Check', 16)} ${e(t('modals.dayKept', 'Day {n} kept', { n: streak }))}`
    : `${I('Flame', 16)} ${e(t('modals.dayReward', 'Day {n} · +{reward} AURA', { n: next, reward }))}`;
  const phone = isPhoneCamera();
  const camButtons = phone
    ? `<label class="button outline mirror-cap-btn">${MODAL_CAM_ICON}<span>${e(t('battle.backCamera', 'Back camera'))}</span><input type="file" accept="image/*" capture="environment" data-mirror-input></label><label class="button outline mirror-cap-btn">${MODAL_CAM_ICON}<span>${e(t('battle.frontCamera', 'Front camera'))}</span><input type="file" accept="image/*" capture="user" data-mirror-input></label>`
    : '';
  const saveBtn = S.mirrorShot
    ? `<button type="button" class="button outline mirror-save-btn" data-action="mirror-save">${MODAL_SAVE_ICON}<span>${e(t('modals.savePhoto', 'Save photo'))}</span></button>`
    : '';
  const row = camButtons || saveBtn ? `<div class="mirror-cam-row">${camButtons}${saveBtn}</div>` : '';
  return `<h2 id="daily-fit-title">${e(t('modals.dailyFitTitle', 'Today’s fit'))}</h2><form class="form-stack" id="daily-fit-form"><label class="fit-drop mirror-drop"><span class="fit-shot" data-keep aria-hidden="true">${heldShot()}</span><span class="fit-drop-copy"><strong>${e(t('modals.mirrorPhoto', 'Mirror photo'))}</strong><small>${e(t('modals.mirrorPhotoHint', 'Head to toe · tap for library'))}</small></span><input type="file" name="worn_photo" data-mirror-input ${S.mirrorShot ? '' : 'required'} accept="image/png,image/jpeg,image/webp"></label>${row}<p class="reward-gain daily-gain">${gain}</p><button class="button primary" type="submit">${e(t('modals.post', 'Post'))} ${I('Arrow', 16)}</button></form>`;
}

export const duelLocked = () => !S.store.canCreate;

const sheet = (kind, labelId, body, behind = '') => `<div class="modal-backdrop" data-action="close-modal">${behind}<section class="${kind}" data-stop role="dialog" aria-modal="true" aria-labelledby="${labelId}"><button class="modal-close" data-action="close-modal" aria-label="${e(t('shell.close', 'Close'))}">${I('Close')}</button>${body}</section></div>`;

const ring = (from, to, label, suffix = '', shown = to, shownFrom = from) => `<div class="reward-ring" style="--from:${from};--to:${to}" role="img" aria-label="${e(label)}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"/><circle class="ring-fill" cx="60" cy="60" r="52" pathLength="100"/></svg><strong data-tween="${shown}" data-from="${shownFrom}">${shown}</strong><small>${e(suffix)}</small></div>`;

const lockedMirror = '<div class="locked-mirror" aria-hidden="true"><span class="mirror-art"></span><span class="mirror-knobs"></span></div>';
const lockedEntryBody = () => `<div class="locked-wall">${lockedMirror}${lockedMirror}<img class="locked-lock" src="/room/padlock.webp" alt="" width="220" height="329">
  <section class="locked-card"><h2 id="locked-title">${e(t('modals.locked', 'Locked'))}</h2><p>${e(t('calibration.entryLock', 'Finish Chapter I to enter clashes'))}</p><button class="button vote-art" data-view="Learn">${e(t('modals.goToLearn', 'Go to Learn'))}</button></section></div>`;

function renderModal() {
  if (S.modal === 'locked-entry' || (S.modal === 'enter-challenge' && !enterOpen())) return sheet('summary-modal locked-sheet', 'locked-title', lockedEntryBody());
  if (S.modal === 'reward' && S.reward) {
    const { from, to, gain, won, levelUp, level, sources = [], unlocked } = S.reward;
    const rankName = tText(level.rank);
    const title = won
      ? t('modals.challengeWon', 'Challenge won.')
      : levelUp || !unlocked
        ? t('modals.levelDot', 'Level {level}.', { level: level.level })
        : `${tDynamic(unlocked.note)}.`;
    const line = won
      ? `${t('modals.wonLine', 'The community crowned your look.')}${levelUp ? ` ${t('modals.wonLevelUp', 'You reached level {level}: {rank}.', { level: level.level, rank: rankName })}` : ''}`
      : `${t('modals.nowRank', 'You’re a {rank} now.', { rank: rankName })}${level.cost == null ? '' : ` ${t('modals.auraToNext', '{left} AURA to level {next}.', { left: level.cost - level.into, next: level.level + 1 })}`}`;
    const ribbon = won ? t('modals.challengeWonRibbon', 'Challenge won') : rankName;
    const milestone = levelUp ? ({
      1: t('modals.milestoneWardrobe', 'Wardrobe unlocked'),
      2: t('modals.milestoneDuel', 'Create a Clash unlocked'),
      3: t('modals.milestoneLayered', 'Layered looks unlocked'),
    }[level.level] || '') : '';
    const unlockBadge = unlocked
      ? `<p class="reward-unlock-badge">${I('Battle', 15)}<span>${e(t('calibration.allOpen', 'All features unlocked'))}</span></p>`
      : milestone
        ? `<p class="reward-unlock-badge">${sparkle()}<span>${e(milestone)}</span></p>`
        : '';
    const aside = `${unlockBadge}${unlocked ? '' : `<p class="moment-line">${e(line)}</p>`}`;
    const buttons = unlocked
      ? `<div class="moment-buttons"><button class="button primary" data-view="Battle">${e(t('modals.openClash', 'Open Clash'))} ${I('Arrow', 16)}</button><button class="link-button sheet-aside" data-action="close-modal">${e(t('battle.later', 'Later'))}</button></div>`
      : `<div class="moment-buttons"><button class="button primary" data-action="close-modal">${e(t('modals.keepPlaying', 'Keep playing'))} ${I('Arrow', 16)}</button></div>`;
    const motes = '<span class="moment-motes" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>';
    const halo = levelUp ? '<span class="ring-halo" aria-hidden="true"></span>' : '';
    const ringAria = level.cost == null
      ? t('shell.levelTopAria', 'Level {level}, top level', { level: level.level })
      : t('shell.levelProgressAria', 'Level {level}, {into} of {cost} AURA', { level: level.level, into: level.into, cost: level.cost });
    const ringHtml = ring(from, to, ringAria, t('shell.level', 'Level'), level.level, levelUp ? level.level - 1 : level.level).replace('<svg', `${halo}<svg`);
    return sheet(`summary-modal reward-modal is-moment${levelUp ? ' is-levelup' : ''}`, 'reward-title', `<div class="moment-stage">${motes}${closet2dTag(EXPRESSIONS.perfect, { kind: 'c2-spot' })}${won ? '<i class="moment-trophy" aria-hidden="true"></i>' : ''}</div><div class="moment-body">${ringHtml}<h2 id="reward-title" class="sr-only">${e(title)}</h2><div class="moment-ribbon" aria-hidden="true"><span>${e(ribbon)}</span></div><p class="reward-gain">${sparkle()} +${e(gain)} AURA</p>${sources.length ? `<p class="reward-sources">${sources.map((source) => e(tDynamic(source))).join(' · ')}</p>` : ''}${aside}${buttons}</div>`, confetti());
  }
  if (S.modal === 'zoom-win') {
    const row = (S.store.settledResults || []).find((item) => item.id === S.sheetId);
    const ch = row ? tDynamic(row.challenge) : '';
    return sheet('zoom-sheet', 'zoom-title', row?.winnerImage ? `<h2 id="zoom-title" class="sr-only">${e(t('modals.zoomWinAlt', '{challenge}: your winning look', { challenge: ch }))}</h2><img src="${e(row.winnerImage)}" alt="${e(t('modals.zoomWinFullAlt', '{challenge}: your winning look, full size', { challenge: ch }))}" data-no-develop>` : `<h2 id="zoom-title">${e(t('modals.lookGone', 'That look is no longer on the runway.'))}</h2>`);
  }
  if (S.modal === 'zoom') {
    const entry = (S.store.entries || []).find((row) => row.id === S.sheetId);
    const practice = (S.store.practiceLooks || {})[S.sheetId];
    const tut = tutorialPair();
    const tutLook = tut && (tut.left?.id === S.sheetId ? tut.left : tut.right?.id === S.sheetId ? tut.right : null);
    const image = entry?.image || practice?.image || tutLook?.image || '';
    const who = entry?.name || (practice?.title ? tDynamic(practice.title) : '') || tutLook?.name || t('modals.lookFallback', 'Look');
    return sheet('zoom-sheet', 'zoom-title', image ? `<h2 id="zoom-title" class="sr-only">${e(t('modals.whoLook', '{who}’s look', { who }))}</h2><img src="${e(image)}" alt="${e(t('modals.whoLookFull', '{who}’s look, full size', { who }))}" data-no-develop>` : `<h2 id="zoom-title">${e(t('modals.lookGone', 'That look is no longer on the runway.'))}</h2>`);
  }
  if (S.modal === 'style-diary') return sheet('diary-modal', 'mirror-title', styleDiary());
  if (S.modal === 'weather-stylist') return sheet('weather-modal', 'weather-modal-title', `<h2 id="weather-modal-title" class="sr-only">${e(t('weather.aria', 'C.L.O.S.E.T. Weather Stylist'))}</h2>${weatherStylistCard(S.store.wardrobe || [])}`);
  if (S.modal === 'dress-me') return sheet('dress-modal', 'dress-modal-title', `<h2 id="dress-modal-title" class="sr-only">${e(t('closet.dressTitle', 'Dress Me'))}</h2>${dressMeBoard()}`);
  if (S.modal === 'new-password') return sheet('form-modal', 'new-password-title', `<h2 id="new-password-title">${e(t('modals.newPasswordTitle', 'Set a new password'))}</h2><form class="form-stack" id="new-password-form"><label>${e(t('modals.newPasswordLabel', 'New password'))}<input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="${e(t('modals.newPasswordPlaceholder', 'At least 8 characters'))}" autofocus></label><button class="button primary" type="submit">${e(t('modals.savePassword', 'Save password'))} ${I('Arrow', 16)}</button></form>`);
  if (S.modal === 'daily-fit') return sheet('form-modal daily-fit-modal', 'daily-fit-title', dailyFitBody());
  if (S.modal === 'how-to') return sheet('form-modal howto-modal', 'howto-title', howToBody());
  if (S.modal === 'earn-aura') return sheet('form-modal earn-modal', 'earn-aura-title', earnAuraBody());
  if (S.modal === 'ranks') return sheet('ranks-modal', 'tier-title', ranksPanel());
  if (S.modal === 'win' && S.win) {
    const win = S.win;
    const photo = win.winnerImage ? `<figure class="moment-photo"><img src="${e(win.winnerImage)}" alt="" data-no-develop><i class="win-gilt" aria-hidden="true"></i><button type="button" class="win-hit" data-modal="zoom-win" data-id="${e(win.id)}" aria-label="${e(t('modals.enlargeYourWin', 'Enlarge your winning look'))}"></button></figure>` : '<i class="moment-cup" aria-hidden="true"></i>';
    return sheet('summary-modal reward-modal is-moment is-win', 'win-title', `<div class="moment-stage"><h2 id="win-title" class="moment-ribbon"><span>${e(t('modals.youWon', 'You won.'))}</span></h2>${closet2dTag(EXPRESSIONS.perfect, { kind: 'c2-spot' })}<i class="moment-trophy" aria-hidden="true"></i></div><div class="moment-body">${photo}<p class="win-kicker">${e(tDynamic(win.challenge))}</p><div class="moment-buttons"><button class="button primary win-collect" data-action="close-modal" autofocus>${e(t('modals.collect', 'Collect'))} <b>+${Number(win.reward) || 0} AURA</b> ${I('Arrow', 16)}</button></div></div>`, confetti());
  }
  if (S.modal === 'calibrate') return calibrationBody();
  if (S.modal === 'tutorial-done') return sheet('summary-modal reward-modal', 'tutorial-done-title', tutorialDoneBody(), confetti());
  if (S.modal === 'duel-unlock') return sheet('summary-modal reward-modal', 'duel-unlock-title', duelUnlockBody(), confetti());
  if (S.modal === 'duel-done') return sheet('summary-modal reward-modal', 'duel-done-title', duelDoneBody(), confetti());
  if (S.modal === 'mic-prompt') {
    return sheet('summary-modal reward-modal mic-prompt-modal', 'mic-prompt-title', `<div class="moment-stage">${closet2dTag(EXPRESSIONS.firstVisit, { kind: 'c2-spot' })}</div><div class="moment-body"><h2 id="mic-prompt-title">${e(t('modals.micTitle', 'Call C.L.O.S.E.T. by voice?'))}</h2><p>${e(t('modals.micBody', 'Open your microphone so you can say “Hey CLOSET” anytime.'))}</p><div class="moment-buttons"><button class="button primary" type="button" data-action="mic-prompt-allow" autofocus>${e(t('modals.openMic', 'Open microphone'))} ${I('Arrow', 16)}</button><button class="link-button sheet-aside" type="button" data-action="close-modal">${e(t('modals.notNow', 'Not now'))}</button></div></div>`);
  }
  if (S.modal === 'erase-account') return sheet('form-modal confirm-modal erase-modal', 'erase-title', `<h2 id="erase-title">${e(t('modals.eraseTitle', 'Erase your account?'))}</h2><p class="modal-intro">${e(t('modals.eraseIntro', 'Your wardrobe, looks, photos, votes and AURA are deleted for good.'))}</p><form class="form-stack" id="erase-form"><label>${e(t('modals.erasePrompt', 'Type ERASE to confirm'))}<input name="confirm" required autocomplete="off" autocapitalize="characters" spellcheck="false" pattern="\\s*[Ee][Rr][Aa][Ss][Ee]\\s*" placeholder="ERASE"></label><div class="confirm-actions"><button class="button outline" type="button" data-action="close-modal" autofocus>${e(t('modals.keepAccount', 'Keep my account'))}</button><button class="button danger" type="submit">${e(t('profile.eraseAccount', 'Erase account'))}</button></div></form>`);
  if (S.modal === 'sign-out') return sheet('form-modal confirm-modal', 'signout-title', `<h2 id="signout-title">${e(t('modals.signOutTitle', 'Sign out of AURA?'))}</h2><p class="modal-intro">${e(t('modals.signOutIntro', 'Your wardrobe, looks and AURA stay saved to your account.'))}</p><div class="confirm-actions"><button class="button outline" data-action="close-modal" autofocus>${e(t('modals.staySignedIn', 'Stay signed in'))}</button><button class="button primary" data-action="sign-out">${e(t('profile.signOut', 'Sign out'))}</button></div>`);
  if (S.modal === 'challenge') {
    const challenge = (S.store.challenges || []).find((row) => row.id === S.sheetId);
    return sheet('detail-sheet', 'challenge-title', challenge ? challengeSheetBody(challenge) : `<div class="detail-body"><h2 id="challenge-title">${e(t('modals.challengeClosed', 'That challenge has closed.'))}</h2></div>`);
  }
  if (S.modal === 'look') {
    const look = (S.store.entries || []).find((entry) => entry.id === S.sheetId);
    if (!look) return sheet('detail-sheet', 'look-title', `<div class="detail-body"><h2 id="look-title">${e(t('modals.lookGone', 'That look is no longer on the runway.'))}</h2></div>`);
    const pieces = (look.pieces || []).slice(0, 4);
    const photo = look.image
      ? `<img src="${e(look.image)}" alt="${e(look.outfit)}" loading="lazy" decoding="async">`
      : `<div class="cover cover-collage collage-${Math.max(1, pieces.filter((piece) => piece.image_url).length)} cover-sheet">${pieces.filter((piece) => piece.image_url).map((piece) => `<img src="${e(piece.image_url)}" alt="${e(piece.name)}, ${e(tCategory(piece.category || 'piece'))}" loading="lazy" decoding="async">`).join('') || `<span class="cover-poster"><strong>${e(look.outfit)}</strong></span>`}</div>`;
    const ratingVal = look.matches >= S.store.rankedMatches
      ? t('modals.points', '{elo} points', { elo: look.elo })
      : tCount(S.store.rankedMatches - look.matches, 'toRank', 'match to rank', 'matches to rank');
    return sheet('detail-sheet', 'look-title', `<div class="detail-photo grow-target">${photo}</div><div class="detail-body"><span class="detail-eyebrow">${e(tDynamic(look.theme))}</span><h2 id="look-title">${e(look.outfit)}</h2><dl class="detail-facts"><div><dt>${e(t('modals.styledBy', 'Styled by'))}</dt><dd>${e(look.name)}</dd></div><div><dt>${e(t('ranked.rating', 'Rating'))}</dt><dd>${e(ratingVal)}</dd></div><div><dt>${e(t('modals.pieces', 'Pieces'))}</dt><dd>${pieces.map((piece) => e(piece.name)).join(', ') || '—'}</dd></div></dl></div>`);
  }
  if (S.modal === 'piece') {
    const item = S.store.wardrobe.find((piece) => piece.id === S.sheetId);
    if (!item) return sheet('detail-sheet', 'piece-title', `<div class="detail-body"><h2 id="piece-title">${e(t('modals.pieceGone', 'That piece is no longer in your wardrobe.'))}</h2></div>`);
    const coins = coinState();
    const busy = S.tidyingPieceId === item.id;
    const revealed = !busy && S.revealedPieceId === item.id;
    const curtain = busy || revealed ? garmentCurtain(busy) : '';
    const catLabel = tCategory(item.category);
    const tidyBar = item.image_url
      ? `<div class="piece-tidy-bar">
          <button type="button" class="button ${item.ai_tidy ? 'outline' : 'primary'} piece-tidy-btn" data-action="tidy-piece" data-id="${e(item.id)}" ${busy ? 'disabled' : ''}>
            <span>${e(busy ? t('modals.tidyingPhoto', 'Tidying photo…') : item.ai_tidy ? t('modals.regenTidyPhoto', 'Regenerate tidy photo') : t('modals.tidyPhoto', 'Tidy photo'))}</span>
            <span class="coin-cost-chip">${coinIcon(16)}1</span>
          </button>
          <div class="piece-tidy-hint">
            <span>${e(t('modals.coinsAvailable', `${coins.total} Clean Fit ${coins.total === 1 ? 'coin' : 'coins'} available`, { n: coins.total }))}</span>
            <button type="button" class="link-button" data-modal="coin-shop">${e(t('coins.getCoins', 'Get coins'))}</button>
          </div>
        </div>`
      : '';
    return sheet('detail-sheet', 'piece-title', `<div class="detail-photo grow-target ${e(item.icon)}">${item.image_url ? `<img src="${e(item.image_url)}" alt="${e(item.name)}, ${e(catLabel)}" loading="lazy" decoding="async">` : ''}${curtain}</div><div class="detail-body"><span class="detail-eyebrow">${e(catLabel)}</span><h2 id="piece-title">${e(item.name)}</h2><dl class="detail-facts"><div><dt>${e(t('modals.color', 'Color'))}</dt><dd>${e(item.color || t('modals.notSet', 'Not set'))}</dd></div><div><dt>${e(t('modals.wornIn', 'Worn in'))}</dt><dd>${e(tCount(item.count || 0, 'look', 'look'))}</dd></div></dl>${tidyBar}</div>`);
  }
  if (S.modal === 'add-item') return sheet('form-modal', 'add-item-title', `<h2 id="add-item-title">${e(t('modals.addItemTitle', 'Add to your wardrobe'))}</h2><form class="form-stack ${S.addQueue ? 'has-queue' : ''}" id="add-item-form" ><label class="file-field">${e(t('modals.photosLabel', 'Photos'))}<small>${e(t('modals.photosHint', 'One piece per photo, or an outfit selfie: AURA finds each piece. Up to {max} at a time.', { max: MAX_PHOTOS }))}</small><input type="file" name="image" multiple accept="image/png,image/jpeg,image/webp"></label><ul class="piece-queue" data-keep aria-label="${e(t('modals.piecesToAddAria', 'Pieces to add'))}"></ul><div class="manual-fields"><label>${e(t('modals.pieceName', 'Piece name'))}<input name="name" required maxlength="80" placeholder="${e(t('modals.pieceNamePlaceholder', 'e.g. Vintage leather jacket'))}" ${S.addQueue ? 'disabled' : ''}></label><div class="form-row"><label>${e(t('modals.category', 'Category'))}<select name="category" required ${S.addQueue ? 'disabled' : ''}>${CATEGORIES.map((x) => `<option value="${x}" ${S.sheetId === x ? 'selected' : ''}>${e(tCategory(x[0].toUpperCase() + x.slice(1)))}</option>`).join('')}</select></label><label>${e(t('modals.color', 'Color'))}<input name="color" maxlength="50" placeholder="${e(t('modals.colorPlaceholder', 'e.g. Burgundy'))}" ${S.addQueue ? 'disabled' : ''}></label></div></div><div class="tidy-note">${sparkle()}<span>${e(t('modals.tidyNote', 'Background cut by remove.bg, names by Google Gemini. Nothing saves until you tap Save.'))}</span></div>${coinStrip()}<button class="button primary" type="submit">${e(t('battle.save', 'Save'))} ${I('Arrow', 16)}</button></form>`);
  if (S.modal === 'new-challenge') {
    const mine = S.store.gender === 'male' || S.store.gender === 'female' ? S.store.gender : '';
    const mineLabel = mine === 'male' ? t('auth.genderMale', 'Male') : t('auth.genderFemale', 'Female');
    const divisions = mine
      ? [[mine, t('modals.onlySuffix', `${mine[0].toUpperCase()}${mine.slice(1)} only`, { gender: mineLabel })], ['all', t('modals.allGenders', 'All genders')]]
      : [['all', t('modals.allGenders', 'All genders')]];
    const lockMsg = enterOpen()
      ? t('calibration.duelLock', 'Reach level 2 to create clashes.')
      : t('calibration.entryLock', 'Finish Chapter I to enter clashes');
    const lengths = [
      [1, t('modals.len1h', '1h')],
      [6, t('modals.len6h', '6h')],
      [24, t('modals.len24h', '24h')],
      [72, t('modals.len3d', '3 days')],
      [168, t('modals.len7d', '7 days')],
    ];
    return sheet('form-modal', 'new-challenge-title', `<h2 id="new-challenge-title">${e(t('modals.createClashTitle', 'Create a clash'))}</h2><form class="form-stack" id="new-challenge-form">${duelLocked() ? `<div class="tidy-note">${I('Trophy', 16)}<span><strong>${e(lockMsg)}</strong> ${e(t('modals.stillJudge', 'You can still judge.'))}</span></div>` : ''}<div class="form-row"><label>${e(t('modals.theme', 'Theme'))}<input name="theme" type="text" required maxlength="40" placeholder="${e(t('modals.themePlaceholder', 'e.g. Night out, Denim'))}" list="clash-theme-ideas" autocomplete="off"><datalist id="clash-theme-ideas"><option value="${e(t('modals.themeIdea1', 'Night out'))}"></option><option value="${e(t('modals.themeIdea2', 'Street style'))}"></option><option value="${e(t('modals.themeIdea3', 'Everyday'))}"></option><option value="${e(t('modals.themeIdea4', 'Color story'))}"></option></datalist></label><label>${e(t('modals.players', 'Players'))}<select name="max_players">${Array.from({ length: 9 }, (_, index) => `<option value="${index + 2}">${index + 2}${index ? '' : ' (1v1)'}</option>`).join('')}</select></label></div><fieldset class="length-chips"><legend>${e(t('modals.division', 'Division'))}</legend>${divisions.map(([val, label], index) => `<label><input type="radio" name="gender_scope" value="${val}" ${index === 0 ? 'checked' : ''}><span>${e(label)}</span></label>`).join('')}</fieldset><fieldset class="length-chips"><legend>${e(t('modals.clashLength', 'Clash length'))}</legend>${lengths.map(([hours, label]) => `<label><input type="radio" name="hours" value="${hours}" ${hours === 24 ? 'checked' : ''}><span>${e(label)}</span></label>`).join('')}</fieldset><div class="tidy-note">${I('Trophy', 16)}<span>${e(t('modals.clockStarts', 'The clock starts when the duel fills.'))}</span></div><button class="button primary" type="submit" ${duelLocked() ? 'disabled' : ''}>${e(t('battle.createDuel', 'Create duel'))} ${I('Arrow', 16)}</button></form>`);
  }
  if (S.modal === 'fit-result') {
    const job = (S.fitJobs || []).find((row) => row.key === S.sheetId);
    if (!job || job.status === 'checking') return sheet('form-modal entry-modal', 'fit-result-title', `<span class="fit-eyebrow">${e(t('modals.aiVerifEyebrow', 'AI VERIFICATION'))}</span><h2 id="fit-result-title">${e(job ? t('modals.stillChecking', 'Still checking your fit…') : t('modals.checkCleared', 'That check has been cleared.'))}</h2>`);
    return sheet('form-modal entry-modal', 'fit-result-title', `<span class="fit-eyebrow">${e(t('modals.aiVerifEyebrow', 'AI VERIFICATION'))}</span><h2 id="fit-result-title">${e(t('modals.fitAuthTitle', 'Fit Authenticator'))}</h2><p class="modal-intro">${t('modals.fitFor', 'For <strong>{title}</strong>.', { title: e(tDynamic(job.title)) })}</p><div class="fit-report" data-stage="${e(job.status)}">${fitReport(job.status, job)}</div>`);
  }
  if (S.modal === 'coin-shop') {
    return sheet('form-modal coin-shop-modal', 'coin-shop-title', coinShopBody());
  }
  if (S.modal === 'edit-profile') {
    const g = S.store.gender || 'unspecified';
    return sheet('form-modal', 'profile-title', `<h2 id="profile-title">${e(t('profile.editProfile', 'Edit profile'))}</h2><form class="form-stack" id="profile-form"><label>${e(t('modals.displayName', 'Display name'))}<input name="username" required maxlength="40" value="${e(S.store.name)}"></label><label>${e(t('modals.gender', 'Gender'))}<select name="gender"><option value="female" ${g === 'female' ? 'selected' : ''}>${e(t('auth.genderFemale', 'Female'))}</option><option value="male" ${g === 'male' ? 'selected' : ''}>${e(t('auth.genderMale', 'Male'))}</option><option value="unspecified" ${g === 'unspecified' ? 'selected' : ''}>${e(t('auth.genderUnspecified', "Don't want to say"))}</option></select></label><label>${e(t('modals.avatarPhoto', 'Avatar photo'))}<input type="file" name="avatar" accept="image/png,image/jpeg,image/webp"></label><button class="button primary" type="submit">${e(t('modals.saveProfile', 'Save profile'))} ${I('Arrow', 16)}</button></form>`);
  }
  return '';
}

function fitReport(stage, { photo = '', labels = [], v = null, message = '', demo = false, key = '', challengeId = '' } = {}) {
  const shot = photo ? `<span class="fit-thumb"><img src="${e(photo)}" alt="${e(t('modals.yourMirrorShot', 'Your mirror shot'))}"><small>${e(t('modals.livePhoto', 'Live photo'))}</small></span>` : '';
  const status = v?.status || '';
  const pass = stage === 'entered' && status === 'pass';
  const rejMsg = message
    ? tDynamic(message.replace(/^Entry not accepted[.:]?\s*/, '').replace(/^./, (first) => first.toUpperCase()))
    : t('modals.fitFailDefault', 'Your photo does not match the pieces you picked.');
  const head = {
    entered: pass
      ? ['is-pass', t('modals.fitPassTitle', 'Garment match confirmed'), demo
        ? t('modals.fitPassDemo', 'Design preview: a sample pass. Nothing was saved.')
        : t('modals.fitPassBody', 'AI checked {count} against your wardrobe photos. Your look is in.', { count: tCount((v?.pieces || []).length, 'garment', 'garment') })]
      : status === 'unsure'
        ? ['is-unsure', t('modals.fitUnsureTitle', 'Entered, not fully verified'), t('modals.fitUnsureBody', '{reason} Your look is in and may be reviewed later.', { reason: v?.reason || '' }).trim()]
        : ['is-unsure', t('modals.fitOffTitle', "You're in"), t('modals.fitOffBody', 'Fit check is off. Entry unverified.')],
    rejected: ['is-fail', t('modals.fitFailTitle', 'Not accepted'), rejMsg],
    busy: ['is-unsure', t('modals.fitBusyTitle', 'Verification is busy'), t('modals.fitBusyBody', 'Nothing saved. Your picks are kept. Try again in a minute.')],
  }[stage];
  const pieces = v?.pieces || [];
  const unchecked = Math.max(0, labels.length - pieces.length);
  const rows = pieces.map((piece, index) => `<li class="fit-row ${piece.seen ? 'is-seen' : stage === 'rejected' ? 'is-missing' : 'is-quiet'}" style="--i:${index}"><i aria-hidden="true">${piece.seen ? I('Check', 13) : stage === 'rejected' ? I('Close', 13) : ''}</i><span>${e(piece.label)}</span><b>${e(piece.seen ? t('modals.seen', 'Seen') : stage === 'rejected' ? t('modals.notSeen', 'Not seen') : t('modals.notVisible', 'Not visible'))}</b></li>`).join('')
    + (unchecked ? `<li class="fit-row is-quiet"><i aria-hidden="true"></i><span>${e(t('modals.notChecked', '{count} not checked', { count: tCount(unchecked, 'piece', 'piece') }))}</span><b>${e(t('modals.noPhoto', 'No photo'))}</b></li>` : '');
  const unlisted = (v?.unlisted || []).length ? `<div class="fit-unlisted"><strong>${e(t('modals.unlistedTitle', 'Spotted, but not in your look'))}</strong><span>${v.unlisted.map((item) => `<em>${e(item)}</em>`).join('')}</span></div>` : '';
  const certified = pass && !(v?.unlisted || []).length ? `<p class="fit-certified">${I('Check', 15)} ${e(t('modals.antiCheatOk', 'Anti-cheat: zero unlisted garments.'))}</p>` : '';
  const actions = stage === 'entered'
    ? `<button class="button primary" type="button" data-action="watch-challenge" data-id="${e(challengeId)}">${e(t('verify.goToBattle', 'Go to Battle'))} ${I('Arrow', 15)}</button><button class="button outline" type="button" data-action="close-modal">${e(t('closet.done', 'Done'))}</button>`
    : stage === 'busy'
      ? `<button class="button primary" type="button" data-action="fit-retry" data-id="${e(key)}">${e(t('school.tryAgain', 'Try again'))} ${I('Arrow', 15)}</button>`
      : `<button class="button primary" type="button" data-action="enter-challenge" data-id="${e(challengeId)}">${e(t('modals.retakePhoto', 'Retake photo'))} ${I('Arrow', 15)}</button>`;
  const badge = head[0] === 'is-pass'
    ? t('modals.badgeVerified', 'Verified')
    : head[0] === 'is-fail'
      ? t('modals.badgeRejected', 'Rejected')
      : t('modals.badgeUnverified', 'Unverified');
  return `<div class="fit-verdict ${head[0]}">${shot}<div><span class="fit-badge">${e(badge)}</span><strong class="fit-title">${e(head[1])}</strong><p>${e(head[2].trim())}</p></div></div>${rows ? `<h3 class="fit-sub">${e(t('modals.garmentBreakdown', 'Garment breakdown'))}</h3><ul class="fit-rows">${rows}</ul>` : ''}${unlisted}${certified}<div class="fit-actions">${actions}</div>`;
}

export { fitReport, renderModal };
