import { S, enterOpen } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';
import { entriesById } from './battle.js';
import { duelLocked } from './modals.js';
import { COPY } from './calibration.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';

const KIND = { duel: '1V1 CLASH', theme: 'WEEKLY THEME' };

// "04d : 18h : 31m : 45s" until an ISO time; app.js re-runs it every second on [data-ends].
function countdown(iso) {
  const left = Math.max(0, Math.floor((Date.parse(iso) - Date.now()) / 1000));
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(Math.floor(left / 86400))}d : ${pad(Math.floor(left / 3600) % 24)}h : ${pad(Math.floor(left / 60) % 60)}m : ${pad(left % 60)}s`;
}

const lobbyOf = (id) => (S.store.lobby || {})[id] || { canEnter: false, label: 'Enter a look' };

// Enter when entries are open; otherwise go judge (or watch) this challenge's duel. A fit still being checked blocks a second entry.
function lobbyButton(challenge, cls) {
  const lobby = lobbyOf(challenge.id);
  const job = (S.fitJobs || []).find((row) => row.challengeId === challenge.id && ['checking', 'entered'].includes(row.status));
  if (job?.status === 'checking') return `<button class="button ${cls}" disabled>Checking your fit…</button>`;
  const entered = lobby.entered || Boolean(job); // a passed check counts before the next refresh lands
  // Before Chapter I an open clash offers the locked card; watching and judging stay open.
  if (!enterOpen() && lobby.canEnter && !entered && !lobby.watch) return `<button class="button ${cls}" data-modal="locked-entry">${I('Lock', 15)} ${e(COPY.entryBadge)}</button>`;
  const action = lobby.canEnter && !entered && enterOpen() ? 'enter-challenge' : lobby.watch || entered ? 'watch-challenge' : '';
  const judgeOnly = !enterOpen() && lobby.canEnter && lobby.watch; // the server's label would offer an entry
  const label = entered ? 'Your look is in' : judgeOnly ? 'Vote in this battle' : lobby.label;
  return `<button class="button ${cls}" ${action ? `data-action="${action}" data-id="${e(challenge.id)}"` : 'disabled'}>${e(label)} ${I('Arrow', 15)}</button>`;
}

const firstPhoto = (entry) => (entry?.pieces || []).find((piece) => piece.image_url);

// The banner: this week's featured challenge, else the one with the most going on (voting first, then the most looks).
function arenaHero(open) {
  const live = open.find((row) => row.featured) || [...open].sort((a, b) => Number(b.live) - Number(a.live) || (b.entry_count || 0) - (a.entry_count || 0))[0];
  if (!live) return `<section class="arena-hero is-empty"><div class="arena-copy"><span class="arena-pill">COMMUNITY ARENA</span><h1>The runway is <em>quiet.</em></h1><p>${duelLocked() ? 'New themes open every week.' : 'Nothing open. Start a duel.'}</p><div class="arena-actions">${duelLocked() ? `<button class="button primary" data-modal="add-item">${I('Plus', 16)} Add a piece</button>` : `<button class="button primary" data-modal="new-challenge">${I('Plus', 16)} Create a duel</button>`}</div></div></section>`;
  const entered = (S.store.entries || []).filter((entry) => entry.challenge_id === live.id);
  const looks = entered.filter(firstPhoto).slice(0, 2);
  const subtitle = (live.title || '').toLowerCase() !== (live.theme || '').toLowerCase() ? live.theme : (live.type === 'duel' ? 'One-on-one clash' : 'Weekly theme');
  const ends = live.ends_at && Date.parse(live.ends_at) > Date.now();
  const card = (entry, side) => `<figure class="arena-look arena-look-${side}"><img src="${e(firstPhoto(entry).image_url)}" alt="" loading="lazy"><figcaption>Look ${e(entry.number)}</figcaption></figure>`;
  return `<section class="arena-hero"><div class="arena-copy">
    <div class="arena-pills"><span class="arena-pill">${KIND[live.type] || 'COMMUNITY CHALLENGE'}</span>${ends ? `<span class="arena-pill is-live"><i class="live-dot" aria-hidden="true"></i>ENDS IN <b data-ends="${e(live.ends_at)}">${countdown(live.ends_at)}</b></span>` : `<span class="arena-pill is-live"><i class="live-dot" aria-hidden="true"></i>${e(live.time)}</span>`}<span class="arena-stat">${e(live.entries)} · Win ${e(live.prize)}</span></div>
    <h1>${e(live.title)}<em>${e(subtitle)}</em></h1>
    <p>Only pieces you own. <strong>Judge the outfit, not the person.</strong></p>
    <div class="arena-actions">${lobbyButton(live, 'primary')}<button class="button arena-ghost" data-modal="challenge" data-id="${e(live.id)}">View challenge</button></div>
  </div>${looks.length === 2 ? `<div class="arena-looks" aria-hidden="true">${card(looks[0], 'a')}${card(looks[1], 'b')}<span class="arena-vs">VS</span></div>` : `<div class="arena-looks is-poster" aria-hidden="true"><span>${sparkle()}</span><strong>${e(live.theme)}</strong></div>`}</section>`;
}

// Runway champions: the three highest-rated ranked looks, #1 in the middle.
function championsSection() {
  const top = entriesById(S.store.leaderboard).filter((entry) => entry.matches >= S.store.rankedMatches).slice(0, 3);
  const head = `<div class="subsection-head lobby-title"><h2>Runway Champions</h2><button class="text-link" data-view="Leaderboard">FULL LEADERBOARD ${I('Arrow', 14)}</button></div>`;
  if (!top.length) return `${head}<div class="empty-state champions-empty">${closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' })}<strong>No champions yet.</strong><span>A look joins the podium after ${S.store.rankedMatches} matches. Vote in a clash to get them there.</span><button class="button primary" data-view="Battle">Judge clashes ${I('Arrow', 15)}</button></div>`;
  const BADGE = ['CHAMPION', 'RUNNER-UP', 'THIRD'];
  const card = (entry, index) => {
    // the mirror selfie voters judged; a piece photo only if the look has none
    const photo = entry.image ? { image_url: entry.image } : firstPhoto(entry);
    return `<article class="champion champion-${index + 1} deal" id="look-${e(entry.id)}" style="--i:${index}"><button class="card-hit" data-modal="look" data-id="${e(entry.id)}" data-cursor="VIEW" aria-label="Inspect ${e(entry.outfit)} by ${e(entry.name)}, number ${index + 1}, rating ${entry.elo}"></button>
      <span class="champion-badge">#${index + 1}${index === 0 ? ` ${sparkle()}` : ' ·'} ${BADGE[index]}</span>
      <p class="champion-elo"><b>${entry.elo.toLocaleString('en-US')}</b> RATING</p>
      <div class="champion-photo" data-grow>${photo ? `<img src="${e(photo.image_url)}" alt="" loading="lazy">` : `<span class="cover-poster"><strong>${e(entry.outfit)}</strong></span>`}<span class="champion-votes">${plural(entry.votes || 0, 'vote')}</span></div>
      <div class="champion-name"><h3>${e(entry.name)}</h3><span class="champion-theme">${e(entry.theme)}</span></div>
      <p class="champion-outfit">“${e(entry.outfit)}” · ${plural(entry.matches, 'match', 'matches')}</p>
      <span class="champion-cta" aria-hidden="true">${index === 0 ? 'Inspect champion look' : 'Inspect look'}</span></article>`;
  };
  return `${head}<div class="champions count-${top.length}">${top.map(card).join('')}</div>`;
}

