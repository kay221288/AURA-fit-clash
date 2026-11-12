import { S } from '../state.js';
import { e, I, sparkle, avatar } from '../lib/ui.js';

function getMatchup() {
  const data = S.store;
  if (!data) return null;
  const entries = data.entries.filter((entry) => entry.user_id !== data.userId && (!entry.challenge_ends_at || new Date(entry.challenge_ends_at).getTime() > Date.now()));
  const pairs = [];
  for (let i = 0; i < entries.length; i += 1) for (let j = i + 1; j < entries.length; j += 1) {
    if (entries[i].challenge_id !== entries[j].challenge_id || entries[i].challenge_status !== 'voting') continue;
    const pairKey = [entries[i].id, entries[j].id].sort().join(':');
    if (data.votes.includes(pairKey) || (data.skippedPairs || []).includes(pairKey)) continue;
    pairs.push({ left: entries[i], right: entries[j], pairKey });
  }
  pairs.sort((a, b) => ((a.left.matches || 0) + (a.right.matches || 0)) - ((b.left.matches || 0) + (b.right.matches || 0))
    || Math.abs((a.left.elo || 1000) - (a.right.elo || 1000)) - Math.abs((b.left.elo || 1000) - (b.right.elo || 1000)));
  return pairs[0] || null;
}

function outfitBoard(entry, side) {
  const pieces = (entry.pieces || []).slice(0, 4);
  const place = pieces.length ? pieces.map((piece) => `<span class="board-piece">${piece.image_url ? `<img src="${e(piece.image_url)}" alt="">` : ''}<small>${e(piece.name)}</small></span>`).join('') : '<span class="board-neutral"><small>Look details</small></span>';
  return `<article class="duel-card duel-card-${side}" data-side="${side}" aria-label="${e(entry.name)} outfit"><div class="duel-image"><span class="look-number">${e(entry.number)}</span><span class="tag-chip">${e(entry.theme)}</span><div class="fit-board ${pieces.length ? `fit-${Math.min(4, pieces.length)}` : 'fit-neutral'}">${place}</div><div class="fit-board-label">AURA LOOK</div></div><div class="duel-card-foot"><span class="voter-avatar">${e((entry.name || '?')[0].toUpperCase())}</span><div><strong>${e(entry.name)}${entry.isOwn ? ' <em class="own-tag">you</em>' : ''}</strong><small>${e(entry.outfit)}</small></div><span class="elo-tag">${entry.matches >= 5 ? entry.elo : '—'}</span></div></article>`;
}


