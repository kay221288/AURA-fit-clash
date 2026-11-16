import { S } from '../state.js';
import { e, I, sparkle, avatar, plural } from '../lib/ui.js';
import { entriesById } from './battle.js';

// Ranking order comes from the server (server/aura/matchmaking.py).
function leaderboardPage() {
  const themes = ['All themes', ...(S.store.leaderboardThemes || [])];
  const rows = entriesById(S.store.leaderboard).filter((entry) => S.filter === 'All themes' || entry.theme === S.filter);
  return `<div class="page"><div class="page-header"><div><h1>Leaderboard</h1><p>The most loved looks, ranked by the community.</p></div></div><div class="filter-pills leaderboard-filter">${themes.map((theme) => `<button class="${S.filter === theme ? 'chosen' : ''}" data-filter="${e(theme)}" aria-pressed="${S.filter === theme}">${e(theme)}</button>`).join('')}<span class="chip-ink" aria-hidden="true"></span></div><div class="leaderboard-list">${rows.map((entry, index) => { const ranked = entry.matches >= S.store.rankedMatches; const place = ranked ? rows.slice(0, index).filter((row) => row.matches >= S.store.rankedMatches).length : -1; const top = ranked && place < 3; return `<article class="leader-row deal ${top ? `podium-${place + 1}` : ''}" id="look-${e(entry.id)}" style="--i:${Math.min(index, 10)}"><button class="card-hit" data-modal="look" data-id="${e(entry.id)}" data-cursor="VIEW" aria-label="View ${e(entry.outfit)} by ${e(entry.name)}"></button><span class="rank-number ${top ? 'podium' : ''}">${ranked ? String(place + 1).padStart(2, '0') : '—'}</span><div class="leader-avatar" data-grow>${avatar(entry.image, entry.name)}</div><div class="leader-details"><strong>${e(entry.name)}</strong><small>${e(entry.outfit)} · ${e(entry.theme)}</small></div><div class="leader-stat"><strong>${ranked ? entry.elo : '—'}</strong><small>${ranked ? 'Rating' : `${plural(S.store.rankedMatches - entry.matches, 'match', 'matches')} to rank`}</small></div><span class="leader-crown" aria-hidden="true">${top ? sparkle() : ''}</span></article>`; }).join('') || `<div class="empty-state">${sparkle()}<strong>No looks ranked yet.</strong><span>Join a challenge to make the board.</span></div>`}</div><p class="threshold-note"><span class="info-icon">i</span> Leaderboard rank appears after an entry reaches ${S.store.rankedMatches} matches.</p></div>`;
}


function historyPage() {
  const votes = S.store.voteHistory || [];
  return `<div class="page"><div class="page-header"><div><h1>Vote history</h1><p>The looks you crowned in the last 7 days.</p></div><span class="rolling-badge">${I('Arrow', 16)} Rolling 7 days</span></div><div class="history-summary"><div><span class="stat-label">Votes cast</span><strong>${votes.length}</strong></div><div><span class="stat-label">Looks crowned</span><strong>${new Set(votes.map((vote) => vote.winnerId)).size}</strong></div><div><span class="stat-label">AURA level</span><strong>${S.store.level?.level || 1}<small> · ${S.store.level?.into || 0} / ${S.store.level?.cost || 30}</small></strong></div></div><div class="history-list">${votes.length ? votes.map((vote) => `<article class="history-row"><div class="leader-avatar">${avatar(vote.winnerImage, vote.winner)}</div><div class="history-winner"><strong>${e(vote.winner)}</strong><small>Beat ${e(vote.loser)}</small></div><span class="history-date">${new Date(vote.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><span class="winner-crown" aria-hidden="true">${sparkle()}</span>${vote.feedback ? `<span class="history-feedback">${e(vote.feedback)} critique</span>` : ''}</article>`).join('') : `<div class="empty-state">${sparkle()}<strong>Your next favorite is one vote away.</strong><span>Recent votes stay here for seven days.</span></div>`}</div></div>`;
}


export { leaderboardPage, historyPage };
