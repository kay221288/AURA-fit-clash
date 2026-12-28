import { S } from '../state.js';
import { e, I, sparkle, avatar, levelOf, atTop } from '../lib/ui.js';
import { formatMonthDay, t, tNavLabel, tRule } from '../lib/i18n.js';
import { entriesById } from './battle.js';

const RIBBON_ICON = '<svg class="icon lb-standing-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="9" r="5.5"/><path d="m8.8 13.8-1.3 7.2 4.5-2.4 4.5 2.4-1.3-7.2"/></svg>';

function fmtRating(value) {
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
    <button class="card-hit" data-modal="look" data-id="${e(entry.id)}" data-cursor="VIEW" aria-label="${e(t('ranked.viewLookAria', "View {name}'s look", { name: entry.name }))}"></button>
    <span class="lb-medal is-rank-${rank}" aria-label="${e(t('ranked.rankAria', 'Rank {rank}', { rank }))}"><b>${num}</b></span>
    <div class="lb-arch">${avatar(entry.image, entry.name)}</div>
    <div class="lb-podium-info">
      <strong>${e(entry.name)}</strong>
      <div class="lb-podium-score">
        <b>${fmtRating(entry.elo)}</b>
        <span>${e(t('ranked.rating', 'Rating'))}</span>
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
  const youWord = t('ranked.you', 'You');
  const displayName = mine?.name || S.store?.name || S.user?.user_metadata?.display_name || youWord;
  const thumb = mine ? avatar(mine.image, displayName) : avatar(S.store?.avatarPath, displayName);
  const subtitle = mine ? '' : t('ranked.enterToRank', 'Enter a clash to rank');
  const progress = mine && mine.matches < rankedMatches
    ? `<span class="lb-progress-pill is-dark">${mine.matches}/${rankedMatches}</span>`
    : '';
  const rankText = myPlace ? `#${myPlace}` : t('ranked.unranked', 'Unranked');
  const ratingText = mine ? t('ranked.ratingValue', '{elo} Rating', { elo: fmtRating(mine.elo) }) : '';
  const youLabel = displayName && displayName.toLowerCase() !== 'you' && displayName !== youWord
    ? `${e(youWord)} · ${e(displayName)}`
    : e(youWord);

  return `<aside class="lb-standing" aria-label="${e(t('ranked.yourStanding', 'Your standing'))}">
    <div class="lb-standing-label">${RIBBON_ICON}<span>${e(t('ranked.yourStanding', 'Your Standing'))}</span></div>
    <div class="lb-standing-me">
      <div class="lb-standing-avatar">${thumb}</div>
      <div class="lb-standing-copy">
        <strong>${youLabel}</strong>
        ${subtitle ? `<small>${e(subtitle)}</small>` : ''}
      </div>
    </div>
    <div class="lb-standing-stats">
      <span class="lb-standing-rank">${e(rankText)}</span>
      ${ratingText ? `<span class="lb-standing-elo">${e(ratingText)}</span>` : ''}
      ${progress}
    </div>
    <button type="button" class="lb-standing-cta" data-view="Battle">${e(t('ranked.enterClash', 'Enter Clash'))} ${I('Arrow', 14)}</button>
  </aside>`;
}

