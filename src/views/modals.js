import { S, enterOpen } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';
import { challengeSheetBody, ranksPanel } from './challenges.js';
import { CATEGORIES, MAX_PHOTOS } from '../lib/pieceQueue.js';
import { garmentCurtain } from './wardrobe.js';
import { coinIcon, coinShopBody, coinState, coinStrip } from './coins.js';
import { confetti, howToBody } from './guide.js';
import { duelDoneBody, duelUnlockBody, tutorialDoneBody, tutorialOn, tutorialPair } from './tutorial.js';
import { COPY, calibrationBody } from './calibration.js';
import { closetSheetBody, heldShot } from './closet.js';
import { styleDiary } from './profile.js';
import { weatherStylistCard } from './wardrobe.js';
import { keptToday } from '../lib/seal.js';
import { isPhoneCamera } from '../lib/liveMirror.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';

const MODAL_CAM_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H9l1.4-2h3.2L15 6h2.5A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.2"/></svg>';
const MODAL_SAVE_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M4 19h16"/></svg>';

// Creating a duel needs this level (server/aura/rules.py); the database refuses it below that anyway.
// Today's fit: one mirror photo a day keeps the streak (POST /api/mirror). Any photo counts.
function dailyFitBody() {
  const streak = S.store.streak || 0; const next = keptToday() ? streak : streak + 1;
  const reward = 5 * Math.min(Math.max(next, 1), 7);
  const gain = keptToday() ? `${I('Check', 16)} Day ${streak} kept` : `${I('Flame', 16)} Day ${next} · +${reward} AURA`;
  const phone = isPhoneCamera();
  const camButtons = phone
    ? `<label class="button outline mirror-cap-btn">${MODAL_CAM_ICON}<span>Back camera</span><input type="file" accept="image/*" capture="environment" data-mirror-input></label><label class="button outline mirror-cap-btn">${MODAL_CAM_ICON}<span>Front camera</span><input type="file" accept="image/*" capture="user" data-mirror-input></label>`
    : '';
  const saveBtn = S.mirrorShot
    ? `<button type="button" class="button outline mirror-save-btn" data-action="mirror-save">${MODAL_SAVE_ICON}<span>Save photo</span></button>`
    : '';
  const row = camButtons || saveBtn ? `<div class="mirror-cam-row">${camButtons}${saveBtn}</div>` : '';
  return `<h2 id="daily-fit-title">Today’s fit</h2><form class="form-stack" id="daily-fit-form"><label class="fit-drop mirror-drop"><span class="fit-shot" data-keep aria-hidden="true">${heldShot()}</span><span class="fit-drop-copy"><strong>Mirror photo</strong><small>Head to toe · tap for library</small></span><input type="file" name="worn_photo" data-mirror-input ${S.mirrorShot ? '' : 'required'} accept="image/png,image/jpeg,image/webp"></label>${row}<p class="reward-gain daily-gain">${gain}</p><button class="button primary" type="submit">Post ${I('Arrow', 16)}</button></form>`;
}

// Creating a clash needs the duel level (level 2) and Chapter II (the server refuses otherwise).
export const duelLocked = () => !S.store.canCreate;

const sheet = (kind, labelId, body, behind = '') => `<div class="modal-backdrop" data-action="close-modal">${behind}<section class="${kind}" data-stop role="dialog" aria-modal="true" aria-labelledby="${labelId}"><button class="modal-close" data-action="close-modal" aria-label="Close">${I('Close')}</button>${body}</section></div>`;

// a foil ring that fills from `from` to `to` (0–100) when the sheet opens
// `shown` is the number in the middle when it differs from the fill (a level).
const ring = (from, to, label, suffix = '', shown = to, shownFrom = from) => `<div class="reward-ring" style="--from:${from};--to:${to}" role="img" aria-label="${e(label)}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"/><circle class="ring-fill" cx="60" cy="60" r="52" pathLength="100"/></svg><strong data-tween="${shown}" data-from="${shownFrom}">${shown}</strong><small>${suffix}</small></div>`;

