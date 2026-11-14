import { S } from '../state.js';
import { e, I, sparkle, avatar } from '../lib/ui.js';

// The server ranks every votable pair (server/aura/matchmaking.py). Here we
// only take the first one this session hasn't voted on or skipped yet.
function getMatchup() {
  const data = S.store;
  if (!data) return null;
  const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
  const done = new Set([...(data.votes || []), ...(data.skippedPairs || [])]);
  for (const pair of data.matchups || []) {
    const left = byId.get(pair.left); const right = byId.get(pair.right);
    if (left && right && !done.has(pair.pairKey)) return { left, right, pairKey: pair.pairKey };
  }
  return null;
}

const entriesById = (ids = []) => {
  const byId = new Map((S.store.entries || []).map((entry) => [entry.id, entry]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
};

const TASTE_GOAL = 20;

function outfitBoard(entry, side) {
  const pieces = (entry.pieces || []).slice(0, 4);
  const place = pieces.length ? pieces.map((piece) => `<span class="board-piece">${piece.image_url ? `<img src="${e(piece.image_url)}" alt="" draggable="false">` : ''}<small>${e(piece.name)}</small></span>`).join('') : '<span class="board-neutral"><small>Look details</small></span>';
  return `<article class="duel-card duel-card-${side}" data-side="${side}" aria-label="${e(entry.name)}: ${e(entry.outfit)}"><div class="duel-image"><span class="look-number">${side === 'back' ? 'Look 01' : 'Look 02'}</span><span class="tag-chip">${e(entry.theme)}</span><div class="fit-board ${pieces.length ? `fit-${Math.min(4, pieces.length)}` : 'fit-neutral'}">${place}</div></div><div class="duel-card-foot"><span class="voter-avatar">${e((entry.name || '?')[0].toUpperCase())}</span><div><strong>${e(entry.name)}${entry.isOwn ? ' <em class="own-tag">you</em>' : ''}</strong><small>${e(entry.outfit)}</small></div><span class="elo-tag" title="${entry.matches >= 5 ? 'Elo rating' : 'Ranked after 5 matches'}">${entry.matches >= 5 ? entry.elo : 'New'}</span></div><span class="vote-stamp" aria-hidden="true">${sparkle()}Chosen</span></article>`;
}

// a face-down card: the deck waiting for a challenger
function blankCard(side, label) {
  return `<article class="duel-card duel-card-${side} is-blank" aria-hidden="true"><div class="card-back">${sparkle()}<span>AURA</span><small>${e(label)}</small></div></article>`;
}

function battlePage() {
  const pair = getMatchup();
  const own = pair ? null : (S.store.entries || []).find((entry) => entry.user_id === S.store.userId) || null;
  const live = Boolean(pair);
  const crit = S.activeCritique;
  const top = entriesById(S.store.topPicks);
  const taste = S.store.tasteMatch || { unlocked: false, votes: 0, match_percent: null };
  const votes = taste.votes || 0;
  const tasteFill = Math.min(100, (votes / TASTE_GOAL) * 100);
  const cast = (S.store.voteHistory || []).length;
  const pips = cast % 3;
  const status = live ? 'Live now' : own ? 'Your look is in' : 'Waiting for entries';
  const left = pair?.left || (own ? { ...own, isOwn: true } : null);
  const right = pair?.right || null;
  const cards = `${left ? outfitBoard(left, 'back') : blankCard('back', 'Look 01')}${right ? outfitBoard(right, 'front') : blankCard('front', own ? 'Awaiting a challenger' : 'Look 02')}`;
  const tasteLine = !taste.unlocked
    ? `<strong>${Math.max(0, TASTE_GOAL - votes)}</strong> votes to unlock Taste Match`
    : taste.match_percent == null ? 'Taste Match unlocks a score once pairs have 3+ crowd votes' : `Taste Match <strong>${taste.match_percent}%</strong>`;

  return `<div class="page battle-page"><header class="battle-heading"><div class="battle-title"><h1>Fit Clash <em>Battle</em></h1><p>Swipe toward the look you’d wear. <strong>Crown the best fit.</strong></p></div>
    <div class="battle-hud"><span class="live-pill ${live ? 'is-live' : ''}"><i></i>${status}</span><span class="round-meter" aria-label="Round ${pips + 1} of 3, ${pips} picks made"><span>Round ${pips + 1}<small> / 3</small></span><span class="round-pips">${[0, 1, 2].map((index) => `<i class="${index < pips ? 'on' : ''} ${index === pips - 1 && S.dealIn ? 'just' : ''}"></i>`).join('')}</span></span>${S.sessionPicks ? `<span class="pick-run" aria-label="${S.sessionPicks} picks this session">${sparkle()}<b>${S.sessionPicks}</b> picked</span>` : ''}</div></header>
    <div class="battle-layout"><section class="battle-zone" aria-label="Current matchup">
      <div class="duel-stage ${live ? '' : 'waiting'} ${S.dealIn ? 'deal-in' : ''}" data-drag="none">${cards}<div class="vs-burst" aria-hidden="true"><span>VS</span></div>${live ? '' : `<div class="stage-note">${own ? `<strong>Your look is in the arena.</strong><span>The duel opens when a challenger enters. You can’t vote on your own look.</span>` : `<strong>Your next matchup is warming up.</strong><span>Enter a look or take an open duel to start one.</span>`}<button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 14)}</button></div>`}</div>
      <div class="vote-actions"><button class="vote-pick vote-no" data-action="vote-left" aria-label="Vote for look 01${left ? `, ${e(left.name)}` : ''}" ${live ? '' : 'disabled'}><kbd aria-hidden="true">${I('Arrow', 16, 'flip')}</kbd><span>Look 01</span></button><span class="vote-or" aria-hidden="true">or swipe</span><button class="vote-pick vote-yes" data-action="vote-right" aria-label="Vote for look 02${right ? `, ${e(right.name)}` : ''}" ${live ? '' : 'disabled'}><span>Look 02</span><kbd aria-hidden="true">${I('Arrow', 16)}</kbd></button></div>
      ${crit ? `<div class="feedback-card"><div><strong>Why this look?</strong><small>A quick note for the look you chose. Optional.</small></div><div class="critique-tags">${['Color', 'Fit', 'Theme'].map((tag) => `<button data-action="critique-tag" data-tag="${tag.toLowerCase()}" aria-pressed="${crit.tags.includes(tag.toLowerCase())}" class="${crit.tags.includes(tag.toLowerCase()) ? 'selected' : ''}">${tag}</button>`).join('')}<button class="skip-feedback" data-action="critique-skip">Skip</button></div><textarea id="critique-text" rows="2" maxlength="300" placeholder="What made this look work?" aria-label="Critique note">${e(crit.body || '')}</textarea><button class="button primary" data-action="save-critique">Send critique ${I('Arrow', 14)}</button></div>` : ''}
    </section><aside class="battle-side-rail">
      <div class="taste-card ${S.dealIn ? 'bump' : ''}"><div class="taste-head">${I('Trophy', 20)}<strong>Taste Match</strong><span>${Math.min(votes, TASTE_GOAL)}<small> / ${TASTE_GOAL}</small></span></div><div class="taste-progress" role="progressbar" aria-label="Votes toward Taste Match" aria-valuemin="0" aria-valuemax="${TASTE_GOAL}" aria-valuenow="${Math.min(votes, TASTE_GOAL)}"><span style="width:${tasteFill}%"></span></div><p>${tasteLine}</p></div>
      <button class="top-picks-card" data-view="Leaderboard"><span class="top-picks-head">${sparkle()}<span>Top picks this week</span>${I('Arrow', 16)}</span><span class="top-pick-images">${top.length ? top.map((entry, index) => `<span class="top-pick-mini"><span class="mini-fit">${avatar(entry.image, entry.name)}</span><small>${String(index + 1).padStart(2, '0')} · ${e(entry.name)}</small></span>`).join('') : '<span class="top-pick-empty">The first winners land here.</span>'}</span></button>
      <button class="critique-link" data-view="Vote History">Your votes &amp; winners ${I('Arrow', 14)}</button>
    </aside></div>
  </div>`;
}

export { getMatchup, entriesById, outfitBoard, battlePage };