// The AURA rank ladder, with the player's own rank lit.
function ranksPanel() {
  const ranks = S.store.ranks || []; if (!ranks.length) return '';
  const level = S.store.level?.level ?? 0;
  const win = (S.store.earn || []).find((row) => row.label === 'Win a clash');
  return `<aside class="tier-panel" aria-labelledby="tier-title"><div class="tier-head"><i aria-hidden="true"></i><h2 id="tier-title">AURA level</h2><span>YOU · LV ${level}</span></div><ol class="tier-list">${ranks.map((rank, index) => {
    const next = ranks[index + 1]; const reached = level >= rank.level; const yours = reached && (!next || level < next.level);
    return `<li class="tier ${yours ? 'is-you' : reached ? 'is-reached' : ''}" ${yours ? 'aria-current="true"' : ''}><i aria-hidden="true"></i><span><strong>${e(rank.name)}${yours ? ` ${sparkle()}` : ''}</strong><small>${yours ? 'Your rank' : reached ? 'Reached' : 'Not yet'}</small></span><b>LV ${rank.level}</b></li>`;
  }).join('')}</ol><p class="tier-note">Level up with AURA from votes, critiques and entries.${win ? ` A challenge win pays ${e(win.amount)}.` : ''}</p></aside>`;
}


// A challenge's cover is a collage of the looks entered so far, or a typographic poster before any arrive.
function challengeCover(challenge, size = 'card') {
  const photos = (S.store.entries || [])
    .filter((entry) => entry.challenge_id === challenge.id)
    .flatMap((entry) => entry.pieces || [])
    .filter((piece) => piece.image_url)
    .slice(0, 4);
  if (!photos.length) return `<div class="cover cover-poster cover-${size}" ${size === 'card' ? 'data-grow' : ''}><span aria-hidden="true">${sparkle()}</span><strong>${e(challenge.theme)}</strong></div>`;
  return `<div class="cover cover-collage collage-${photos.length} cover-${size}" ${size === 'card' ? 'data-grow' : ''}>${photos.map((piece) => `<img src="${e(piece.image_url)}" alt="${e(piece.name)}, ${e(piece.category || 'piece')}" loading="lazy">`).join('')}</div>`;
}

