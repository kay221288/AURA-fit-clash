import { S } from '../state.js';
import { e, I, sparkle, avatar } from '../lib/ui.js';
import { entriesById } from './battle.js';

const RIBBON_ICON = '<svg class="icon lb-standing-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="9" r="5.5"/><path d="m8.8 13.8-1.3 7.2 4.5-2.4 4.5 2.4-1.3-7.2"/></svg>';

function fmtElo(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '—';
}

function deltaHtml(entry) {
  const raw = entry?.elo_delta ?? entry?.delta;
  const n = Number(raw);
  if (!Number.isFinite(n) || n === 0) return '';
  const up = n > 0;
  return `<span class="lb-delta ${up ? 'is-up' : 'is-down'}">${up ? '▲' : '▼'} ${up ? `+${n}` : n}</span>`;
}

function podiumCard(entry, rank) {
  const num = String(rank).padStart(2, '0');
  return `<article class="lb-podium-card is-rank-${rank}" id="look-${e(entry.id)}">
    <button class="card-hit" data-modal="look" data-id="${e(entry.id)}" data-cursor="VIEW" aria-label="View ${e(entry.outfit)} by ${e(entry.name)}"></button>
    <span class="lb-medal is-rank-${rank}" aria-label="Rank ${rank}"><b>${num}</b></span>
    <div class="lb-arch">${avatar(entry.image, entry.name)}</div>
    <div class="lb-podium-info">
      <strong>${e(entry.name)}</strong>
      <small>${e(entry.outfit)} · ${e(entry.theme)}</small>
      <div class="lb-podium-score">
        <b>${fmtElo(entry.elo)}</b>
        <span>ELO</span>
        ${deltaHtml(entry)}
      </div>
    </div>
  </article>`;
}

function standingBar(allRows, rankedMatches) {
  const uid = S.user?.id;
  const myIndex = uid ? allRows.findIndex((row) => row.user_id === uid) : -1;
  const mine = myIndex >= 0 ? allRows[myIndex] : null;
  const rankedRows = allRows.filter((row) => row.matches >= rankedMatches);
  const myPlace = mine && mine.matches >= rankedMatches ? rankedRows.findIndex((row) => row.id === mine.id) + 1 : 0;
  const profile = S.store?.profile || {};
  const displayName = mine?.name || profile.display_name || S.user?.user_metadata?.display_name || 'You';
  const thumb = mine ? avatar(mine.image, displayName) : avatar(profile.avatar_url, displayName);
  const subtitle = mine ? `${mine.outfit} · ${mine.theme}` : 'Enter a clash to claim your rank';
  const progress = mine && mine.matches < rankedMatches
    ? `<span class="lb-progress-pill is-dark">${mine.matches}/${rankedMatches} matches · ${rankedMatches - mine.matches} to rank</span>`
    : '';
  const rankText = myPlace ? `Rank #${myPlace}` : mine ? 'Unranked' : 'Not ranked';
  const eloText = mine ? `${fmtElo(mine.elo)} ELO` : '';

  const youLabel = displayName && displayName.toLowerCase() !== 'you' ? `You (${e(displayName)})` : 'You';

  return `<aside class="lb-standing" aria-label="Your standing">
    <div class="lb-standing-label">${RIBBON_ICON}<span>Your Standing</span></div>
    <div class="lb-standing-me">
      <div class="lb-standing-avatar">${thumb}</div>
      <div class="lb-standing-copy">
        <strong>${youLabel}</strong>
        <small>${e(subtitle)}</small>
      </div>
    </div>
    <div class="lb-standing-stats">
      <span class="lb-standing-rank">${e(rankText)}</span>
      ${eloText ? `<span class="lb-standing-elo">${e(eloText)}</span>` : ''}
      ${progress}
    </div>
    <button type="button" class="lb-standing-cta" data-view="Battle">Challenge Rival ${I('Arrow', 15)}</button>
  </aside>`;
}

