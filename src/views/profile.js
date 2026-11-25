import { S, clashOpen } from '../state.js';
import { e, I, avatar, sparkle, plural, levelOf, atTop, toGo } from '../lib/ui.js';
import { settledCard } from './challenges.js';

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
  const earn = S.store.earn || [];
  const votes = S.store.voteHistory || [];
  const mine = (S.store.entries || []).filter((entry) => entry.user_id === S.store.userId);
  const taste = S.store.tasteMatch || { unlocked: false, votes: 0, match_percent: null };
  const tab = TABS.includes(S.filter) ? S.filter : TABS[0];
  const tasteChip = taste.unlocked && taste.match_percent != null ? `<b>${taste.match_percent}%</b> Taste Match` : `<b>${Math.min(taste.votes || 0, 20)}/20</b> votes to Taste Match`;
  return `<div class="page profile-page">
  <section class="profile-hero rise" style="--i:0">
    <div class="profile-id">
      <div class="profile-ring">${avatar(S.store.avatarPath, S.store.name)}<span class="profile-level">LV ${level.level}</span></div>
      <div class="profile-who">
        <div class="profile-name-row"><h1>${e(S.store.name || 'AURA member')}</h1><span class="profile-rank">${I('Trophy', 14)} ${e(level.rank)} · Level ${level.level}</span></div>
        <p class="profile-quote">“Style is an attitude. Judge the outfit, not the person.”</p>
        <div class="profile-chips"><span>${I('Check', 14)} <b data-countup="${votes.length}">${votes.length}</b> ${votes.length === 1 ? 'vote' : 'votes'} this week</span><span>${I('Wardrobe', 14)} <b data-countup="${mine.length}">${mine.length}</b> ${mine.length === 1 ? 'look' : 'looks'} entered</span><span>${sparkle()} ${tasteChip}</span><span class="profile-since">Member since ${new Date(S.user.created_at).getFullYear()}</span></div>
      </div>
      <div class="profile-actions"><button class="button profile-edit" data-modal="edit-profile">Edit profile</button></div>
    </div>
    <div class="profile-cards">${eloCard(mine)}${meterCard(level)}${streakCard()}</div>
  </section>
  ${mirrorGallery()}
  <div class="filter-pills profile-tabs" role="group" aria-label="Profile sections">${TABS.map((name) => `<button class="${tab === name ? 'chosen' : ''}" data-filter="${name}" aria-pressed="${tab === name}">${name === TABS[0] ? I('Arrow', 15) : I('Trophy', 15)} ${name === TABS[0] ? '7-day vote history' : 'My looks &amp; results'}</button>`).join('')}<span class="chip-ink" aria-hidden="true"></span></div>
  ${tab === TABS[0] ? historyPanel(votes) : looksPanel(mine)}
  ${earn.length ? `<div class="subsection-head profile-subhead"><h2>How to earn AURA</h2></div><ul class="earn-list">${earn.map((row) => `<li><strong>${e(row.amount)}</strong><span>${e(row.label)}<small>${e(row.note)}</small></span></li>`).join('')}</ul>` : ''}
  <div class="profile-signout"><button class="link-button" data-modal="how-to">${I('Help', 15)} How to play</button><button class="link-button" data-modal="ranks">${sparkle()} AURA levels</button><button class="button outline" data-modal="sign-out">${I('Profile', 16)} Sign out</button><button class="link-button erase-link" data-modal="erase-account">Erase account</button></div></div>`;
}

// Hover, focus or press-and-hold a stat card for what it means (the hold is wired in app.js).
const HINTS = {
  rating: 'How your best look scores in duels. Wins push it up, losses pull it down.',
  aura: 'AURA is never spent. Everything you earn counts toward your level; the meter shows this level’s progress.',
  streak: 'Days in a row with a lesson or a mirror fit. Miss a day and it drops to 0.',
};
const hinted = (key) => `tabindex="0" data-hint aria-describedby="hint-${key}"`;
const hint = (key) => `<span class="stat-hint" role="tooltip" id="hint-${key}">${HINTS[key]}</span>`;

// Your strongest entry: its rating, and where it sits on the board.
function eloCard(mine) {
  const best = [...mine].sort((a, b) => b.elo - a.elo)[0];
  const place = best ? (S.store.leaderboard || []).indexOf(best.id) + 1 : 0;
  const ranked = best && best.matches >= S.store.rankedMatches && place > 0;
  return `<article class="stat-card is-dark" ${hinted('rating')}>${hint('rating')}<span class="stat-label"><span class="label-long">Best look rating</span><span class="label-short">Rating</span></span>${best ? `<strong class="stat-big"><span data-countup="${best.elo}">${best.elo}</span><small> RATING</small></strong><div class="stat-foot"><span>${e(best.outfit)}</span><span class="stat-chip">${ranked ? `#${place} on the board` : `${Math.max(0, S.store.rankedMatches - best.matches)} matches to rank`}</span></div>` : `<strong class="stat-big">—</strong><div class="stat-foot"><span>Enter a look to get rated.</span><button class="stat-chip" data-view="Explore">Explore</button></div>`}</article>`;
}

