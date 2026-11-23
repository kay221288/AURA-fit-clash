import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';
import { challengeSheetBody, ranksPanel } from './challenges.js';
import { CATEGORIES, MAX_PHOTOS } from '../lib/pieceQueue.js';
import { AI_PROVIDERS, aiKey } from '../lib/aiKey.js';
import { confetti, howToBody } from './guide.js';
import { duelDoneBody, duelUnlockBody, tutorialDoneBody, tutorialOn } from './tutorial.js';
import { welcomeBody } from './welcome.js';

// Creating a duel needs this level (server/aura/rules.py); the database refuses it below that anyway.
// Today's fit: one mirror photo a day keeps the streak (POST /api/mirror). Any photo counts.
function dailyFitBody() {
  const streak = S.store.streak || 0; const next = S.store.mirrorToday ? streak : streak + 1;
  const reward = 5 * Math.min(Math.max(next, 1), 7);
  const gain = S.store.mirrorToday ? `${I('Check', 16)} Day ${streak} kept` : `${I('Flame', 16)} Day ${next} · +${reward} AURA`;
  return `<h2 id="daily-fit-title">Today’s fit</h2><form class="form-stack" id="daily-fit-form"><label class="fit-drop mirror-drop"><span class="fit-shot" data-keep aria-hidden="true"></span><span class="fit-drop-copy"><strong>Mirror photo</strong><small>Head to toe</small></span><input type="file" name="worn_photo" required accept="image/png,image/jpeg,image/webp"></label><p class="reward-gain daily-gain">${gain}</p><button class="button primary" type="submit">Post ${I('Arrow', 16)}</button></form>`;
}

export const duelLocked = () => (S.store.level?.level || 1) < (S.store.duelMinLevel || 3);

const sheet = (kind, labelId, body, behind = '') => `<div class="modal-backdrop" data-action="close-modal">${behind}<section class="${kind}" data-stop role="dialog" aria-modal="true" aria-labelledby="${labelId}"><button class="modal-close" data-action="close-modal" aria-label="Close">${I('Close')}</button>${body}</section></div>`;

// a foil ring that fills from `from` to `to` (0–100) when the sheet opens
// `shown` is the number in the middle when it differs from the fill (a level).
const ring = (from, to, label, suffix = '', shown = to, shownFrom = from) => `<div class="reward-ring" style="--from:${from};--to:${to}" role="img" aria-label="${e(label)}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"/><circle class="ring-fill" cx="60" cy="60" r="52" pathLength="100"/></svg><strong data-tween="${shown}" data-from="${shownFrom}">${shown}</strong><small>${suffix}</small></div>`;

// A saved look in full: every piece (the Builder card shows four), then enter it or erase it.
// Erase asks once, inline, so the sheet keeps its place.
function outfitSheetBody() {
  const outfit = (S.store.outfits || []).find((row) => row.id === S.sheetId);
  if (!outfit) return '<div class="detail-body"><h2 id="outfit-title">That look is no longer saved.</h2></div>';
  const byId = new Map(S.store.wardrobe.map((item) => [item.id, item]));
  const pieces = (outfit.pieces || []).map((id) => byId.get(id)).filter(Boolean);
  const name = outfit.name || 'Untitled look';
  const tiles = pieces.map((item) => `<figure class="outfit-piece ${e(item.icon)}"><span>${item.image_url ? `<img src="${e(item.image_url)}" alt="" loading="lazy" decoding="async">` : ''}</span><figcaption>${e(item.name)}</figcaption></figure>`).join('');
  const actions = S.eraseOutfit === outfit.id
    ? `<div class="erase-confirm" role="group" aria-labelledby="erase-outfit-question"><p id="erase-outfit-question">Erase <em>${e(name)}</em>? Clash entries stay.</p><div class="confirm-actions"><button class="button outline" data-action="erase-outfit-keep">Keep</button><button class="button danger" data-action="erase-outfit" data-id="${e(outfit.id)}">Erase</button></div></div>`
    : `<div class="outfit-actions">${pieces.length >= (S.store.minPieces || 2) ? `<button class="button primary" data-view="Explore">Enter a challenge ${I('Arrow', 15)}</button>` : `<button class="button outline" data-view="Outfit Builder">${I('Plus', 15)} Rebuild with ${S.store.minPieces || 2}+ pieces</button>`}<button class="text-link erase-link" data-action="erase-outfit-ask">Erase look</button></div>`;
  return `<div class="detail-photo grow-target outfit-pieces pieces-${Math.min(pieces.length, 3)}">${tiles}</div><div class="detail-body"><span class="detail-eyebrow">Saved look</span><h2 id="outfit-title">${e(name)}</h2><dl class="detail-facts"><div><dt>Pieces</dt><dd>${plural(pieces.length, 'piece')}</dd></div></dl>${actions}</div>`;
}

