import { lockedSceneHere, S } from '../state.js';
import { e, I, avatar, sparkle, plural, levelOf, atTop } from '../lib/ui.js';
import { settledCard } from './challenges.js';
import { weekButtons } from './school.js';
import { keptToday } from '../lib/seal.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';

const TABS = ['Vote history', 'My looks'];
const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function when(ms) {
  const days = Math.round((ms - Date.now()) / 86400000);
  if (days !== 0) return ago.format(days, 'day');
  const hours = Math.round((ms - Date.now()) / 3600000);
  return hours ? ago.format(hours, 'hour') : 'just now';
}
const firstPhoto = (pieces) => (pieces || []).find((piece) => piece.image_url)?.image_url || '';
const initial = (name) => `<span class="duel-initial" aria-hidden="true">${e((name || 'A').trim().slice(0, 1).toUpperCase())}</span>`;

function profilePage() {
  const level = levelOf(S.store);
  const earn = (S.store.earn || []).filter((row) => !/taste match/i.test(row.label));
  const votes = S.store.voteHistory || [];
  const mine = (S.store.entries || []).filter((entry) => entry.user_id === S.store.userId);
  const tab = TABS.includes(S.filter) ? S.filter : TABS[0];
  const badges = S.store.judge ? `<ul class="badges" aria-label="Badges"><li class="judge-badge">${I('Crown', 15)} Judge</li></ul>` : '';
  return `<div class="page profile-page">
  <section class="name-board rise" style="--i:0">
    <div class="name-avatar">${avatar(S.store.avatarPath, S.store.name)}</div>
    <div class="name-who"><div class="name-row"><h1>${e(S.store.name || 'AURA member')}</h1><span class="name-rank">${I('Trophy', 14)} ${e(level.rank)} · Level ${level.level}</span></div><p class="name-quote">“Style is an attitude. Judge the outfit, not the person.”</p>${badges}</div>
    <button class="button name-edit" data-modal="edit-profile">Edit profile</button>
  </section>
  <div class="me-rail">${meCards(level, mine)}</div><p class="sr-only" id="flip-status" role="status"></p>
  ${styleDiary()}
  <div class="filter-pills profile-tabs" role="group" aria-label="Profile sections">${TABS.map((name) => `<button class="${tab === name ? 'chosen' : ''}" data-filter="${name}" aria-pressed="${tab === name}">${name === TABS[0] ? I('Arrow', 15) : I('Trophy', 15)} ${name === TABS[0] ? '7-day vote history' : 'My looks &amp; results'}</button>`).join('')}<span class="chip-ink" aria-hidden="true"></span></div>
  ${tab === TABS[0] ? historyPanel(votes) : looksPanel(mine)}
  ${earn.length ? `<div class="subsection-head profile-subhead"><h2>How to earn AURA</h2></div><ul class="earn-list">${earn.map((row) => `<li><strong>${e(row.amount)}</strong><span>${e(row.label)}<small>${e(row.note)}</small></span></li>`).join('')}</ul>` : ''}
  <div class="profile-signout"><button class="link-button" data-modal="how-to">${I('Help', 15)} How to play</button><button class="link-button" data-modal="ranks">${sparkle()} AURA levels</button><button class="button outline" data-modal="sign-out">${I('Profile', 16)} Sign out</button><button class="link-button erase-link" data-modal="erase-account">Erase account</button></div></div>`;
}

