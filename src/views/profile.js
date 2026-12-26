import { S } from '../state.js';
import { e, I, avatar, sparkle, plural, levelOf } from '../lib/ui.js';
import { settledCard } from './challenges.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';

const TABS = ['My looks', 'Vote history'];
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
    <div class="name-who"><div class="name-row"><h1>${e(S.store.name || 'AURA member')}</h1><span class="name-rank">${I('Trophy', 14)} ${e(level.rank)} · Level ${level.level}</span>${inlineRating(mine)}</div><p class="name-quote">“Style is an attitude. Judge the outfit, not the person.”</p>${badges}</div>
    <button class="button name-edit" data-modal="edit-profile">Edit profile</button>
  </section>
  <p class="sr-only" id="flip-status" role="status"></p>
  ${winnersCabinet()}
  ${thenVsNow(S.store.mirrors || [])}
  <div class="filter-pills profile-tabs" role="group" aria-label="Profile sections">${TABS.map((name) => `<button class="${tab === name ? 'chosen' : ''}" data-filter="${name}" aria-pressed="${tab === name}">${name === 'My looks' ? I('Trophy', 15) : I('Arrow', 15)} ${name === 'My looks' ? 'My looks &amp; results' : '7-day vote history'}</button>`).join('')}<span class="chip-ink" aria-hidden="true"></span></div>
  ${tab === 'My looks' ? looksPanel(mine) : historyPanel(votes)}
  ${earn.length ? `<div class="subsection-head profile-subhead"><h2>How to earn AURA</h2></div><ul class="earn-list">${earn.map((row) => `<li><strong>${e(row.amount)}</strong><span>${e(row.label)}<small>${e(row.note)}</small></span></li>`).join('')}</ul>` : ''}
  <div class="profile-signout"><button class="link-button" data-modal="how-to">${I('Help', 15)} How to play</button><button class="link-button" data-modal="ranks">${sparkle()} AURA levels</button><button class="button outline" data-modal="sign-out">${I('Profile', 16)} Sign out</button><button class="link-button erase-link" data-modal="erase-account">Erase account</button></div></div>`;
}

// The rating tag hangs from the name board. A click turns it over to what it means (the text follows
// aura/rules.py and the SQL behind it).
const EXPLAIN = {
  rating: 'Your top look’s score. It starts at 1000 and a won vote takes points from the other look.',
};
const flipped = new Set();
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

// Your strongest entry: integrated directly into the red profile board (no hanging swing tag).
function inlineRating(mine) {
  const best = [...mine].sort((a, b) => b.elo - a.elo)[0];
  if (!best) return `<button type="button" class="name-rating-inline is-empty" data-view="Battle" title="Enter a clash to get your first look rating"><span>Look Rating</span><strong>—</strong><small>First look</small></button>`;
  const place = (S.store.leaderboard || []).indexOf(best.id) + 1;
  const ranked = best.matches >= S.store.rankedMatches && place > 0;
  const meta = ranked ? `#${place} on the board` : `${Math.max(0, S.store.rankedMatches - best.matches)} to rank`;
  return `<span class="name-rating-inline" title="Your top look’s score. Starts at 1000 and rises with won votes."><span>Look Rating</span><strong data-countup="${best.elo}">${best.elo}</strong><small>${e(meta)}</small></span>`;
}


// Clash wins: each hangs in an arched niche of the cabinet, with a brass plate under it. The cabinet art has
// four evenly spaced niches, so it shows the latest four; "All results" opens the settled list on the Looks tab.
const NICHES = [15.0, 38.33, 61.67, 85.0];
function winnersCabinet() {
  const wins = (S.store.settledResults || []).filter((row) => row.mine);
  const shown = wins.slice(0, NICHES.length);
  const slot = (x, win) => {
    if (!win) return `<div class="win-slot is-empty" style="--x:${x}%"><i class="win-ghost" aria-hidden="true"></i></div>`;
    return `<div class="win-slot" style="--x:${x}%"><figure>${win.winnerImage ? `<img src="${e(win.winnerImage)}" alt="${e(win.challenge)}: your winning look" loading="lazy" decoding="async">` : ''}<i class="win-gilt" aria-hidden="true"></i><i class="win-cup" aria-hidden="true"></i>${win.winnerImage ? `<button type="button" class="win-hit" data-modal="zoom-win" data-id="${e(win.id)}" aria-label="Enlarge ${e(win.challenge)}: your winning look"></button>` : ''}</figure></div>`;
  };
  const plate = (x, win) => `<div class="win-plate" style="--x:${x}%">${win ? `<span>${e(win.challenge)}</span>` : ''}</div>`;
  const slots = NICHES.map((x, index) => slot(x, shown[index])).join('');
  const plates = NICHES.map((x, index) => plate(x, shown[index])).join('');
  // an upright phone has room for one niche: the latest win
  const one = `<div class="win-one"><div class="win-case">${slot(47.2, shown[0])}</div><div class="win-plates">${plate(50, shown[0])}</div></div>`;
  const emptyHint = !wins.length ? '<p class="win-empty-hint">Win a Clash to display your look here.</p>' : '';
  return `<section class="win-cabinet" aria-labelledby="wins-title"><div class="subsection-head"><h2 id="wins-title">Winner’s Cabinet <span class="win-count" aria-label="${plural(wins.length, 'win')}">${wins.length}</span></h2>${wins.length ? '<button class="text-link" data-filter="My looks">All results ' + I('Arrow', 13) + '</button>' : ''}</div>${emptyHint}<div class="win-scroll"><div class="win-inner"><div class="win-case">${slots}</div><div class="win-plates">${plates}</div></div></div>${one}</section>`;
}