function challengeCard(challenge, index, hidden = false) {
  const lobby = lobbyOf(challenge.id); const looks = lobby.looks ?? 0;
  const waiting = lobby.canEnter && looks >= 1 && (lobby.needed ?? 0) >= 1 ? `<span class="waiting-tag">Waiting for a rival</span>` : '';
  return `<article class="challenge-card deal" id="challenge-${e(challenge.id)}" style="--i:${Math.min(index, 10)}" data-tilt ${hidden ? 'hidden' : ''}><button class="card-hit" data-modal="challenge" data-id="${e(challenge.id)}" data-cursor="VIEW" aria-label="View ${e(challenge.title)}"></button>${challengeCover(challenge)}<div class="challenge-detail"><span class="card-meta ${challenge.type === 'theme' ? 'is-theme' : ''}"><i class="live-dot" aria-hidden="true"></i>${e(challenge.theme)} · ${KIND[challenge.type] || 'COMMUNITY CHALLENGE'}</span><h3>${e(challenge.title)}</h3><div class="challenge-meta"><span>${I('Trophy', 15)} Win ${e(challenge.prize)}</span><span>${I('Profile', 15)} ${e(challenge.entries)}</span><span>${I('Arrow', 15)} ${e(challenge.time)}</span>${waiting}</div></div>${lobbyButton(challenge, 'outline')}</article>`;
}