function meterCard(level) {
  const top = atTop(level);
  const fill = top ? 1 : Math.min(1, level.into / Math.max(1, level.cost));
  return `<article class="stat-card" ${hinted('aura')}>${hint('aura')}<div class="stat-top"><span class="stat-label"><span class="label-long">AURA meter</span><span class="label-short">AURA · LV ${level.level}</span></span><span class="stat-tier">${e(level.rank)}</span></div><strong class="stat-big">${top ? `<span data-countup="${S.store.auraPoints || 0}">${S.store.auraPoints || 0}</span>` : `<span data-countup="${level.into}">${level.into}</span><small> / ${level.cost} to level ${level.level + 1}</small>`}</strong><div class="meter-track" role="progressbar" aria-label="${top ? 'Top level' : `AURA toward level ${level.level + 1}`}" aria-valuemin="0" aria-valuemax="${top ? 1 : level.cost}" aria-valuenow="${top ? 1 : level.into}"><i style="--fill:${fill.toFixed(3)}"></i></div><div class="stat-foot"><span>${S.store.auraPoints || 0} AURA earned in total</span><span>${top ? 'Top level' : `${toGo(level)} to go`}</span></div></article>`;
}

// Seven dots for the week-long streak bonus; the last lit one is today's.
function streakCard() {
  const streak = S.store.streak || 0; const lit = Math.min(streak, 7); const today = S.store.today || {};
  return `<article class="stat-card" ${hinted('streak')}>${hint('streak')}<div class="stat-top"><span class="stat-label"><span class="label-long">Daily streak</span><span class="label-short">Streak</span></span><span class="stat-tier is-soft">${I('Flame', 13)} Day <span data-countup="${streak}">${streak}</span></span></div><strong class="stat-big stat-phone">${streak}<small> ${streak === 1 ? 'day' : 'days'}</small></strong><ol class="streak-dots" aria-label="${plural(streak, 'day')} in a row">${Array.from({ length: 7 }, (_, index) => `<li class="${index < lit ? 'is-lit' : ''} ${index === lit - 1 ? 'is-today' : ''}" style="--i:${index}">${index < lit ? I('Check', 12) : ''}</li>`).join('')}</ol><div class="stat-foot"><span>${S.store.mirrorToday ? 'Kept today' : 'Today’s fit keeps it'}</span>${S.store.mirrorToday ? `<span class="stat-chip">+${today.streakReward || 0} AURA</span>` : `<button class="stat-chip" data-modal="daily-fit">${I('Plus', 12)} Today’s fit</button>`}</div></article>`;
}

// Then vs Now: the first diary photo beside the latest, once a player has passed an exam.
// The self-check (what you'd fix in today's fit, in the rule tags) stays in this browser.
const SELF_TAGS = ['Color', 'Proportion', 'Silhouette', 'Fit', 'Occasion'];
function readSelfCheck(id) { try { return JSON.parse(localStorage.getItem(`aura-selfcheck:${id}`) || '[]'); } catch { return []; } }
function thenVsNow(photos) {
  if (!S.store.judge || photos.length < 2) return '';
  const now = photos[0]; const then = photos[photos.length - 1];
  const checked = readSelfCheck(now.image.split('?')[0]);
  const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `<section class="then-now" aria-labelledby="then-now-title"><h2 id="then-now-title">Then <em>vs</em> Now</h2><div class="then-now-pair"><figure><img src="${e(then.image)}" alt="Your first diary fit" loading="lazy"><figcaption>${e(day(then.date))}</figcaption></figure><span aria-hidden="true">${sparkle()}</span><figure><img src="${e(now.image)}" alt="Your latest diary fit" loading="lazy"><figcaption>${e(day(now.date))}</figcaption></figure></div><div class="self-check" role="group" aria-label="What would you fix in today's fit?"><strong>Judge yourself: what would you fix today?</strong><div class="comment-chips">${SELF_TAGS.map((tag) => `<button type="button" data-action="self-check" data-id="${e(now.image.split('?')[0])}" data-tag="${tag.toLowerCase()}" aria-pressed="${checked.includes(tag.toLowerCase())}">${tag}</button>`).join('')}</div></div></section>`;
}

// Every mirror fit the player posted, newest first: Today's fit uploads and clash mirror shots.
function mirrorGallery() {
  const photos = S.store.mirrors || [];
  const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const add = S.store.mirrorToday ? '' : `<button class="mirror-add" data-modal="daily-fit" aria-label="Post today’s fit">${I('Plus', 26)}<span>Today</span></button>`;
  const shots = photos.map((photo, index) => `<figure class="mirror-shot" style="--i:${Math.min(index, 12)}"><img src="${e(photo.image)}" alt="Mirror fit, ${e(day(photo.date))}" loading="lazy" decoding="async"><figcaption><time datetime="${e(photo.date)}">${e(day(photo.date))}</time></figcaption></figure>`).join('');
  return `<section class="mirror-gallery" aria-labelledby="mirror-title"><div class="subsection-head profile-subhead"><h2 id="mirror-title">Style Diary</h2><span class="mirror-count">${I('Flame', 14)} ${photos.length}</span></div><div class="mirror-grid">${add}${shots}</div></section>${thenVsNow(photos)}`;
}

function historyPanel(votes) {
  if (!votes.length) return `<div class="empty-state profile-empty">${sparkle()}<strong>Your next favorite is one vote away.</strong><span>Last 7 days of picks.</span>${clashOpen() ? `<button class="button primary" data-view="Battle">Judge clashes ${I('Arrow', 15)}</button>` : `<button class="button primary" data-view="Learn">Take a lesson ${I('Arrow', 15)}</button>`}</div>`;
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
  }).join('')}</div>` : `<div class="empty-state profile-empty">${sparkle()}<strong>No looks on the runway yet.</strong><span>Enter a challenge to get your first rating.</span>${clashOpen() ? `<button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 15)}</button>` : `<button class="button primary" data-view="Learn">Take a lesson ${I('Arrow', 15)}</button>`}</div>`;
  const settled = results.length ? `<div class="subsection-head profile-subhead"><h2>Settled results</h2></div><div class="settled-list">${results.map((row) => settledCard(row, 22)).join('')}</div>` : '';
  return looks + settled;
}


export { profilePage };