function leaderboardPage() {
  const rankedMatches = S.store.rankedMatches || 5;
  const rows = entriesById(S.store.leaderboard);

  const rankedEntries = rows.filter((entry) => entry.matches >= rankedMatches);
  const top3 = rankedEntries.slice(0, 3);
  const top3Ids = new Set(top3.map((entry) => entry.id));
  const rankedRest = rankedEntries.filter((entry) => !top3Ids.has(entry.id));
  const unrankedRest = rows.filter((entry) => entry.matches < rankedMatches && !top3Ids.has(entry.id));
  const listRows = [...rankedRest, ...unrankedRest];

  const podiumOrder = [
    top3[1] ? { entry: top3[1], rank: 2 } : null,
    top3[0] ? { entry: top3[0], rank: 1 } : null,
    top3[2] ? { entry: top3[2], rank: 3 } : null,
  ].filter(Boolean);

  let nextRank = top3.length;
  const listHtml = listRows.map((entry) => {
    const ranked = entry.matches >= rankedMatches;
    if (ranked) nextRank += 1;
    const rankNum = ranked ? String(nextRank).padStart(2, '0') : '—';
    const rightCell = ranked
      ? `<div class="lb-row-stat"><div class="lb-row-elo"><strong>${fmtRating(entry.elo)}</strong><small>${e(t('ranked.rating', 'Rating'))}</small></div>${deltaHtml(entry)}</div>`
      : `<span class="lb-progress-pill">${e(t('ranked.matchesProgress', '{matches}/{needed} matches · {left} to rank', { matches: entry.matches, needed: rankedMatches, left: rankedMatches - entry.matches }))}</span>`;
    return `<article class="leader-row lb-row" id="look-${e(entry.id)}">
      <button class="card-hit" data-modal="look" data-id="${e(entry.id)}" data-cursor="VIEW" aria-label="${e(t('ranked.viewLookAria', "View {name}'s look", { name: entry.name }))}"></button>
      <span class="rank-number lb-row-rank">${rankNum}</span>
      <div class="leader-avatar lb-row-avatar" data-grow>${avatar(entry.image, entry.name)}</div>
      <div class="leader-details lb-row-details">
        <strong>${e(entry.name)}</strong>
      </div>
      ${rightCell}
    </article>`;
  }).join('');

  return `<div class="page leaderboard-page">
    <header class="lb-head">
      <button type="button" class="lb-back-btn" data-view="Battle" aria-label="${e(t('ranked.backToClash', 'Back to Clash'))}">← <span>${e(tNavLabel('Battle'))}</span></button>
      <div class="room-board lb-board"><h1>${e(t('ranked.leaderboard', 'Leaderboard'))}</h1></div>
      <span class="lb-head-spacer" aria-hidden="true"></span>
    </header>
    ${podiumOrder.length ? `<section class="lb-podium" aria-label="${e(t('ranked.topThreeAria', 'Top three looks'))}">${podiumOrder.map(({ entry, rank }) => podiumCard(entry, rank)).join('')}</section>` : ''}
    <section class="leaderboard-list lb-list" aria-label="${e(t('ranked.rankedLooksAria', 'Ranked looks'))}">
      ${listHtml || (!podiumOrder.length ? `<div class="empty-state">${sparkle()}<strong>${e(t('ranked.emptyTitle', 'No looks ranked yet.'))}</strong><span>${e(t('ranked.emptySub', 'Join a challenge to make the board.'))}</span></div>` : '')}
    </section>
    ${standingBar(rows, rankedMatches)}
  </div>`;
}

function historyPage() {
  const votes = S.store.voteHistory || [];
  const level = levelOf(S.store);
  return `<div class="page"><div class="page-header"><div><button type="button" class="text-link history-back" data-view="Profile">${e(t('ranked.backToMe', '← Back to Me'))}</button><h1>${e(t('ranked.voteHistory', 'Vote history'))}</h1><p>${e(t('ranked.voteHistorySub', 'The looks you crowned in the last 7 days.'))}</p></div><span class="rolling-badge">${e(t('ranked.rolling7', 'Rolling 7 days'))}</span></div><div class="history-summary"><div><span class="stat-label">${e(t('ranked.votesCast', 'Votes cast'))}</span><strong>${votes.length}</strong></div><div><span class="stat-label">${e(t('ranked.looksCrowned', 'Looks crowned'))}</span><strong>${new Set(votes.map((vote) => vote.winnerId)).size}</strong></div><div><span class="stat-label">${e(t('ranked.auraLevel', 'AURA level'))}</span><strong>${level.level}${atTop(level) ? '' : `<small> · ${level.into} / ${level.cost}</small>`}</strong></div></div><div class="history-list">${votes.length ? votes.map((vote) => `<article class="history-row"><div class="leader-avatar">${avatar(vote.winnerImage, vote.winner)}</div><div class="history-winner"><strong>${e(vote.winner)}</strong><small>${e(t('ranked.beat', 'Beat {loser}', { loser: vote.loser }))}</small></div><span class="history-date">${e(formatMonthDay(vote.date))}</span><span class="winner-crown" aria-hidden="true">${sparkle()}</span>${vote.feedback ? `<span class="history-feedback">${e(t('ranked.critiqueSuffix', '{tag} critique', { tag: tRule(vote.feedback) }))}</span>` : ''}</article>`).join('') : `<div class="empty-state">${sparkle()}<strong>${e(t('profile.historyEmptyTitle', 'Your next favorite is one vote away.'))}</strong><span>${e(t('ranked.historyEmptySub', 'Recent votes stay here for seven days.'))}</span><button class="button primary" data-view="Battle">${e(t('ranked.voteInClash', 'Vote in Clash'))} ${I('Arrow', 15)}</button></div>`}</div></div>`;
}

export { leaderboardPage, historyPage };