// The three cards that hang from the rail. A click turns one over to what it means (the texts follow
// aura/rules.py and the SQL behind it).
const EXPLAIN = {
  aura: 'Your lifetime AURA from lessons, mirror fits, votes, entries and wins. It is never spent. The bar fills toward your next level.',
  streak: 'A new lesson, a passed exam or a mirror fit keeps the day and pays 5 AURA × your streak day, up to 35. Miss a whole day (UTC) and it drops to 0.',
  rating: 'The highest rating among your looks. Each starts at 1000 and a won vote takes points from the other look, more when the other look is rated higher. Ranked after 5 matches.',
};
const flipped = new Set();
// Phones hang two cards from the rail and lay the streak panel under them (phone.css), so it comes last.
const meCards = (level, mine) => (lockedSceneHere() ? [meterCard(level), eloCard(mine), streakCard()] : [meterCard(level), streakCard(), eloCard(mine)]).join('');
const face = (side, title, body, hidden, label) => `<div class="face face-${side}"${hidden ? ' inert' : ''}><button type="button" class="card-hit" data-action="flip-card" aria-label="${label}"></button><h2>${title}</h2>${body}</div>`;
function statCard(key, title, body) {
  const over = flipped.has(key);
  return `<article class="stat-card${over ? ' is-flipped' : ''}" data-card="${key}"><div class="flip">${face('front', title, body, over, `${title}: what it means`)}${face('back', title, `<p class="face-text">${EXPLAIN[key]}</p>`, !over, `${title}: turn back`)}</div></article>`;
}

// Turns a card in place: a full render would restart the count-ups.
function flipCard(card, over = !card.classList.contains('is-flipped')) {
  const key = card.dataset.card; const side = over ? 'back' : 'front';
  if (over) flipped.add(key); else flipped.delete(key);
  card.classList.toggle('is-flipped', over);
  for (const each of card.querySelectorAll('.face')) each.inert = !each.classList.contains(`face-${side}`);
  card.querySelector(`.face-${side} .card-hit`).focus({ preventScroll: true });
  const status = document.getElementById('flip-status');
  if (status) status.textContent = over ? EXPLAIN[key] : `${card.querySelector('h2').textContent}: front`;
}

// Escape turns the card in hand back, or else every card that is showing its back. True if one turned.
function unflipCards() {
  const turned = [...document.querySelectorAll('.stat-card.is-flipped')];
  const held = turned.find((card) => card.contains(document.activeElement));
  for (const card of held ? [held] : turned) flipCard(card, false);
  return turned.length > 0;
}

