import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';
import { challengeSheetBody } from './challenges.js';

const sheet = (kind, labelId, body) => `<div class="modal-backdrop" data-action="close-modal"><section class="${kind}" data-stop role="dialog" aria-modal="true" aria-labelledby="${labelId}"><button class="modal-close" data-action="close-modal" aria-label="Close">${I('Close')}</button>${body}</section></div>`;

// a foil ring that fills from `from` to `to` (0–100) when the sheet opens
// `shown` is the number in the middle when it differs from the fill (a level).
const ring = (from, to, label, suffix = '', shown = to, shownFrom = from) => `<div class="reward-ring" style="--from:${from};--to:${to}" role="img" aria-label="${e(label)}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"/><circle class="ring-fill" cx="60" cy="60" r="52" pathLength="100"/></svg><strong data-tween="${shown}" data-from="${shownFrom}">${shown}</strong><small>${suffix}</small></div>`;

function renderModal() {
  if (S.modal === 'reward' && S.reward) {
    const { from, to, gain, won, levelUp, level, sources = [] } = S.reward;
    const title = won ? 'Challenge won.' : `Level ${level.level}.`;
    const line = won
      ? `The community crowned your look.${levelUp ? ` You reached level ${level.level}: ${level.rank}.` : ''}`
      : `You’re a ${level.rank} now. ${level.cost - level.into} AURA to level ${level.level + 1}.`;
    return sheet('summary-modal reward-modal', 'reward-title', `${ring(from, to, `Level ${level.level}, ${level.into} of ${level.cost} AURA`, 'Level', level.level, levelUp ? level.level - 1 : level.level)}<h2 id="reward-title">${e(title)}</h2><p class="reward-gain">${sparkle()} +${e(gain)} AURA</p>${sources.length ? `<p class="reward-sources">${sources.map((source) => e(source)).join(' · ')}</p>` : ''}<p>${e(line)}</p><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button>`);
  }
  if (S.modal === 'taste') {
    const pct = S.store.tasteMatch.match_percent;
    const votes = S.store.tasteMatch.votes || 20;
    return sheet('summary-modal reward-modal', 'taste-title', `${pct == null ? `<div class="reward-ring is-locked" role="img" aria-label="Taste Match unlocked">${sparkle()}</div>` : ring(0, pct, `Taste Match ${pct}%`, '%')}<h2 id="taste-title">${plural(votes, 'vote')}. Taste Match unlocked.</h2><p>${pct == null ? 'Your score appears once the pairs you voted on have at least three crowd votes each.' : 'That’s how often your picks agree with the crowd on pairs with three or more votes.'}</p><button class="button primary" data-action="close-modal">Back to the battle ${I('Arrow', 16)}</button>`);
  }
  if (S.modal === 'sign-out') return sheet('form-modal confirm-modal', 'signout-title', `<h2 id="signout-title">Sign out of AURA?</h2><p class="modal-intro">Your wardrobe, looks and AURA stay saved to your account.</p><div class="confirm-actions"><button class="button outline" data-action="close-modal" autofocus>Stay signed in</button><button class="button primary" data-action="sign-out">Sign out</button></div>`);
  if (S.modal === 'challenge') {
    const challenge = (S.store.challenges || []).find((row) => row.id === S.sheetId);
    return sheet('detail-sheet', 'challenge-title', challenge ? challengeSheetBody(challenge) : '<div class="detail-body"><h2 id="challenge-title">That challenge has closed.</h2></div>');
  }
  if (S.modal === 'look') {
    const look = (S.store.entries || []).find((entry) => entry.id === S.sheetId);
    if (!look) return sheet('detail-sheet', 'look-title', '<div class="detail-body"><h2 id="look-title">That look is no longer on the runway.</h2></div>');
    const pieces = (look.pieces || []).slice(0, 4);
    return sheet('detail-sheet', 'look-title', `<div class="detail-photo grow-target"><div class="cover cover-collage collage-${Math.max(1, pieces.filter((piece) => piece.image_url).length)} cover-sheet">${pieces.filter((piece) => piece.image_url).map((piece) => `<img src="${e(piece.image_url)}" alt="${e(piece.name)}, ${e(piece.category || 'piece')}">`).join('') || `<span class="cover-poster"><strong>${e(look.outfit)}</strong></span>`}</div></div><div class="detail-body"><span class="detail-eyebrow">${e(look.theme)}</span><h2 id="look-title">${e(look.outfit)}</h2><dl class="detail-facts"><div><dt>Styled by</dt><dd>${e(look.name)}</dd></div><div><dt>Rating</dt><dd>${look.matches >= 5 ? `${look.elo} Elo` : `${plural(5 - look.matches, 'match', 'matches')} to rank`}</dd></div><div><dt>Pieces</dt><dd>${pieces.map((piece) => e(piece.name)).join(', ') || '—'}</dd></div></dl></div>`);
  }
  if (S.modal === 'piece') {
    const item = S.store.wardrobe.find((piece) => piece.id === S.sheetId);
    if (!item) return sheet('detail-sheet', 'piece-title', `<div class="detail-body"><h2 id="piece-title">That piece is no longer in your wardrobe.</h2></div>`);
    return sheet('detail-sheet', 'piece-title', `<div class="detail-photo grow-target ${e(item.icon)}">${item.image_url ? `<img src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}">` : ''}</div><div class="detail-body"><span class="detail-eyebrow">${e(item.category)}</span><h2 id="piece-title">${e(item.name)}</h2><dl class="detail-facts"><div><dt>Color</dt><dd>${e(item.color || 'Not set')}</dd></div><div><dt>Worn in</dt><dd>${plural(item.count || 0, 'look')}</dd></div></dl><button class="button primary" data-view="Outfit Builder">Style it in a look ${I('Arrow', 15)}</button></div>`);
  }
  if (S.modal === 'add-item') return sheet('form-modal', 'add-item-title', `<h2 id="add-item-title">Add to your wardrobe</h2><form class="form-stack" id="add-item-form"><label>Piece name<input name="name" required maxlength="80" placeholder="e.g. Vintage leather jacket"></label><div class="form-row"><label>Category<select name="category" required>${['top', 'bottom', 'dress', 'shoes', 'outerwear', 'accessory'].map((x) => `<option value="${x}" ${S.sheetId === x ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select></label><label>Color<input name="color" maxlength="50" placeholder="e.g. Burgundy"></label></div><label class="file-field">Item photo (optional)<input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label><div class="tidy-note">${sparkle()}<span><strong>Tidy Check</strong> looks at your photo. If it's messy, AURA swaps in the closest clean catalog image of the same piece. Photos are checked by Google Gemini.</span></div><button class="button primary" type="submit">Save piece ${I('Arrow', 16)}</button></form>`);
  if (S.modal === 'new-challenge') return sheet('form-modal', 'new-challenge-title', `<h2 id="new-challenge-title">Create a 1v1 duel</h2><form class="form-stack" id="new-challenge-form"><label>Challenge name<input name="title" required maxlength="80" placeholder="e.g. Denim after dark"></label><label>Theme<select name="theme"><option>Night out</option><option>Street style</option><option>Everyday</option><option>Color story</option></select></label><div class="tidy-note">${I('Trophy', 16)}<span>The duel locks after two outfits join, then moves to voting.</span></div><button class="button primary" type="submit">Create challenge ${I('Arrow', 16)}</button></form>`);
  if (S.modal === 'enter-challenge') {
    const challenge = S.store.challenges.find((row) => row.id === S.challengeId);
    return sheet('form-modal entry-modal', 'entry-title', `<h2 id="entry-title">Style your entry</h2><p class="modal-intro">${challenge ? `For <strong>${e(challenge.title)}</strong>${challenge.theme ? ` · ${e(challenge.theme)}` : ''}. ` : ''}Pick clothes from your wardrobe, or enter a look you already saved.</p><form class="form-stack" id="enter-challenge-form">${S.store.outfits.length ? `<label>Saved outfit (optional)<select name="outfit_id"><option value="">Choose pieces below instead</option>${S.store.outfits.map((outfit) => `<option value="${e(outfit.id)}">${e(outfit.name)}</option>`).join('')}</select></label>` : ''}<div class="entry-piece-header"><strong>Your wardrobe</strong><span>${plural(S.store.wardrobe.length, 'piece')}</span></div><div class="entry-piece-picker">${S.store.wardrobe.map((item) => `<label class="entry-piece"><input type="checkbox" name="item_ids" value="${e(item.id)}"><span class="entry-piece-image">${item.image_url ? `<img src="${e(item.image_url)}" alt="">` : ''}</span><span><strong>${e(item.name)}</strong><small>${e(item.category)}</small></span></label>`).join('') || `<div class="empty-inline">Add clothes to your wardrobe before entering a challenge.</div>`}</div><label>Look name<input name="outfit_name" maxlength="60" placeholder="e.g. Night out in burgundy"></label><label class="file-field">Photo of you wearing it<input type="file" name="worn_photo" required accept="image/png,image/jpeg,image/webp"></label><div class="tidy-note">${I('Check', 16)}<span>AURA compares your photo with the pieces you picked. Wearing clothes that aren't in this look gets the entry turned back. Your photo stays private; voters see your wardrobe pieces. Photos are checked by Google Gemini.</span></div><button class="button primary" type="submit" ${S.store.wardrobe.length || S.store.outfits.length ? '' : 'disabled'}>Enter this look ${I('Arrow', 16)}</button></form>`);
  }
  if (S.modal === 'edit-profile') return sheet('form-modal', 'profile-title', `<h2 id="profile-title">Edit profile</h2><form class="form-stack" id="profile-form"><label>Display name<input name="username" required maxlength="40" value="${e(S.store.name)}"></label><label>Avatar photo<input type="file" name="avatar" accept="image/png,image/jpeg,image/webp"></label><button class="button primary" type="submit">Save profile ${I('Arrow', 16)}</button></form>`);
  return '';
}


export { renderModal };