function renderModal() {
  if (S.modal === 'reward' && S.reward) {
    const { from, to, gain, won, levelUp, level, sources = [] } = S.reward;
    const title = won ? 'Challenge won.' : `Level ${level.level}.`;
    const line = won
      ? `The community crowned your look.${levelUp ? ` You reached level ${level.level}: ${level.rank}.` : ''}`
      : `You’re a ${level.rank} now. ${level.cost - level.into} AURA to level ${level.level + 1}.`;
    return sheet('summary-modal reward-modal', 'reward-title', `${ring(from, to, `Level ${level.level}, ${level.into} of ${level.cost} AURA`, 'Level', level.level, levelUp ? level.level - 1 : level.level)}<h2 id="reward-title">${e(title)}</h2><p class="reward-gain">${sparkle()} +${e(gain)} AURA</p>${sources.length ? `<p class="reward-sources">${sources.map((source) => e(source)).join(' · ')}</p>` : ''}<p>${e(line)}</p><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button>`, confetti());
  }
  if (S.modal === 'zoom') {
    const look = (S.store.entries || []).find((entry) => entry.id === S.sheetId);
    return sheet('zoom-sheet', 'zoom-title', look?.image ? `<h2 id="zoom-title" class="sr-only">${e(look.name)}’s look</h2><img src="${e(look.image)}" alt="${e(look.name)}’s look, full size" data-no-develop>` : '<h2 id="zoom-title">That look is no longer on the runway.</h2>');
  }
  if (S.modal === 'new-password') return sheet('form-modal', 'new-password-title', `<h2 id="new-password-title">Set a new password</h2><form class="form-stack" id="new-password-form"><label>New password<input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters" autofocus></label><button class="button primary" type="submit">Save password ${I('Arrow', 16)}</button></form>`);
  if (S.modal === 'daily-fit') return sheet('form-modal daily-fit-modal', 'daily-fit-title', dailyFitBody());
  if (S.modal === 'how-to') return sheet('form-modal howto-modal', 'howto-title', howToBody());
  if (S.modal === 'ranks') return sheet('ranks-modal', 'tier-title', ranksPanel());
  if (S.modal === 'win' && S.win) {
    const win = S.win;
    const confetti = Array.from({ length: 18 }, (_, i) => `<i style="--a:${(i * 20) % 360}deg;--d:${90 + (i % 4) * 26}px;--t:${i % 3}"></i>`).join('');
    return sheet('win-modal', 'win-title', `<div class="win-burst" aria-hidden="true">${confetti}</div><div class="win-crown" aria-hidden="true">${I('Crown', 34)}</div>${win.winnerImage ? `<figure class="win-photo"><img src="${e(win.winnerImage)}" alt="" data-no-develop></figure>` : ''}<p class="win-kicker">${e(win.challenge)}</p><h2 id="win-title">You won.</h2><p class="win-reward"><b>+${Number(win.reward) || 0}</b> AURA</p><button class="button primary" data-action="close-modal" autofocus>Collect ${I('Arrow', 16)}</button>`);
  }
  if (S.modal === 'taste') {
    const pct = S.store.tasteMatch.match_percent;
    const votes = S.store.tasteMatch.votes || 20;
    return sheet('summary-modal reward-modal', 'taste-title', `${pct == null ? `<div class="reward-ring is-locked" role="img" aria-label="Taste Match unlocked">${sparkle()}</div>` : ring(0, pct, `Taste Match ${pct}%`, '%')}<h2 id="taste-title">${plural(votes, 'vote')}. Taste Match unlocked.</h2><p>${pct == null ? 'Shows once your pairs get 3+ crowd votes.' : 'How often you agree with the crowd.'}</p><button class="button primary" data-action="close-modal">Back to the battle ${I('Arrow', 16)}</button>`);
  }
  if (S.modal === 'welcome') return welcomeBody(); // full screen, no backdrop to close it
  if (S.modal === 'tutorial-done') return sheet('summary-modal reward-modal', 'tutorial-done-title', tutorialDoneBody(), confetti());
  if (S.modal === 'duel-unlock') return sheet('summary-modal reward-modal', 'duel-unlock-title', duelUnlockBody(), confetti());
  if (S.modal === 'duel-done') return sheet('summary-modal reward-modal', 'duel-done-title', duelDoneBody(), confetti());
  if (S.modal === 'weather-city') {
    let city = ''; try { city = localStorage.getItem('aura-weather-city') || ''; } catch { /* private mode */ }
    const note = S.weather.status === 'denied' ? '<p class="modal-intro">Location is off in your browser.</p>' : '';
    return sheet('form-modal confirm-modal', 'weather-city-title', `<h2 id="weather-city-title">Weather</h2>${note}<form class="form-stack" id="weather-city-form"><label>City<input name="city" required maxlength="80" autocomplete="address-level2" placeholder="e.g. Lisbon" value="${e(city)}"></label><div class="confirm-actions"><button class="button outline" type="button" data-action="weather-here">${I('Pin', 15)} Use my location</button><button class="button primary" type="submit">Show weather</button></div></form>`);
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
    return sheet('detail-sheet', 'look-title', `<div class="detail-photo grow-target"><div class="cover cover-collage collage-${Math.max(1, pieces.filter((piece) => piece.image_url).length)} cover-sheet">${pieces.filter((piece) => piece.image_url).map((piece) => `<img src="${e(piece.image_url)}" alt="${e(piece.name)}, ${e(piece.category || 'piece')}" loading="lazy" decoding="async">`).join('') || `<span class="cover-poster"><strong>${e(look.outfit)}</strong></span>`}</div></div><div class="detail-body"><span class="detail-eyebrow">${e(look.theme)}</span><h2 id="look-title">${e(look.outfit)}</h2><dl class="detail-facts"><div><dt>Styled by</dt><dd>${e(look.name)}</dd></div><div><dt>Rating</dt><dd>${look.matches >= S.store.rankedMatches ? `${look.elo} points` : `${plural(S.store.rankedMatches - look.matches, 'match', 'matches')} to rank`}</dd></div><div><dt>Pieces</dt><dd>${pieces.map((piece) => e(piece.name)).join(', ') || '—'}</dd></div></dl></div>`);
  }
  if (S.modal === 'outfit') return sheet('detail-sheet outfit-sheet', 'outfit-title', outfitSheetBody());
  if (S.modal === 'piece') {
    const item = S.store.wardrobe.find((piece) => piece.id === S.sheetId);
    if (!item) return sheet('detail-sheet', 'piece-title', `<div class="detail-body"><h2 id="piece-title">That piece is no longer in your wardrobe.</h2></div>`);
    return sheet('detail-sheet', 'piece-title', `<div class="detail-photo grow-target ${e(item.icon)}">${item.image_url ? `<img src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}" loading="lazy" decoding="async">` : ''}</div><div class="detail-body"><span class="detail-eyebrow">${e(item.category)}</span><h2 id="piece-title">${e(item.name)}</h2><dl class="detail-facts"><div><dt>Color</dt><dd>${e(item.color || 'Not set')}</dd></div><div><dt>Worn in</dt><dd>${plural(item.count || 0, 'look')}</dd></div></dl><button class="button primary" data-view="Outfit Builder">Style it in a look ${I('Arrow', 15)}</button></div>`);
  }
  if (S.modal === 'add-item') return sheet('form-modal', 'add-item-title', `<h2 id="add-item-title">Add to your wardrobe</h2><form class="form-stack ${S.addQueue ? 'has-queue' : ''}" id="add-item-form" ><label class="file-field">Photos<small>One piece per photo, or an outfit selfie: AURA finds each piece. Up to ${MAX_PHOTOS} at a time.</small><input type="file" name="image" multiple accept="image/png,image/jpeg,image/webp"></label><ul class="piece-queue" data-keep aria-label="Pieces to add"></ul><div class="manual-fields"><label>Piece name<input name="name" required maxlength="80" placeholder="e.g. Vintage leather jacket" ${S.addQueue ? 'disabled' : ''}></label><div class="form-row"><label>Category<select name="category" required ${S.addQueue ? 'disabled' : ''}>${CATEGORIES.map((x) => `<option value="${x}" ${S.sheetId === x ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select></label><label>Color<input name="color" maxlength="50" placeholder="e.g. Burgundy" ${S.addQueue ? 'disabled' : ''}></label></div></div><div class="tidy-note">${sparkle()}<span>Background cut by remove.bg, names by Google Gemini. Nothing saves until you tap Save.</span></div>${aiLine()}<button class="button primary" type="submit">Save ${I('Arrow', 16)}</button></form>`);
  if (S.modal === 'new-challenge') return sheet('form-modal', 'new-challenge-title', `<h2 id="new-challenge-title">Create a duel</h2><form class="form-stack" id="new-challenge-form">${duelLocked() ? `<div class="tidy-note">${I('Trophy', 16)}<span><strong>Reach level ${S.store.duelMinLevel || 2} to create a duel.</strong>Vote and enter to level up. You can still join open duels.</span></div>` : ''}<div class="form-row"><label>Theme<select name="theme"><option>Night out</option><option>Street style</option><option>Everyday</option><option>Color story</option></select></label><label>Players<select name="max_players">${Array.from({ length: 9 }, (_, index) => `<option value="${index + 2}">${index + 2}${index ? '' : ' (1v1)'}</option>`).join('')}</select></label></div><fieldset class="length-chips"><legend>Clash length</legend>${[[1, '1h'], [6, '6h'], [24, '24h'], [72, '3 days'], [168, '7 days']].map(([hours, label]) => `<label><input type="radio" name="hours" value="${hours}" ${hours === 24 ? 'checked' : ''}><span>${label}</span></label>`).join('')}</fieldset><div class="tidy-note">${I('Trophy', 16)}<span>The clock starts when the duel fills.</span></div><button class="button primary" type="submit" ${duelLocked() ? 'disabled' : ''}>Create duel ${I('Arrow', 16)}</button></form>`);
  if (S.modal === 'enter-challenge') {
    const challenge = S.store.challenges.find((row) => row.id === S.challengeId);
    if (!challenge) return sheet('detail-sheet', 'entry-title', '<div class="detail-body"><h2 id="entry-title">That challenge has closed.</h2></div>');
    // a look saved before fits needed two pieces can't enter until it's rebuilt
    const looks = S.store.outfits.filter((outfit) => (outfit.pieces || []).length >= (S.store.minPieces || 2));
    return sheet('form-modal entry-modal', 'entry-title', `<span class="fit-eyebrow">AI VERIFICATION</span><h2 id="entry-title">Fit Authenticator</h2><p class="modal-intro">${challenge ? `For <strong>${e(challenge.title)}</strong>${challenge.theme ? ` · ${e(challenge.theme)}` : ''}. ` : ''}Pick the pieces you're wearing and add a mirror shot. AURA checks they match in the background and lets you know when your look is in.</p><form class="form-stack" id="enter-challenge-form"><div class="fit-step"><span class="fit-step-no">1</span><strong>Your look</strong></div>${looks.length ? `<label>Saved outfit (optional)<select name="outfit_id"><option value="">Choose pieces below instead</option>${looks.map((outfit, index) => `<option value="${e(outfit.id)}" ${tutorialOn() && !index ? 'selected' : ''}>${e(outfit.name)}</option>`).join('')}</select></label>` : ''}<div class="entry-piece-header"><strong>Your wardrobe</strong><span>${plural(S.store.wardrobe.length, 'piece')}</span></div><div class="entry-piece-picker">${S.store.wardrobe.map((item) => `<label class="entry-piece"><input type="checkbox" name="item_ids" value="${e(item.id)}"><span class="entry-piece-image">${item.image_url ? `<img src="${e(item.image_url)}" alt="" loading="lazy" decoding="async">` : ''}</span><span><strong>${e(item.name)}</strong><small>${e(item.category)}</small></span></label>`).join('') || `<div class="empty-inline">Add clothes to your wardrobe first.</div>`}</div><label>Look name<input name="outfit_name" required maxlength="60" placeholder="e.g. Night out in burgundy" ${tutorialOn() && looks[0] ? `value="${e(looks[0].name)}" disabled` : ''}></label><div class="fit-step"><span class="fit-step-no">2</span><strong>Real-life mirror shot</strong></div><label class="fit-drop"><span class="fit-shot" data-keep aria-hidden="true"></span><span class="fit-drop-copy"><strong>Photo of you wearing it</strong><small>Full outfit, good light.</small></span><input type="file" name="worn_photo" required accept="image/png,image/jpeg,image/webp"></label><div class="tidy-note">${I('Check', 16)}<span>Voters see this photo. Wear only these pieces: Google Gemini checks.</span></div><button class="button primary" type="submit" ${S.store.wardrobe.length || S.store.outfits.length ? '' : 'disabled'}>Lock fit &amp; verify ${I('Arrow', 16)}</button></form>`);
  }
  if (S.modal === 'fit-result') {
    const job = (S.fitJobs || []).find((row) => row.key === S.sheetId);
    if (!job || job.status === 'checking') return sheet('form-modal entry-modal', 'fit-result-title', `<span class="fit-eyebrow">AI VERIFICATION</span><h2 id="fit-result-title">${job ? 'Still checking your fit…' : 'That check has been cleared.'}</h2>`);
    return sheet('form-modal entry-modal', 'fit-result-title', `<span class="fit-eyebrow">AI VERIFICATION</span><h2 id="fit-result-title">Fit Authenticator</h2><p class="modal-intro">For <strong>${e(job.title)}</strong>.</p><div class="fit-report" data-stage="${e(job.status)}">${fitReport(job.status, job)}</div>`);
  }
  if (S.modal === 'ai-tidy') {
    const saved = aiKey();
    return sheet('form-modal', 'ai-tidy-title', `<h2 id="ai-tidy-title">AI tidy photos</h2><p class="modal-intro">Your Gemini or OpenAI key turns each new piece into a clean product shot. Your real photo stays for checks.</p><form class="form-stack" id="ai-tidy-form"><label>Provider<select name="provider">${Object.entries(AI_PROVIDERS).map(([id, label]) => `<option value="${id}" ${saved?.provider === id ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label>API key<input name="key" type="password" required autocomplete="off" spellcheck="false" maxlength="300" placeholder="${saved ? `Saved: …${e(saved.key.slice(-4))}` : 'Paste your key'}"></label><div class="tidy-note">${I('Check', 16)}<span>Image models are paid: free Gemini keys can't make images. Expect about $0.04 per piece, billed by your provider; a spending cap on the key is a good idea. The key stays on this device and is sent only when a photo is made. AURA never stores it.</span></div><button class="button primary" type="submit">Save key ${I('Arrow', 16)}</button>${saved ? '<button class="button outline" type="button" data-action="ai-tidy-clear">Remove key</button>' : ''}</form>`);
  }
  if (S.modal === 'edit-profile') return sheet('form-modal', 'profile-title', `<h2 id="profile-title">Edit profile</h2><form class="form-stack" id="profile-form"><label>Display name<input name="username" required maxlength="40" value="${e(S.store.name)}"></label><label>Avatar photo<input type="file" name="avatar" accept="image/png,image/jpeg,image/webp"></label><button class="button primary" type="submit">Save profile ${I('Arrow', 16)}</button></form>${aiLine()}`);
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

function aiLine() {
  const saved = aiKey();
  return `<p class="ai-line">${sparkle()}<span>AI tidy photos: <strong>${saved ? `on (${AI_PROVIDERS[saved.provider]})` : 'off'}</strong></span><button type="button" class="link-button" data-modal="ai-tidy">${saved ? 'Change' : 'Set up'}</button></p>`;
}