// Your strongest entry: its rating, and where it sits on the board.
function eloCard(mine) {
  const best = [...mine].sort((a, b) => b.elo - a.elo)[0];
  if (!best) return statCard('rating', 'Best Look Rating', `<strong class="stat-big" aria-hidden="true">—</strong><p>No rated looks yet</p><button class="button outline" data-view="Battle">Rate my first look</button>`);
  const place = (S.store.leaderboard || []).indexOf(best.id) + 1;
  const ranked = best.matches >= S.store.rankedMatches && place > 0;
  return statCard('rating', 'Best Look Rating', `<strong class="stat-big"><span data-countup="${best.elo}">${best.elo}</span></strong><p>${e(best.outfit)}</p><span class="stat-chip">${ranked ? `#${place} on the board` : `${Math.max(0, S.store.rankedMatches - best.matches)} matches to rank`}</span>`);
}

function meterCard(level) {
  const top = atTop(level);
  const fill = top ? 1 : Math.min(1, level.into / Math.max(1, level.cost));
  const points = S.store.auraPoints || 0;
  return statCard('aura', 'AURA Meter', `<strong class="stat-big">${top ? `<span data-countup="${points}">${points}</span>` : `<span data-countup="${level.into}">${level.into}</span><small> / ${level.cost}</small>`}</strong><div class="meter-track" role="progressbar" aria-label="${top ? 'Top level' : `AURA toward level ${level.level + 1}`}" aria-valuemin="0" aria-valuemax="${top ? 1 : level.cost}" aria-valuenow="${top ? 1 : level.into}"><i style="--fill:${fill.toFixed(3)}"></i></div><p>${points} AURA in total</p>`);
}

function streakCard() {
  const streak = S.store.streak || 0; const today = S.store.today || {};
  const keep = keptToday() ? `<span class="stat-chip">Kept today · +${today.streakReward || 0} AURA</span>` : `<button class="button outline" data-modal="daily-fit">${I('Plus', 14)} Today’s fit</button>`;
  return statCard('streak', 'Daily Streak', `<span class="stat-chip">${I('Flame', 14)} Day <span data-countup="${streak}">${streak}</span></span>${weekButtons(streak)}${keep}`);
}

// Then vs Now: the first diary photo beside the latest, once a player has passed an exam.
// The self-check (what you'd fix in today's fit, in the rule tags) stays in this browser.
const shortDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const SELF_TAGS = ['Color', 'Proportion', 'Silhouette', 'Fit', 'Occasion'];
function readSelfCheck(id) { try { return JSON.parse(localStorage.getItem(`aura-selfcheck:${id}`) || '[]'); } catch { return []; } }
function thenVsNow(photos) {
  if (!S.store.judge || photos.length < 2) return '';
  const now = photos[0]; const then = photos[photos.length - 1];
  const checked = readSelfCheck(now.image.split('?')[0]);
  return `<section class="then-now" aria-labelledby="then-now-title"><h2 id="then-now-title">Then <em>vs</em> Now</h2><div class="then-now-pair"><figure><img src="${e(then.image)}" alt="Your first diary fit" loading="lazy"><figcaption>${e(shortDay(then.date))}</figcaption></figure><span aria-hidden="true">${sparkle()}</span><figure><img src="${e(now.image)}" alt="Your latest diary fit" loading="lazy"><figcaption>${e(shortDay(now.date))}</figcaption></figure></div><div class="self-check" role="group" aria-label="What would you fix in today's fit?"><strong>Judge yourself: what would you fix today?</strong><div class="comment-chips">${SELF_TAGS.map((tag) => `<button type="button" data-action="self-check" data-id="${e(now.image.split('?')[0])}" data-tag="${tag.toLowerCase()}" aria-pressed="${checked.includes(tag.toLowerCase())}">${tag}</button>`).join('')}</div></div></section>`;
}

const mirrorShot = (photo, index) => `<figure class="mirror-shot" style="--i:${Math.min(index, 12)}"><img src="${e(photo.image)}" alt="Mirror fit, ${e(shortDay(photo.date))}" loading="lazy" decoding="async"><figcaption><time datetime="${e(photo.date)}">${e(shortDay(photo.date))}</time></figcaption></figure>`;

// This week's mirror fits, Monday to Sunday on the game's UTC day (aura/state.py). Everything
// else the player posted, earlier weeks and second photos of a day, follows underneath.
function styleDiary(now = new Date()) {
  const photos = S.store.mirrors || [];
  const today = now.toISOString().slice(0, 10);
  const monday = Date.parse(`${today}T00:00:00Z`) - ((now.getUTCDay() + 6) % 7) * 86400000;
  const shown = new Set();
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, index) => {
    const date = new Date(monday + index * 86400000).toISOString().slice(0, 10);
    const photo = photos.find((row) => row.date === date);
    if (photo) shown.add(photo);
    const isToday = date === today;
    let slot = '<span class="day-blank"></span>';
    if (photo) slot = mirrorShot(photo, index);
    else if (isToday && !S.store.mirrorToday) slot = `<button class="mirror-add" data-modal="daily-fit">${I('Plus', 24)}<span>Add today’s fit</span></button>`;
    else if (isToday) slot = `<span class="day-blank is-kept">${I('Check', 22)}<span class="sr-only">Posted</span></span>`;
    return `<li class="${isToday ? 'is-today' : ''}"><h3>${name}${isToday ? '<span class="sr-only"> (today)</span>' : ''}</h3>${slot}</li>`;
  }).join('');
  const rest = photos.filter((photo) => !shown.has(photo));
  const older = rest.length ? `<h3 class="diary-more">More fits <span>${rest.length}</span></h3><div class="mirror-grid">${rest.map(mirrorShot).join('')}</div>` : '';
  return `<section class="style-diary" aria-labelledby="mirror-title"><h2 id="mirror-title">Weekly Style Diary</h2><ol class="diary-week">${days}</ol>${older}</section>${thenVsNow(photos)}`;
}