// Ranking order comes from the server (server/aura/matchmaking.py).
function leaderboardPage() {
  const themes = ['All themes', ...(S.store.leaderboardThemes || [])];
  const rankedMatches = S.store.rankedMatches || 5;
  const rows = entriesById(S.store.leaderboard).filter((entry) => S.filter === 'All themes' || entry.theme === S.filter);

  const rankedEntries = rows.filter((entry) => entry.matches >= rankedMatches);
  const top3 = rankedEntries.slice(0, 3);
  const top3Ids = new Set(top3.map((entry) => entry.id));
  const rankedRest = rankedEntries.filter((entry) => !top3Ids.has(entry.id));
  const unrankedRest = rows.filter((entry) => entry.matches < rankedMatches && !top3Ids.has(entry.id));
  const listRows = [...rankedRest, ...unrankedRest];

  // Visual podium order: #02 left, #01 center elevated, #03 right
  const podiumOrder = [
    top3[1] ? { entry: top3[1], rank: 2 } : null,
    top3[0] ? { entry: top3[0], rank: 1 } : null,
    top3[2] ? { entry: top3[2], rank: 3 } : null,
  ].filter(Boolean);

  let nextRank = top3.length;
  const listHtml = listRows.map((entry, index) => {
    const ranked = entry.matches >= rankedMatches;
    if (ranked) nextRank += 1;
    const rankNum = ranked ? String(nextRank).padStart(2, '0') : '—';
    const rightCell = ranked
      ? `<div class="lb-row-stat"><div class="lb-row-elo"><strong>${fmtElo(entry.elo)}</strong><small>ELO</small></div>${deltaHtml(entry)}</div>`
      : `<span class="lb-progress-pill">${entry.matches}/${rankedMatches} matches · ${rankedMatches - entry.matches} to rank</span>`;
    return `<article class="leader-row lb-row" id="look-${e(entry.id)}">
      <button class="card-hit" data-modal="look" data-id="${e(entry.id)}" data-cursor="VIEW" aria-label="View ${e(entry.outfit)} by ${e(entry.name)}"></button>
      <span class="rank-number lb-row-rank">${rankNum}</span>
      <div class="leader-avatar lb-row-avatar" data-grow>${avatar(entry.image, entry.name)}</div>
      <div class="leader-details lb-row-details">
        <strong>${e(entry.name)}</strong>
        <small>${e(entry.outfit)} · ${e(entry.theme)}</small>
      </div>
      ${rightCell}
    </article>`;
  }).join('');

  return `<div class="page leaderboard-page">
    <header class="lb-head">
      <h1 class="lb-title">Leaderboard</h1>
    </header>
    <div class="filter-pills leaderboard-filter lb-filters">${themes.map((theme) => `<button class="${S.filter === theme ? 'chosen' : ''}" data-filter="${e(theme)}" aria-pressed="${S.filter === theme}">${e(theme)}</button>`).join('')}<span class="chip-ink" aria-hidden="true"></span></div>
    ${podiumOrder.length ? `<section class="lb-podium" aria-label="Top three looks">${podiumOrder.map(({ entry, rank }) => podiumCard(entry, rank)).join('')}</section>` : ''}
    <section class="leaderboard-list lb-list" aria-label="Ranked looks">
      ${listHtml || (!podiumOrder.length ? `<div class="empty-state">${sparkle()}<strong>No looks ranked yet.</strong><span>Join a challenge to make the board.</span></div>` : '')}
    </section>
    ${standingBar(rows, rankedMatches)}
  </div>`;
}


function historyPage() {
  const votes = S.store.voteHistory || [];
  return `<div class="page"><div class="page-header"><div><button type="button" class="text-link history-back" data-view="Profile">← Back to Me</button><h1>Vote history</h1><p>The looks you crowned in the last 7 days.</p></div><span class="rolling-badge">Rolling 7 days</span></div><div class="history-summary"><div><span class="stat-label">Votes cast</span><strong>${votes.length}</strong></div><div><span class="stat-label">Looks crowned</span><strong>${new Set(votes.map((vote) => vote.winnerId)).size}</strong></div><div><span class="stat-label">AURA level</span><strong>${S.store.level?.level || 1}<small> · ${S.store.level?.into || 0} / ${S.store.level?.cost || 30}</small></strong></div></div><div class="history-list">${votes.length ? votes.map((vote) => `<article class="history-row"><div class="leader-avatar">${avatar(vote.winnerImage, vote.winner)}</div><div class="history-winner"><strong>${e(vote.winner)}</strong><small>Beat ${e(vote.loser)}</small></div><span class="history-date">${new Date(vote.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><span class="winner-crown" aria-hidden="true">${sparkle()}</span>${vote.feedback ? `<span class="history-feedback">${e(vote.feedback)} critique</span>` : ''}</article>`).join('') : `<div class="empty-state">${sparkle()}<strong>Your next favorite is one vote away.</strong><span>Recent votes stay here for seven days.</span><button type="button" class="button primary" data-view="Battle">Vote in Clash ${I('Arrow', 15)}</button></div>`}</div></div>`;
}


export { leaderboardPage, historyPage };