// Then vs Now: the first diary photo beside the latest, once a player has passed an exam.
// The self-check (what you'd fix in today's fit, in the rule tags) stays in this browser.
const shortDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const SELF_TAGS = ['Color', 'Proportion', 'Silhouette', 'Fit', 'Occasion'];
function readSelfCheck(id) { try { return JSON.parse(localStorage.getItem(`aura-selfcheck:${id}`) || '[]'); } catch { return []; } }
function thenVsNow(photos) {
  if (!S.store.judge || photos.length < 10) return '';
  const now = photos[0]; const then = photos[photos.length - 1];
  const checked = readSelfCheck(now.image.split('?')[0]);
  return `<section class="then-now" aria-labelledby="then-now-title"><h2 id="then-now-title">Then <em>vs</em> Now</h2><div class="then-now-pair"><figure><img src="${e(then.image)}" alt="Your first diary fit" loading="lazy"><figcaption>${e(shortDay(then.date))}</figcaption></figure><span aria-hidden="true">${sparkle()}</span><figure><img src="${e(now.image)}" alt="Your latest diary fit" loading="lazy"><figcaption>${e(shortDay(now.date))}</figcaption></figure></div><div class="self-check" role="group" aria-label="What would you fix in today's fit?"><strong>Judge yourself: what would you fix today?</strong><div class="comment-chips">${SELF_TAGS.map((tag) => `<button type="button" data-action="self-check" data-id="${e(now.image.split('?')[0])}" data-tag="${tag.toLowerCase()}" aria-pressed="${checked.includes(tag.toLowerCase())}">${tag}</button>`).join('')}</div></div></section>`;
}

const mirrorShot = (photo, index) => `<figure class="mirror-shot" style="--i:${Math.min(index, 12)}"><img src="${e(photo.image)}" alt="Mirror fit, ${e(shortDay(photo.date))}" loading="lazy" decoding="async"><figcaption><time datetime="${e(photo.date)}">${e(shortDay(photo.date))}</time></figcaption></figure>`;

// Weekly Style Diary: a bound, flippable book showing one week per spread (Mon–Wed left, Thu–Sun right).
// Older weeks live on earlier pages of the book instead of a "More fits" grid underneath.
const WEEK_MS = 7 * 86400000;
function styleDiary(now = new Date()) {
  const photos = S.store.mirrors || [];
  const today = now.toISOString().slice(0, 10);
  const thisMonday = Date.parse(`${today}T00:00:00Z`) - ((now.getUTCDay() + 6) % 7) * 86400000;
  const oldestMs = photos.reduce((min, row) => {
    const ms = Date.parse(`${row.date}T00:00:00Z`);
    return Number.isFinite(ms) && ms < min ? ms : min;
  }, thisMonday);
  const maxOffset = Math.max(0, Math.ceil((thisMonday - oldestMs) / WEEK_MS));
  const offset = Math.min(Math.max(0, S.diaryWeek || 0), maxOffset);
  S.diaryWeek = offset;
  const monday = thisMonday - offset * WEEK_MS;
  const sunday = monday + 6 * 86400000;
  const range = `${shortDay(new Date(monday).toISOString().slice(0, 10))} – ${shortDay(new Date(sunday).toISOString().slice(0, 10))}`;
  const dayItem = (name, index) => {
    const date = new Date(monday + index * 86400000).toISOString().slice(0, 10);
    const photo = photos.find((row) => row.date === date);
    const isToday = date === today;
    let slot = '<span class="day-blank"></span>';
    if (photo) slot = mirrorShot(photo, index);
    else if (isToday && !S.store.mirrorToday) slot = `<button class="mirror-add" data-modal="daily-fit">${I('Plus', 22)}<span>Add fit</span></button>`;
    else if (isToday) slot = `<span class="day-blank is-kept">${I('Check', 20)}<span class="sr-only">Posted</span></span>`;
    return `<li class="${isToday ? 'is-today' : ''}"><h3>${name}${isToday ? '<span class="sr-only"> (today)</span>' : ''}</h3>${slot}</li>`;
  };
  const leftDays = ['Mon', 'Tue', 'Wed'].map((name, i) => dayItem(name, i)).join('');
  const rightDays = ['Thu', 'Fri', 'Sat', 'Sun'].map((name, i) => dayItem(name, i + 3)).join('');
  const flipCls = S.diaryFlip ? ` is-flip-${S.diaryFlip}` : '';
  const canPrev = offset < maxOffset;
  const canNext = offset > 0;
  const pageNo = maxOffset - offset + 1;
  const totalPages = maxOffset + 1;
  return `<section class="style-diary diary-book" aria-labelledby="mirror-title">
    <div class="diary-cover">
      <div class="diary-spread${flipCls}" data-diary-spread>
        <div class="diary-leaf diary-left">
          <header class="diary-leaf-head">
            <h2 id="mirror-title">Weekly Style Diary</h2>
            <span class="diary-range">${e(range)}</span>
          </header>
          <ol class="diary-week diary-week-left">${leftDays}</ol>
          <footer class="diary-leaf-foot diary-foot-desktop">
            <button type="button" class="diary-turn" data-action="diary-prev" ${canPrev ? '' : 'disabled'} aria-label="Previous week">‹ Earlier</button>
            <span class="diary-folio">${offset === 0 ? 'This week' : `${offset}w ago`}</span>
          </footer>
        </div>
        <div class="diary-spine" aria-hidden="true"></div>
        <div class="diary-leaf diary-right">
          <header class="diary-leaf-head diary-leaf-head-right">
            <span class="diary-page-no">Spread ${pageNo} of ${totalPages}</span>
            <span class="diary-count">${plural(photos.length, 'total fit')}</span>
          </header>
          <ol class="diary-week diary-week-right">${rightDays}</ol>
          <footer class="diary-leaf-foot diary-leaf-foot-right">
            <button type="button" class="diary-turn diary-turn-mobile-prev" data-action="diary-prev" ${canPrev ? '' : 'disabled'} aria-label="Previous week">‹ Earlier</button>
            <span class="diary-folio">${offset === 0 ? 'This week' : `${offset}w ago`}</span>
            <button type="button" class="diary-turn" data-action="diary-next" ${canNext ? '' : 'disabled'} aria-label="Next week">Later ›</button>
          </footer>
        </div>
      </div>
    </div>
  </section>`;
}