function challengesPage() {
  const query = S.query.trim().toLowerCase();
  const open = S.store.challenges.filter((challenge) => challenge.status !== 'settled' && !lobbyOf(challenge.id).stalled);
  const themes = ['All themes', ...new Set(open.map((challenge) => challenge.theme).filter(Boolean))];
  const filter = themes.includes(S.filter) ? S.filter : 'All themes';
  const list = open.filter((challenge) => !query || `${challenge.title} ${challenge.theme}`.toLowerCase().includes(query));
  // Off-theme cards are hidden, not removed, so the filter can animate them out (see flip in motion.js).
  const shown = list.filter((challenge) => filter === 'All themes' || challenge.theme === filter).length;
  return `<div class="page explore-page">${arenaHero(open)}
  <div class="lobby-toolbar"><div class="filter-pills theme-tabs">${themes.map((theme) => `<button class="${filter === theme ? 'chosen' : ''}" data-filter="${e(theme)}" aria-pressed="${filter === theme}">${e(theme)}</button>`).join('')}<span class="chip-ink" aria-hidden="true"></span></div><label class="explore-search">${I('Search', 17)}<input id="explore-search" type="search" placeholder="Search challenges…" aria-label="Search challenges" value="${e(S.query)}"></label>${duelLocked() ? '' : `<button class="button primary" data-modal="new-challenge">${I('Plus', 16)} Create a duel</button>`}</div>
  <div class="lobby-layout"><section class="lobby-board" aria-labelledby="lobby-heading"><div class="lobby-board-head"><h2 id="lobby-heading">Open challenges</h2><span>${plural(shown, 'challenge')} to explore</span></div><div class="challenge-list">${list.map((challenge, index) => challengeCard(challenge, index, filter !== 'All themes' && challenge.theme !== filter)).join('')}${shown ? '' : `<div class="empty-state">${sparkle()}<strong>No open challenges match yet.</strong>${duelLocked() ? '<span>New challenges open every week.</span>' : `<span>Create a duel to get the community started.</span><button class="button primary" data-modal="new-challenge">Create a duel ${I('Arrow', 15)}</button>`}</div>`}</div></section></div>
  ${championsSection()}
  ${settledSection()}
  </div>`;
}

// Read-only detail: the cover grown large, the facts, and the looks entered so far.
function challengeSheetBody(challenge) {
  const looks = (S.store.entries || []).filter((entry) => entry.challenge_id === challenge.id);
  return `<div class="detail-photo grow-target">${challengeCover(challenge, 'sheet')}</div><div class="detail-body"><span class="detail-eyebrow">${e(challenge.theme)} · ${KIND[challenge.type] || 'COMMUNITY CHALLENGE'}</span><h2 id="challenge-title">${e(challenge.title)}</h2><dl class="detail-facts"><div><dt>Prize</dt><dd>${e(challenge.prize)}</dd></div><div><dt>Entries</dt><dd>${e(challenge.entries)}</dd></div><div><dt>Time</dt><dd>${e(challenge.time)}</dd></div></dl>${looks.length ? `<p class="detail-note">${plural(looks.length, 'look')} on the runway: ${looks.slice(0, 4).map((entry) => e(entry.name)).join(', ')}${looks.length > 4 ? '…' : ''}</p>` : '<p class="detail-note">No looks yet. Be the first on the runway.</p>'}${lobbyButton(challenge, 'primary')}</div>`;
}

// A settled battle: the winner's photo and, now that it's over, the pieces they wore.
function settledCard(row, iconSize = 21) {
  const pieces = (row.winnerPieces || []).map((piece) => `<li>${piece.image_url ? `<img src="${e(piece.image_url)}" alt="" loading="lazy" decoding="async">` : ''}<small>${e(piece.name)}</small></li>`).join('');
  return `<article class="settled-card"><div class="settled-icon">${row.winnerImage ? `<img src="${e(row.winnerImage)}" alt="" loading="lazy" decoding="async">` : I('Trophy', iconSize)}</div><div><strong>${e(row.challenge)}</strong><small>Winner: ${e(row.winner)}${row.winnerOutfit ? ` · ${e(row.winnerOutfit)}` : ''}</small>${pieces ? `<ul class="winner-pieces" aria-label="Winning outfit">${pieces}</ul>` : ''}</div></article>`;
}

function settledSection() {
  const results = S.store.settledResults || [];
  return results.length ? `<div class="subsection-head lobby-title"><h2>Recently settled</h2></div><div class="challenge-list">${results.slice(0, 3).map((row) => settledCard(row)).join('')}</div>` : '';
}


export { challengeCard, challengeSheetBody, challengesPage, countdown, lobbyOf, ranksPanel, settledCard, settledSection };