function historyPanel(votes) {
  if (!votes.length) return `<div class="empty-state profile-empty">${closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' })}<strong>Your next favorite is one vote away.</strong><span>Last 7 days of picks.</span><button class="button primary" data-view="Battle">Judge clashes ${I('Arrow', 15)}</button></div>`;
  return `<div class="duel-feed">${votes.slice(0, 12).map((vote, index) => {
    const photo = firstPhoto(vote.winnerPieces) || vote.winnerImage; const other = firstPhoto(vote.loserPieces);
    return `<article class="duel-row deal" style="--i:${Math.min(index, 8)}">
      <div class="duel-pair"><figure class="duel-side is-pick">${photo ? `<img src="${e(photo)}" alt="" loading="lazy">` : initial(vote.winner)}<figcaption>${e(vote.winner)}</figcaption><span class="duel-voted">You picked</span></figure><span class="duel-vs" aria-hidden="true">VS</span><figure class="duel-side">${other ? `<img src="${e(other)}" alt="" loading="lazy">` : initial(vote.loser)}<figcaption>${e(vote.loser)}</figcaption></figure></div>
      <div class="duel-info"><span class="duel-when">${vote.theme ? `${e(vote.theme)} · ` : ''}${when(vote.date)}</span><h3>${e(vote.winner)} over ${e(vote.loser)}</h3><p>${vote.winnerOutfit ? `${e(vote.winnerOutfit)} over ${e(vote.loserOutfit || 'their rival')}` : `You crowned ${e(vote.winner)}'s look.`}</p></div>
      <div class="duel-tags">${vote.feedback ? `<span class="duel-chip is-good">${I('Check', 13)} ${e(vote.feedback)}</span>` : '<span class="duel-chip">No critique</span>'}<span class="duel-chip is-win">${I('Trophy', 13)} Your pick</span></div>
    </article>`;
  }).join('')}</div><p class="duel-window">${I('Arrow', 14)} Rolling 7-day window. Older votes drop off to keep the feed fresh.${votes.length > 12 ? ` <button class="text-link" data-view="Vote History">SEE ALL ${votes.length} ${I('Arrow', 13)}</button>` : ''}</p>`;
}

function looksPanel(mine) {
  const results = S.store.settledResults || [];
  const STATUS = { open: 'Taking entries', voting: 'In voting', settled: 'Settled' };
  const looks = mine.length ? `<div class="duel-feed">${mine.map((entry, index) => {
    const place = (S.store.leaderboard || []).indexOf(entry.id) + 1;
    const ranked = entry.matches >= S.store.rankedMatches && place > 0; const photo = firstPhoto(entry.pieces);
    return `<article class="duel-row look-row deal" id="look-${e(entry.id)}" style="--i:${Math.min(index, 8)}"><button class="card-hit" data-modal="look" data-id="${e(entry.id)}" data-cursor="VIEW" aria-label="View ${e(entry.outfit)}"></button>
      <figure class="duel-side is-pick" data-grow>${photo ? `<img src="${e(photo)}" alt="" loading="lazy">` : initial(entry.outfit)}<figcaption>${e(entry.number)}</figcaption></figure>
      <div class="duel-info"><span class="duel-when">${e(entry.theme)} · ${STATUS[entry.challenge_status] || 'Entered'}${entry.entered ? ` · ${new Date(entry.entered).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}</span><h3>${e(entry.outfit)}</h3><p>${plural(entry.matches, 'match', 'matches')} · ${plural(entry.votes || 0, 'vote')}</p></div>
      <div class="duel-tags"><span class="duel-chip is-win">Rating ${entry.elo}</span><span class="duel-chip">${ranked ? `#${place} on the board` : `${Math.max(0, S.store.rankedMatches - entry.matches)} to rank`}</span></div></article>`;
  }).join('')}</div>` : `<div class="empty-state profile-empty">${closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' })}<strong>No looks on the runway yet.</strong><span>Enter a challenge to get your first rating.</span><button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 15)}</button></div>`;
  const settled = results.length ? `<div class="subsection-head profile-subhead"><h2>Settled results</h2></div><div class="settled-list">${results.map((row) => settledCard(row, 22)).join('')}</div>` : '';
  return looks + settled;
}


export { profilePage, flipCard, unflipCards };