// Entering before Chapter I: the padlock card.
const lockedMirror = '<div class="locked-mirror" aria-hidden="true"><span class="mirror-art"></span><span class="mirror-knobs"></span></div>';
const lockedEntryBody = () => `<div class="locked-wall">${lockedMirror}${lockedMirror}<img class="locked-lock" src="/room/padlock.webp" alt="" width="220" height="329">
  <section class="locked-card"><h2 id="locked-title">Locked</h2><p>${e(COPY.entryLock)}</p><button class="button vote-art" data-view="Learn">Go to Learn</button></section></div>`;

function renderModal() {
  // an entry link or the back button can ask for the entry sheet directly, past openSheet's gate
  if (S.modal === 'locked-entry' || (S.modal === 'enter-challenge' && !enterOpen())) return sheet('summary-modal locked-sheet', 'locked-title', lockedEntryBody());
  if (S.modal === 'reward' && S.reward) {
    const { from, to, gain, won, levelUp, level, sources = [], unlocked } = S.reward;
    const title = won ? 'Challenge won.' : levelUp || !unlocked ? `Level ${level.level}.` : `${unlocked.note}.`;
    const line = won
      ? `The community crowned your look.${levelUp ? ` You reached level ${level.level}: ${level.rank}.` : ''}`
      : `You’re a ${level.rank} now.${level.cost == null ? '' : ` ${level.cost - level.into} AURA to level ${level.level + 1}.`}`;
    const ribbon = won ? 'Challenge won' : level.rank;
    const milestone = levelUp ? ({ 1: 'Wardrobe unlocked', 2: 'Create a Clash unlocked', 3: 'Layered looks unlocked' }[level.level] || '') : '';
    const unlockBadge = unlocked
      ? `<p class="reward-unlock-badge">${I('Battle', 15)}<span>${e(COPY.allOpen)}</span></p>`
      : milestone
        ? `<p class="reward-unlock-badge">${sparkle()}<span>${e(milestone)}</span></p>`
        : '';
    const aside = `${unlockBadge}${unlocked ? '' : `<p class="moment-line">${e(line)}</p>`}`;
    const buttons = unlocked ? `<div class="moment-buttons"><button class="button primary" data-view="Battle">Open Clash ${I('Arrow', 16)}</button><button class="link-button sheet-aside" data-action="close-modal">Later</button></div>` : `<div class="moment-buttons"><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button></div>`;
    const motes = '<span class="moment-motes" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>';
    const halo = levelUp ? '<span class="ring-halo" aria-hidden="true"></span>' : '';
    const ringHtml = ring(from, to, level.cost == null ? `Level ${level.level}, top level` : `Level ${level.level}, ${level.into} of ${level.cost} AURA`, 'Level', level.level, levelUp ? level.level - 1 : level.level).replace('<svg', `${halo}<svg`);
    return sheet(`summary-modal reward-modal is-moment${levelUp ? ' is-levelup' : ''}`, 'reward-title', `<div class="moment-stage">${motes}${closet2dTag(EXPRESSIONS.perfect, { kind: 'c2-spot' })}${won ? '<i class="moment-trophy" aria-hidden="true"></i>' : ''}</div><div class="moment-body">${ringHtml}<h2 id="reward-title" class="sr-only">${e(title)}</h2><div class="moment-ribbon" aria-hidden="true"><span>${e(ribbon)}</span></div><p class="reward-gain">${sparkle()} +${e(gain)} AURA</p>${sources.length ? `<p class="reward-sources">${sources.map((source) => e(source)).join(' · ')}</p>` : ''}${aside}${buttons}</div>`, confetti());
  }
  if (S.modal === 'zoom-win') { // a won look, full size (from the cabinet or the win sheet)
    const row = (S.store.settledResults || []).find((item) => item.id === S.sheetId);
    return sheet('zoom-sheet', 'zoom-title', row?.winnerImage ? `<h2 id="zoom-title" class="sr-only">${e(row.challenge)}: your winning look</h2><img src="${e(row.winnerImage)}" alt="${e(row.challenge)}: your winning look, full size" data-no-develop>` : '<h2 id="zoom-title">That look is no longer on the runway.</h2>');
  }
  if (S.modal === 'zoom') {
    const entry = (S.store.entries || []).find((row) => row.id === S.sheetId);
    const practice = (S.store.practiceLooks || {})[S.sheetId];
    const tut = tutorialPair();
    const tutLook = tut && (tut.left?.id === S.sheetId ? tut.left : tut.right?.id === S.sheetId ? tut.right : null);
    const image = entry?.image || practice?.image || tutLook?.image || '';
    const who = entry?.name || practice?.title || tutLook?.name || 'Look';
    return sheet('zoom-sheet', 'zoom-title', image ? `<h2 id="zoom-title" class="sr-only">${e(who)}’s look</h2><img src="${e(image)}" alt="${e(who)}’s look, full size" data-no-develop>` : '<h2 id="zoom-title">That look is no longer on the runway.</h2>');
  }
  if (S.modal === 'style-diary') return sheet('diary-modal', 'mirror-title', styleDiary());
  if (S.modal === 'weather-stylist') return sheet('weather-modal', 'weather-modal-title', `<h2 id="weather-modal-title" class="sr-only">C.L.O.S.E.T. Weather Stylist</h2>${weatherStylistCard(S.store.wardrobe || [])}`);
  if (S.modal === 'new-password') return sheet('form-modal', 'new-password-title', `<h2 id="new-password-title">Set a new password</h2><form class="form-stack" id="new-password-form"><label>New password<input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters" autofocus></label><button class="button primary" type="submit">Save password ${I('Arrow', 16)}</button></form>`);
  if (S.modal === 'daily-fit') return sheet('form-modal daily-fit-modal', 'daily-fit-title', dailyFitBody());
  if (S.modal === 'how-to') return sheet('form-modal howto-modal', 'howto-title', howToBody());
  if (S.modal === 'ranks') return sheet('ranks-modal', 'tier-title', ranksPanel());
  if (S.modal === 'win' && S.win) {
    const win = S.win;
    const photo = win.winnerImage ? `<figure class="moment-photo"><img src="${e(win.winnerImage)}" alt="" data-no-develop><i class="win-gilt" aria-hidden="true"></i><button type="button" class="win-hit" data-modal="zoom-win" data-id="${e(win.id)}" aria-label="Enlarge your winning look"></button></figure>` : '<i class="moment-cup" aria-hidden="true"></i>';
    return sheet('summary-modal reward-modal is-moment is-win', 'win-title', `<div class="moment-stage"><h2 id="win-title" class="moment-ribbon"><span>You won.</span></h2>${closet2dTag(EXPRESSIONS.perfect, { kind: 'c2-spot' })}<i class="moment-trophy" aria-hidden="true"></i></div><div class="moment-body">${photo}<p class="win-kicker">${e(win.challenge)}</p><div class="moment-buttons"><button class="button primary win-collect" data-action="close-modal" autofocus>Collect <b>+${Number(win.reward) || 0} AURA</b> ${I('Arrow', 16)}</button></div></div>`, confetti());
  }
  if (S.modal === 'calibrate') return calibrationBody(); // full screen, no backdrop to close it
  if (S.modal === 'tutorial-done') return sheet('summary-modal reward-modal', 'tutorial-done-title', tutorialDoneBody(), confetti());
  if (S.modal === 'duel-unlock') return sheet('summary-modal reward-modal', 'duel-unlock-title', duelUnlockBody(), confetti());
  if (S.modal === 'duel-done') return sheet('summary-modal reward-modal', 'duel-done-title', duelDoneBody(), confetti());
  if (S.modal === 'mic-prompt') {
    return sheet('summary-modal reward-modal mic-prompt-modal', 'mic-prompt-title', `<div class="moment-stage">${closet2dTag(EXPRESSIONS.firstVisit, { kind: 'c2-spot' })}</div><div class="moment-body"><h2 id="mic-prompt-title">Call C.L.O.S.E.T. by voice?</h2><p>Open your microphone so you can say “Hey CLOSET” anytime.</p><div class="moment-buttons"><button class="button primary" type="button" data-action="mic-prompt-allow" autofocus>Open microphone ${I('Arrow', 16)}</button><button class="link-button sheet-aside" type="button" data-action="close-modal">Not now</button></div></div>`);
  }
  if (S.modal === 'erase-account') return sheet('form-modal confirm-modal erase-modal', 'erase-title', `<h2 id="erase-title">Erase your account?</h2><p class="modal-intro">Your wardrobe, looks, photos, votes and AURA are deleted for good.</p><form class="form-stack" id="erase-form"><label>Type ERASE to confirm<input name="confirm" required autocomplete="off" autocapitalize="characters" spellcheck="false" pattern="\\s*[Ee][Rr][Aa][Ss][Ee]\\s*" placeholder="ERASE"></label><div class="confirm-actions"><button class="button outline" type="button" data-action="close-modal" autofocus>Keep my account</button><button class="button danger" type="submit">Erase account</button></div></form>`);
  if (S.modal === 'sign-out') return sheet('form-modal confirm-modal', 'signout-title', `<h2 id="signout-title">Sign out of AURA?</h2><p class="modal-intro">Your wardrobe, looks and AURA stay saved to your account.</p><div class="confirm-actions"><button class="button outline" data-action="close-modal" autofocus>Stay signed in</button><button class="button primary" data-action="sign-out">Sign out</button></div>`);
  if (S.modal === 'challenge') {
    const challenge = (S.store.challenges || []).find((row) => row.id === S.sheetId);
    return sheet('detail-sheet', 'challenge-title', challenge ? challengeSheetBody(challenge) : '<div class="detail-body"><h2 id="challenge-title">That challenge has closed.</h2></div>');
  }
  if (S.modal === 'look') {
    const look = (S.store.entries || []).find((entry) => entry.id === S.sheetId);
    if (!look) return sheet('detail-sheet', 'look-title', '<div class="detail-body"><h2 id="look-title">That look is no longer on the runway.</h2></div>');
    const pieces = (look.pieces || []).slice(0, 4);
    const photo = look.image
      ? `<img src="${e(look.image)}" alt="${e(look.outfit)}" loading="lazy" decoding="async">`
      : `<div class="cover cover-collage collage-${Math.max(1, pieces.filter((piece) => piece.image_url).length)} cover-sheet">${pieces.filter((piece) => piece.image_url).map((piece) => `<img src="${e(piece.image_url)}" alt="${e(piece.name)}, ${e(piece.category || 'piece')}" loading="lazy" decoding="async">`).join('') || `<span class="cover-poster"><strong>${e(look.outfit)}</strong></span>`}</div>`;
    return sheet('detail-sheet', 'look-title', `<div class="detail-photo grow-target">${photo}</div><div class="detail-body"><span class="detail-eyebrow">${e(look.theme)}</span><h2 id="look-title">${e(look.outfit)}</h2><dl class="detail-facts"><div><dt>Styled by</dt><dd>${e(look.name)}</dd></div><div><dt>Rating</dt><dd>${look.matches >= S.store.rankedMatches ? `${look.elo} points` : `${plural(S.store.rankedMatches - look.matches, 'match', 'matches')} to rank`}</dd></div><div><dt>Pieces</dt><dd>${pieces.map((piece) => e(piece.name)).join(', ') || '—'}</dd></div></dl></div>`);
  }
  if (S.modal === 'piece') {
    const item = S.store.wardrobe.find((piece) => piece.id === S.sheetId);
    if (!item) return sheet('detail-sheet', 'piece-title', `<div class="detail-body"><h2 id="piece-title">That piece is no longer in your wardrobe.</h2></div>`);
    const coins = coinState();
    const busy = S.tidyingPieceId === item.id;
    const revealed = !busy && S.revealedPieceId === item.id;
    const curtain = busy || revealed ? garmentCurtain(busy) : '';
    const tidyBar = item.image_url
      ? `<div class="piece-tidy-bar">
          <button type="button" class="button ${item.ai_tidy ? 'outline' : 'primary'} piece-tidy-btn" data-action="tidy-piece" data-id="${e(item.id)}" ${busy ? 'disabled' : ''}>
            <span>${busy ? 'Tidying photo…' : item.ai_tidy ? 'Regenerate tidy photo' : 'Tidy photo'}</span>
            <span class="coin-cost-chip">${coinIcon(16)}1</span>
          </button>
          <div class="piece-tidy-hint">
            <span>${coins.total} Clean Fit ${coins.total === 1 ? 'coin' : 'coins'} available</span>
            <button type="button" class="link-button" data-modal="coin-shop">Get coins</button>
          </div>
        </div>`
      : '';
    return sheet('detail-sheet', 'piece-title', `<div class="detail-photo grow-target ${e(item.icon)}">${item.image_url ? `<img src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}" loading="lazy" decoding="async">` : ''}${curtain}</div><div class="detail-body"><span class="detail-eyebrow">${e(item.category)}</span><h2 id="piece-title">${e(item.name)}</h2><dl class="detail-facts"><div><dt>Color</dt><dd>${e(item.color || 'Not set')}</dd></div><div><dt>Worn in</dt><dd>${plural(item.count || 0, 'look')}</dd></div></dl>${tidyBar}</div>`);
  }
  if (S.modal === 'add-item') return sheet('form-modal', 'add-item-title', `<h2 id="add-item-title">Add to your wardrobe</h2><form class="form-stack ${S.addQueue ? 'has-queue' : ''}" id="add-item-form" ><label class="file-field">Photos<small>One piece per photo, or an outfit selfie: AURA finds each piece. Up to ${MAX_PHOTOS} at a time.</small><input type="file" name="image" multiple accept="image/png,image/jpeg,image/webp"></label><ul class="piece-queue" data-keep aria-label="Pieces to add"></ul><div class="manual-fields"><label>Piece name<input name="name" required maxlength="80" placeholder="e.g. Vintage leather jacket" ${S.addQueue ? 'disabled' : ''}></label><div class="form-row"><label>Category<select name="category" required ${S.addQueue ? 'disabled' : ''}>${CATEGORIES.map((x) => `<option value="${x}" ${S.sheetId === x ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select></label><label>Color<input name="color" maxlength="50" placeholder="e.g. Burgundy" ${S.addQueue ? 'disabled' : ''}></label></div></div><div class="tidy-note">${sparkle()}<span>Background cut by remove.bg, names by Google Gemini. Nothing saves until you tap Save.</span></div>${coinStrip()}<button class="button primary" type="submit">Save ${I('Arrow', 16)}</button></form>`);
  if (S.modal === 'new-challenge') {
    const mine = S.store.gender === 'male' || S.store.gender === 'female' ? S.store.gender : '';
    const divisions = mine ? [[mine, `${mine[0].toUpperCase()}${mine.slice(1)} only`], ['all', 'All genders']] : [['all', 'All genders']];
    return sheet('form-modal', 'new-challenge-title', `<h2 id="new-challenge-title">Create a clash</h2><form class="form-stack" id="new-challenge-form">${duelLocked() ? `<div class="tidy-note">${I('Trophy', 16)}<span><strong>${e(enterOpen() ? COPY.duelLock : COPY.entryLock)}</strong>You can still judge.</span></div>` : ''}<div class="form-row"><label>Theme<input name="theme" type="text" required maxlength="40" placeholder="e.g. Night out, Vintage denim" list="clash-theme-ideas" autocomplete="off"><datalist id="clash-theme-ideas"><option value="Night out"></option><option value="Street style"></option><option value="Everyday"></option><option value="Color story"></option></datalist></label><label>Players<select name="max_players">${Array.from({ length: 9 }, (_, index) => `<option value="${index + 2}">${index + 2}${index ? '' : ' (1v1)'}</option>`).join('')}</select></label></div><fieldset class="length-chips"><legend>Division</legend>${divisions.map(([val, label], index) => `<label><input type="radio" name="gender_scope" value="${val}" ${index === 0 ? 'checked' : ''}><span>${label}</span></label>`).join('')}</fieldset><fieldset class="length-chips"><legend>Clash length</legend>${[[1, '1h'], [6, '6h'], [24, '24h'], [72, '3 days'], [168, '7 days']].map(([hours, label]) => `<label><input type="radio" name="hours" value="${hours}" ${hours === 24 ? 'checked' : ''}><span>${label}</span></label>`).join('')}</fieldset><div class="tidy-note">${I('Trophy', 16)}<span>The clock starts when the duel fills.</span></div><button class="button primary" type="submit" ${duelLocked() ? 'disabled' : ''}>Create duel ${I('Arrow', 16)}</button></form>`);
  }
  if (S.modal === 'enter-challenge') {
    const challenge = S.store.challenges.find((row) => row.id === S.challengeId);
    if (!challenge) return sheet('detail-sheet', 'entry-title', '<div class="detail-body"><h2 id="entry-title">That challenge has closed.</h2></div>');
    // C.L.O.S.E.T.: hang wardrobe pieces on the rack, then a mirror selfie unlocks the scan (views/closet.js).
    return sheet('form-modal entry-modal closet-modal', 'entry-title', closetSheetBody(challenge));
  }
  if (S.modal === 'fit-result') {
    const job = (S.fitJobs || []).find((row) => row.key === S.sheetId);
    if (!job || job.status === 'checking') return sheet('form-modal entry-modal', 'fit-result-title', `<span class="fit-eyebrow">AI VERIFICATION</span><h2 id="fit-result-title">${job ? 'Still checking your fit…' : 'That check has been cleared.'}</h2>`);
    return sheet('form-modal entry-modal', 'fit-result-title', `<span class="fit-eyebrow">AI VERIFICATION</span><h2 id="fit-result-title">Fit Authenticator</h2><p class="modal-intro">For <strong>${e(job.title)}</strong>.</p><div class="fit-report" data-stage="${e(job.status)}">${fitReport(job.status, job)}</div>`);
  }
  if (S.modal === 'coin-shop') {
    return sheet('form-modal coin-shop-modal', 'coin-shop-title', coinShopBody());
  }
  if (S.modal === 'edit-profile') {
    const g = S.store.gender || 'unspecified';
    return sheet('form-modal', 'profile-title', `<h2 id="profile-title">Edit profile</h2><form class="form-stack" id="profile-form"><label>Display name<input name="username" required maxlength="40" value="${e(S.store.name)}"></label><label>Gender<select name="gender"><option value="female" ${g === 'female' ? 'selected' : ''}>Female</option><option value="male" ${g === 'male' ? 'selected' : ''}>Male</option><option value="unspecified" ${g === 'unspecified' ? 'selected' : ''}>Don't want to say</option></select></label><label>Avatar photo<input type="file" name="avatar" accept="image/png,image/jpeg,image/webp"></label><button class="button primary" type="submit">Save profile ${I('Arrow', 16)}</button></form>`);
  }
  return '';
}


// The authenticator's verdict and a garment breakdown, shown in the result sheet once a background check ends.
// stage: 'entered' | 'rejected' | 'busy'. `v` is the server's verification JSON.
function fitReport(stage, { photo = '', labels = [], v = null, message = '', demo = false, key = '', challengeId = '' } = {}) {
  const shot = photo ? `<span class="fit-thumb"><img src="${e(photo)}" alt="Your mirror shot"><small>Live photo</small></span>` : '';
  const status = v?.status || '';
  const pass = stage === 'entered' && status === 'pass';
  const head = {
    entered: pass ? ['is-pass', 'Garment match confirmed', demo ? 'Design preview: a sample pass. Nothing was saved.' : `AI checked ${plural((v?.pieces || []).length, 'garment')} against your wardrobe photos. Your look is in.`]
      : status === 'unsure' ? ['is-unsure', 'Entered, not fully verified', `${v?.reason || ''} Your look is in and may be reviewed later.`]
      : ['is-unsure', "You're in", 'Fit check is off. Entry unverified.'],
    // the title already says "Not accepted", so drop the server's matching prefix
    rejected: ['is-fail', 'Not accepted', (message || 'Your photo does not match the pieces you picked.').replace(/^Entry not accepted[.:]?\s*/, '').replace(/^./, (first) => first.toUpperCase())],
    busy: ['is-unsure', 'Verification is busy', 'Nothing saved. Your picks are kept. Try again in a minute.'],
  }[stage];
  const pieces = v?.pieces || [];
  const unchecked = Math.max(0, labels.length - pieces.length);
  const rows = pieces.map((piece, index) => `<li class="fit-row ${piece.seen ? 'is-seen' : stage === 'rejected' ? 'is-missing' : 'is-quiet'}" style="--i:${index}"><i aria-hidden="true">${piece.seen ? I('Check', 13) : stage === 'rejected' ? I('Close', 13) : ''}</i><span>${e(piece.label)}</span><b>${piece.seen ? 'Seen' : stage === 'rejected' ? 'Not seen' : 'Not visible'}</b></li>`).join('')
    + (unchecked ? `<li class="fit-row is-quiet"><i aria-hidden="true"></i><span>${plural(unchecked, 'piece')} not checked</span><b>No photo</b></li>` : '');
  const unlisted = (v?.unlisted || []).length ? `<div class="fit-unlisted"><strong>Spotted, but not in your look</strong><span>${v.unlisted.map((item) => `<em>${e(item)}</em>`).join('')}</span></div>` : '';
  const certified = pass && !(v?.unlisted || []).length ? `<p class="fit-certified">${I('Check', 15)} Anti-cheat: zero unlisted garments.</p>` : '';
  const actions = stage === 'entered'
    ? `<button class="button primary" type="button" data-action="watch-challenge" data-id="${e(challengeId)}">Go to Battle ${I('Arrow', 15)}</button><button class="button outline" type="button" data-action="close-modal">Done</button>`
    : stage === 'busy'
      ? `<button class="button primary" type="button" data-action="fit-retry" data-id="${e(key)}">Try again ${I('Arrow', 15)}</button>`
      : `<button class="button primary" type="button" data-action="enter-challenge" data-id="${e(challengeId)}">Retake photo ${I('Arrow', 15)}</button>`;
  return `<div class="fit-verdict ${head[0]}">${shot}<div><span class="fit-badge">${head[0] === 'is-pass' ? 'Verified' : head[0] === 'is-fail' ? 'Rejected' : 'Unverified'}</span><strong class="fit-title">${e(head[1])}</strong><p>${e(head[2].trim())}</p></div></div>${rows ? `<h3 class="fit-sub">Garment breakdown</h3><ul class="fit-rows">${rows}</ul>` : ''}${unlisted}${certified}<div class="fit-actions">${actions}</div>`;
}

export { fitReport, renderModal };