// Fixed top-right Style Diary medallion button that sits alongside C.L.O.S.E.T.
function diaryCallButton() {
  if (S.view === 'Learn' && (S.lesson || S.exam)) return '';
  return `<button type="button" class="diary-call" data-modal="style-diary" aria-label="Open Weekly Style Diary" title="Weekly Style Diary"><img src="/room/diary-button.webp" alt="" width="52" height="52" draggable="false" data-no-develop></button>`;
}

function historyPanel(votes) {
  if (!votes.length) return `<div class="empty-state profile-empty">${closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' })}<strong>Your next favorite is one vote away.</strong><span>Last 7 days of picks.</span><button class="button primary" data-view="Battle">Judge clashes ${I('Arrow', 15)}</button></div>`;
  return `<div class="duel-feed">${votes.slice(0, 12).map((vote, index) => {
    const photo = vote.winnerImage || firstPhoto(vote.winnerPieces); const other = vote.loserImage || firstPhoto(vote.loserPieces);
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
    const ranked = entry.matches >= S.store.rankedMatches && place > 0; const photo = entry.image || firstPhoto(entry.pieces);
    return `<article class="duel-row look-row deal" id="look-${e(entry.id)}" style="--i:${Math.min(index, 8)}"><button class="card-hit" data-modal="look" data-id="${e(entry.id)}" data-cursor="VIEW" aria-label="View ${e(entry.outfit)}"></button>
      <figure class="duel-side is-pick" data-grow>${photo ? `<img src="${e(photo)}" alt="" loading="lazy">` : initial(entry.outfit)}<figcaption>${e(entry.number)}</figcaption></figure>
      <div class="duel-info"><span class="duel-when">${e(entry.theme)} · ${STATUS[entry.challenge_status] || 'Entered'}${entry.entered ? ` · ${new Date(entry.entered).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}</span><h3>${e(entry.outfit)}</h3><p>${plural(entry.matches, 'match', 'matches')} · ${plural(entry.votes || 0, 'vote')}</p></div>
      <div class="duel-tags"><span class="duel-chip is-win">Rating ${entry.elo}</span><span class="duel-chip">${ranked ? `#${place} on the board` : `${Math.max(0, S.store.rankedMatches - entry.matches)} to rank`}</span></div></article>`;
  }).join('')}</div>` : `<div class="empty-state profile-empty">${closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' })}<strong>No looks on the runway yet.</strong><span>Enter a challenge to get your first rating.</span><button class="button primary" data-view="Battle">Enter a clash ${I('Arrow', 15)}</button></div>`;
  const settled = results.length ? `<div class="subsection-head profile-subhead"><h2>Settled results</h2></div><div class="settled-list">${results.map((row) => settledCard(row, 22)).join('')}</div>` : '';
  return looks + settled;
}


export { profilePage, styleDiary, diaryCallButton, flipCard, unflipCards };
