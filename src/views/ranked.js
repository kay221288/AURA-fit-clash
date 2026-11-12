import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';
import { lookPhoto } from '../lib/media.js';

function leaderboardPage() {
  const themes = ['All themes', ...new Set(S.store.entries.map((entry) => entry.theme))];
  const rows = S.store.entries.filter((entry) => S.filter === 'All themes' || entry.theme === S.filter).sort((a, b) => b.elo - a.elo);
  return `<div class="page"><div class="page-header"><div><span class="eyebrow">THE STYLE RANKING</span><h1>Leaderboard</h1><p>The most loved looks, ranked by the community.</p></div></div><div class="filter-pills leaderboard-filter">${themes.map((theme) => `<button class="${S.filter === theme ? 'chosen' : ''}" data-filter="${e(theme)}">${e(theme)}</button>`).join('')}</div><div class="leaderboard-list">${rows.map((entry, index) => `<article class="leader-row"><span class="rank-number ${index < 3 ? 'podium' : ''}">${String(index + 1).padStart(2, '0')}</span><div class="leader-avatar"><img class="avatar-photo editorial" src="${e(entry.image || lookPhoto(index))}" alt="" loading="lazy"></div><div class="leader-details"><strong>${e(entry.name)}</strong><small>${e(entry.outfit)} · ${e(entry.theme)}</small></div><div class="leader-stat"><strong>${entry.matches >= 5 ? entry.elo : '—'}</strong><small>${entry.matches >= 5 ? 'ELO rating' : `${5 - entry.matches} matches to rank`}</small></div><span class="leader-crown">${index < 3 ? '✦' : ''}</span></article>`).join('') || `<div class="empty-state">${sparkle()}<strong>No looks ranked yet.</strong><span>Join a challenge to make the board.</span></div>`}</div><p class="threshold-note"><span class="info-icon">i</span> Leaderboard rank appears after an entry reaches 5 matches.</p></div>`;
}


function historyPage() {
  const votes = S.store.voteHistory || [];
  return `<div class="page"><div class="page-header"><div><span class="eyebrow">YOUR PERSONAL RECAP</span><h1>Vote history</h1><p>The looks you crowned in the last 7 days.</p></div><span class="rolling-badge">${I('Arrow', 16)} Rolling 7 days</span></div><div class="history-summary"><div><span class="eyebrow">VOTES CAST</span><strong>${votes.length}</strong></div><div><span class="eyebrow">LOOKS CROWNED</span><strong>${new Set(votes.map((vote) => vote.winnerId)).size}</strong></div><div><span class="eyebrow">AURA METER</span><strong>${S.store.aura || 0}<small> / 100</small></strong></div></div><div class="history-list">${votes.length ? votes.map((vote) => `<article class="history-row"><div class="leader-avatar"><img class="avatar-photo editorial" src="${e(vote.winnerImage || lookPhoto(vote.winnerId))}" alt="" loading="lazy"></div><div class="history-winner"><span class="eyebrow">YOUR WINNER</span><strong>${e(vote.winner)}</strong><small>Beat ${e(vote.loser)}</small></div><span class="history-date">${new Date(vote.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><span class="winner-crown">✦</span>${vote.feedback ? `<span class="history-feedback">${e(vote.feedback)} critique</span>` : ''}</article>`).join('') : `<div class="empty-state">${sparkle()}<strong>Your next favorite is one vote away.</strong><span>Recent votes stay here for seven days.</span></div>`}</div></div>`;
}


export { leaderboardPage, historyPage };