function battlePage() {
  const pair = getMatchup();
  const mine = (S.store.entries || []).filter((entry) => entry.user_id === S.store.userId);
  const own = pair ? null : mine[0] || null;
  const waitingCard = (name, entry) => ({ id: '', name, number: '#—', outfit: 'Waiting for a challenger', theme: entry?.theme || 'Community', pieces: [] });
  const left = pair?.left || (own ? { ...own, isOwn: true } : { id: '', name: 'Look one', number: '#—', outfit: 'Waiting for entries', theme: 'Community', pieces: [] });
  const right = pair?.right || (own ? waitingCard('Challenger', own) : { id: '', name: 'Look two', number: '#—', outfit: 'Waiting for entries', theme: 'Community', pieces: [] });
  const live = Boolean(pair);
  const showCards = live || Boolean(own);
  const crit = S.activeCritique;
  const top = [...S.store.entries].sort((a, b) => b.elo - a.elo).slice(0, 3);
  const taste = S.store.tasteMatch || { unlocked: false, votes: 0, match_percent: null };
  const next = Math.max(0, 20 - (taste.votes || 0));
  return `<div class="page battle-page"><section class="battle-heading"><div><h1><span>Fit Clash</span><em>Battle</em></h1><p>Swipe. Vote. <strong>Crown the best fit.</strong></p><i class="heading-swish"></i><span class="title-star">✦</span></div><div class="battle-top-meta"><span class="live-pill"><i></i> ${live ? 'LIVE NOW' : own ? 'YOUR ENTRY' : 'WAITING FOR ENTRIES'}</span><span>${sparkle()} Community vote</span></div></section>
    <div class="battle-layout"><section class="battle-zone"><div class="round-callout"><span class="callout-spark">✦</span><div><strong>Round ${Math.floor((S.store.voteHistory.length % 3) + 1)} / 3</strong><small>${live ? 'Fashion Battle is live now!' : own ? 'Your look is in the arena — the next entrant starts the duel. You cannot vote on your own.' : 'The next battle begins when a duel fills.'}</small></div></div>
      <div class="duel-stage ${live ? '' : 'waiting'}" data-drag="none">${showCards ? `<div class="ghost-card ghost-one"></div><div class="ghost-card ghost-two"></div>${outfitBoard(left, 'back')}${outfitBoard(right, 'front')}` : `<div class="ghost-card ghost-one"></div><div class="ghost-card ghost-two"></div>${outfitBoard(left, 'back')}${outfitBoard(right, 'front')}<div class="empty-battle-overlay"><strong>Your next matchup is warming up.</strong><span>Find an open duel in Explore.</span><button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 14)}</button></div>`}<div class="vs-burst"><i></i>VS</div><span class="vote-stamp vote-stamp-left">LOOK 01</span><span class="vote-stamp vote-stamp-right">LOOK 02</span></div>
<div class="vote-actions"><button class="vote-no" data-action="vote-left" aria-label="Vote for left outfit" ${live ? '' : 'disabled'}>${I('Close', 38)}</button><button class="vote-yes" data-action="vote-right" aria-label="Vote for right outfit" ${live ? '' : 'disabled'}>${sparkle()}</button></div>      <div class="swipe-instruction"><span></span>${sparkle()}<em>Swipe to choose</em>${sparkle()}<span></span></div><p class="swipe-subtitle"><span>Left swipe · Look 01</span><i></i><span>Right swipe · Look 02</span></p>
      ${crit ? `<div class="feedback-card glass-panel"><div><strong>Quick critique</strong><small>Leave a note for the look you voted for.</small></div><div class="critique-tags">${['Color', 'Fit', 'Theme'].map((tag) => `<button data-action="critique-tag" data-tag="${tag.toLowerCase()}" class="${crit.tags.includes(tag.toLowerCase()) ? 'selected' : ''}">${tag}</button>`).join('')}<button class="skip-feedback" data-action="critique-skip">Skip</button></div><textarea id="critique-text" rows="2" maxlength="300" placeholder="What made this look work? (optional)"></textarea><button class="button primary" data-action="save-critique">Send critique ${I('Arrow', 14)}</button></div>` : ''}
      <button class="critique-link" data-view="Vote History">Your votes &amp; winners ${I('Arrow', 14)}</button>
    </section><aside class="battle-side-rail"><div class="swipe-annotation"><strong>Swipe toward<br>the look you prefer.</strong><svg viewBox="0 0 110 70" aria-hidden="true"><path d="M105 5C89 47 56 63 9 54"/><path d="m21 42-13 12 17 5"/></svg></div><button class="top-picks-card" data-view="Leaderboard"><div class="top-picks-head">${sparkle()}<span>Top Picks</span><span class="top-pick-chevron">›</span></div><div class="top-pick-images">${top.length ? top.map((entry, index) => `<div class="top-pick-mini">${miniEntry(entry, index)}</div>`).join('') : '<div class="top-pick-mini neutral">✦</div><div class="top-pick-mini neutral">✦</div><div class="top-pick-mini neutral">✦</div>'}</div><div class="top-pick-foot">WEEKLY COMMUNITY PICKS ${I('Arrow', 14)}</div></button><div class="taste-card glass-panel">${I('Trophy', 26)}<div><p>Be the most stylish<br>and earn more AURA!</p><small>${!taste.unlocked ? `${next} votes to unlock Taste Match` : taste.match_percent == null ? 'Need 3+ crowd votes per pair' : `Taste Match ${taste.match_percent}%`}</small></div><div class="taste-progress"><span style="width:${Math.min(100, (taste.votes || 0) * 5)}%"></span></div></div></aside></div>
  </div>`;
}


function miniEntry(entry, index = 0) {
  return `<div class="mini-fit">${avatar(entry.image, entry.name)}</div><small>${e(entry.name)}</small>`;
}


export { getMatchup, outfitBoard, battlePage, miniEntry };
