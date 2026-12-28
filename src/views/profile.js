import { S } from '../state.js';
import { e, I, avatar, sparkle, levelOf } from '../lib/ui.js';
import {
  formatMonthDay,
  formatRelativeTime,
  formatShortDay,
  profileLangMenuHtml,
  t,
  tCount,
  tDynamic,
  tRule,
  tText,
  tWeekday,
} from '../lib/i18n.js';
import { settledCard } from './challenges.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';

const TABS = ['My looks', 'Vote history'];
const firstPhoto = (pieces) => (pieces || []).find((piece) => piece.image_url)?.image_url || '';
const initial = (name) => `<span class="duel-initial" aria-hidden="true">${e((name || 'A').trim().slice(0, 1).toUpperCase())}</span>`;

function profilePage() {
  const level = levelOf(S.store);
  const earn = (S.store.earn || []).filter((row) => !/taste match/i.test(row.label));
  const votes = S.store.voteHistory || [];
  const mine = (S.store.entries || []).filter((entry) => entry.user_id === S.store.userId);
  const tab = TABS.includes(S.filter) ? S.filter : TABS[0];
  const badges = S.store.judge
    ? `<ul class="badges" aria-label="${e(t('profile.badgesAria', 'Badges'))}"><li class="judge-badge">${I('Crown', 15)} ${e(t('profile.judgeBadge', 'Judge'))}</li></ul>`
    : '';
  return `<div class="page profile-page">
  <section class="name-board rise" style="--i:0">
    <div class="name-avatar">${avatar(S.store.avatarPath, S.store.name)}</div>
    <div class="name-who"><div class="name-row"><h1>${e(S.store.name || t('profile.defaultName', 'AURA member'))}</h1><span class="name-rank">${I('Trophy', 14)} ${e(tText(level.rank))} · ${e(t('profile.levelLabel', 'Level {level}', { level: level.level }))}</span>${inlineRating(mine)}</div><p class="name-quote">${e(t('profile.quote', '“Style is an attitude. Judge the outfit, not the person.”'))}</p>${badges}</div>
    <div class="name-board-actions">${profileLangMenuHtml()}<button class="button name-edit" data-modal="edit-profile">${e(t('profile.editProfile', 'Edit profile'))}</button></div>
  </section>
  ${winnersCabinet()}
  ${thenVsNow(S.store.mirrors || [])}
  <div class="filter-pills profile-tabs" role="group" aria-label="${e(t('profile.sectionsAria', 'Profile sections'))}">${TABS.map((name) => `<button class="${tab === name ? 'chosen' : ''}" data-filter="${name}" aria-pressed="${tab === name}">${name === 'My looks' ? I('Trophy', 15) : I('Arrow', 15)} ${e(name === 'My looks' ? t('profile.tabLooks', 'My looks & results') : t('profile.tabHistory', '7-day vote history'))}</button>`).join('')}<span class="chip-ink" aria-hidden="true"></span></div>
  ${tab === 'My looks' ? looksPanel(mine) : historyPanel(votes)}
  <div class="profile-signout"><button class="link-button" data-modal="how-to">${I('Help', 15)} ${e(t('profile.howToPlay', 'How to play'))}</button>${earn.length ? `<button class="link-button" data-modal="earn-aura">${sparkle()} ${e(t('profile.howToEarn', 'How to earn AURA'))}</button>` : ''}<button class="link-button" data-modal="ranks">${I('Trophy', 15)} ${e(t('profile.auraLevels', 'AURA levels'))}</button><button class="button outline" data-modal="sign-out">${I('Profile', 16)} ${e(t('profile.signOut', 'Sign out'))}</button><button class="link-button erase-link" data-modal="erase-account">${e(t('profile.eraseAccount', 'Erase account'))}</button></div></div>`;
}

function earnAuraBody() {
  const earn = (S.store?.earn || []).filter((row) => !/taste match/i.test(row.label));
  return `<span class="fit-eyebrow">${e(t('profile.earnEyebrow', 'AURA REWARDS'))}</span><h2 id="earn-aura-title">${e(t('profile.howToEarn', 'How to earn AURA'))}</h2><ul class="earn-list">${earn.map((row) => `<li><strong>${e(row.amount)}</strong><span>${e(tText(row.label))}<small>${e(tText(row.note))}</small></span></li>`).join('')}</ul>`;
}

// Your strongest entry: integrated directly into the red profile board (no hanging swing tag).
function inlineRating(mine) {
  const best = [...mine].sort((a, b) => b.elo - a.elo)[0];
  if (!best) return `<button type="button" class="name-rating-inline is-empty" data-view="Battle" title="${e(t('profile.enterFirstTitle', 'Enter a clash to get your first look rating'))}"><span>${e(t('profile.lookRating', 'Look Rating'))}</span><strong>—</strong><small>${e(t('profile.firstLook', 'First look'))}</small></button>`;
  const place = (S.store.leaderboard || []).indexOf(best.id) + 1;
  const ranked = best.matches >= S.store.rankedMatches && place > 0;
  const meta = ranked
    ? t('profile.rankOnBoard', '#{place} on the board', { place })
    : tCount(Math.max(0, S.store.rankedMatches - best.matches), 'toRank', 'to rank', 'to rank');
  return `<span class="name-rating-inline" title="${e(t('profile.ratingTooltip', 'Your top look’s score. Starts at 1000 and rises with won votes.'))}"><span>${e(t('profile.lookRating', 'Look Rating'))}</span><strong data-countup="${best.elo}">${best.elo}</strong><small>${e(meta)}</small></span>`;
}

// Clash wins: each hangs in an arched niche of the cabinet, with a brass plate under it.
const NICHES = [15.0, 38.33, 61.67, 85.0];
function winnersCabinet() {
  const wins = (S.store.settledResults || []).filter((row) => row.mine);
  const shown = wins.slice(0, NICHES.length);
  const slot = (x, win) => {
    if (!win) return `<div class="win-slot is-empty" style="--x:${x}%"><i class="win-ghost" aria-hidden="true"></i></div>`;
    const ch = tDynamic(win.challenge);
    return `<div class="win-slot" style="--x:${x}%"><figure>${win.winnerImage ? `<img src="${e(win.winnerImage)}" alt="${e(t('modals.zoomWinAlt', '{challenge}: your winning look', { challenge: ch }))}" loading="lazy" decoding="async">` : ''}<i class="win-gilt" aria-hidden="true"></i><i class="win-cup" aria-hidden="true"></i>${win.winnerImage ? `<button type="button" class="win-hit" data-modal="zoom-win" data-id="${e(win.id)}" aria-label="${e(t('profile.enlargeWin', 'Enlarge {challenge}: your winning look', { challenge: ch }))}"></button>` : ''}</figure></div>`;
  };
  const plate = (x, win) => `<div class="win-plate" style="--x:${x}%">${win ? `<span>${e(tDynamic(win.challenge))}</span>` : ''}</div>`;
  const slots = NICHES.map((x, index) => slot(x, shown[index])).join('');
  const plates = NICHES.map((x, index) => plate(x, shown[index])).join('');
  const one = `<div class="win-one"><div class="win-case">${slot(47.2, shown[0])}</div><div class="win-plates">${plate(50, shown[0])}</div></div>`;
  const emptyHint = !wins.length ? `<p class="win-empty-hint">${e(t('profile.winEmptyHint', 'Win a Clash to display your look here.'))}</p>` : '';
  return `<section class="win-cabinet" aria-labelledby="wins-title"><div class="subsection-head"><h2 id="wins-title">${e(t('profile.winnersCabinet', 'Winner’s Cabinet'))} <span class="win-count" aria-label="${e(tCount(wins.length, 'win', 'win'))}">${wins.length}</span></h2>${wins.length ? `<button class="text-link" data-filter="My looks">${e(t('profile.allResults', 'All results'))} ${I('Arrow', 13)}</button>` : ''}</div>${emptyHint}<div class="win-scroll"><div class="win-inner"><div class="win-case">${slots}</div><div class="win-plates">${plates}</div></div></div>${one}</section>`;
}

// Then vs Now: the first diary photo beside the latest, once a player has passed an exam.
const SELF_TAGS = ['Color', 'Proportion', 'Silhouette', 'Fit', 'Occasion'];
function readSelfCheck(id) { try { return JSON.parse(localStorage.getItem(`aura-selfcheck:${id}`) || '[]'); } catch { return []; } }
function thenVsNow(photos) {
  if (!S.store.judge || photos.length < 10) return '';
  const now = photos[0]; const then = photos[photos.length - 1];
  const checked = readSelfCheck(now.image.split('?')[0]);
  return `<section class="then-now" aria-labelledby="then-now-title"><h2 id="then-now-title">${t('profile.thenVsNow', 'Then <em>vs</em> Now')}</h2><div class="then-now-pair"><figure><img src="${e(then.image)}" alt="${e(t('profile.firstDiaryFit', 'Your first diary fit'))}" loading="lazy"><figcaption>${e(formatShortDay(then.date))}</figcaption></figure><span aria-hidden="true">${sparkle()}</span><figure><img src="${e(now.image)}" alt="${e(t('profile.latestDiaryFit', 'Your latest diary fit'))}" loading="lazy"><figcaption>${e(formatShortDay(now.date))}</figcaption></figure></div><div class="self-check" role="group" aria-label="${e(t('profile.selfCheckAria', "What would you fix in today's fit?"))}"><strong>${e(t('profile.selfCheckPrompt', 'Judge yourself: what would you fix today?'))}</strong><div class="comment-chips">${SELF_TAGS.map((tag) => `<button type="button" data-action="self-check" data-id="${e(now.image.split('?')[0])}" data-tag="${tag.toLowerCase()}" aria-pressed="${checked.includes(tag.toLowerCase())}">${e(tRule(tag))}</button>`).join('')}</div></div></section>`;
}

const mirrorShot = (photo, index) => `<figure class="mirror-shot" style="--i:${Math.min(index, 12)}"><img src="${e(photo.image)}" alt="${e(t('profile.mirrorFitAlt', 'Mirror fit, {day}', { day: formatShortDay(photo.date) }))}" loading="lazy" decoding="async"><figcaption><time datetime="${e(photo.date)}">${e(formatShortDay(photo.date))}</time></figcaption></figure>`;

// Weekly Style Diary: a bound, flippable book showing one week per spread (Mon–Wed left, Thu–Sun right).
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
  const range = `${formatShortDay(new Date(monday).toISOString().slice(0, 10))} – ${formatShortDay(new Date(sunday).toISOString().slice(0, 10))}`;
  const dayItem = (name, index) => {
    const date = new Date(monday + index * 86400000).toISOString().slice(0, 10);
    const photo = photos.find((row) => row.date === date);
    const isToday = date === today;
    let slot = '<span class="day-blank"></span>';
    if (photo) slot = mirrorShot(photo, index);
    else if (isToday && !S.store.mirrorToday) slot = `<button class="mirror-add" data-modal="daily-fit">${I('Plus', 22)}<span>${e(t('profile.addFit', 'Add fit'))}</span></button>`;
    else if (isToday) slot = `<span class="day-blank is-kept">${I('Check', 20)}<span class="sr-only">${e(t('profile.posted', 'Posted'))}</span></span>`;
    return `<li class="${isToday ? 'is-today' : ''}"><h3>${e(tWeekday(name))}${isToday ? `<span class="sr-only">${e(t('profile.todaySr', ' (today)'))}</span>` : ''}</h3>${slot}</li>`;
  };
  const leftDays = ['Mon', 'Tue', 'Wed'].map((name, i) => dayItem(name, i)).join('');
  const rightDays = ['Thu', 'Fri', 'Sat', 'Sun'].map((name, i) => dayItem(name, i + 3)).join('');
  const flipCls = S.diaryFlip ? ` is-flip-${S.diaryFlip}` : '';
  const canPrev = offset < maxOffset;
  const canNext = offset > 0;
  const pageNo = maxOffset - offset + 1;
  const totalPages = maxOffset + 1;
  const folio = offset === 0 ? t('profile.thisWeek', 'This week') : t('profile.weeksAgo', '{n}w ago', { n: offset });
  return `<section class="style-diary diary-book" aria-labelledby="mirror-title">
    <div class="diary-cover">
      <div class="diary-spread${flipCls}" data-diary-spread>
        <div class="diary-leaf diary-left">
          <header class="diary-leaf-head">
            <h2 id="mirror-title">${e(t('profile.diaryTitle', 'Weekly Style Diary'))}</h2>
            <span class="diary-range">${e(range)}</span>
          </header>
          <ol class="diary-week diary-week-left">${leftDays}</ol>
          <footer class="diary-leaf-foot diary-foot-desktop">
            <button type="button" class="diary-turn" data-action="diary-prev" ${canPrev ? '' : 'disabled'} aria-label="${e(t('profile.prevWeek', 'Previous week'))}">${e(t('profile.earlier', '‹ Earlier'))}</button>
            <span class="diary-folio">${e(folio)}</span>
          </footer>
        </div>
        <div class="diary-spine" aria-hidden="true"></div>
        <div class="diary-leaf diary-right">
          <header class="diary-leaf-head diary-leaf-head-right">
            <span class="diary-page-no">${e(t('profile.spreadOf', 'Spread {page} of {total}', { page: pageNo, total: totalPages }))}</span>
            <span class="diary-count">${e(tCount(photos.length, 'totalFit', 'total fit'))}</span>
          </header>
          <ol class="diary-week diary-week-right">${rightDays}</ol>
          <footer class="diary-leaf-foot diary-leaf-foot-right">
            <button type="button" class="diary-turn diary-turn-mobile-prev" data-action="diary-prev" ${canPrev ? '' : 'disabled'} aria-label="${e(t('profile.prevWeek', 'Previous week'))}">${e(t('profile.earlier', '‹ Earlier'))}</button>
            <span class="diary-folio">${e(folio)}</span>
            <button type="button" class="diary-turn" data-action="diary-next" ${canNext ? '' : 'disabled'} aria-label="${e(t('profile.nextWeek', 'Next week'))}">${e(t('profile.later', 'Later ›'))}</button>
          </footer>
        </div>
      </div>
    </div>
  </section>`;
}

function historyPanel(votes) {
  if (!votes.length) return `<div class="empty-state profile-empty">${closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' })}<strong>${e(t('profile.historyEmptyTitle', 'Your next favorite is one vote away.'))}</strong><span>${e(t('profile.historyEmptySub', 'Last 7 days of picks.'))}</span><button class="button primary" data-view="Battle">${e(t('profile.judgeClashes', 'Judge clashes'))} ${I('Arrow', 15)}</button></div>`;
  return `<div class="duel-feed">${votes.slice(0, 12).map((vote, index) => {
    const photo = vote.winnerImage || firstPhoto(vote.winnerPieces); const other = vote.loserImage || firstPhoto(vote.loserPieces);
    const wName = tDynamic(vote.winner);
    const lName = tDynamic(vote.loser);
    const wOutfit = vote.winnerOutfit ? tDynamic(vote.winnerOutfit) : '';
    const lOutfit = vote.loserOutfit ? tDynamic(vote.loserOutfit) : t('profile.theirRival', 'their rival');
    const theme = vote.theme ? tDynamic(vote.theme) : '';
    return `<article class="duel-row deal" style="--i:${Math.min(index, 8)}">
      <div class="duel-pair"><figure class="duel-side is-pick">${photo ? `<img src="${e(photo)}" alt="" loading="lazy">` : initial(wName)}<figcaption>${e(wName)}</figcaption><span class="duel-voted">${e(t('profile.youPicked', 'You picked'))}</span></figure><span class="duel-vs" aria-hidden="true">VS</span><figure class="duel-side">${other ? `<img src="${e(other)}" alt="" loading="lazy">` : initial(lName)}<figcaption>${e(lName)}</figcaption></figure></div>
      <div class="duel-info"><span class="duel-when">${theme ? `${e(theme)} · ` : ''}${e(formatRelativeTime(vote.date))}</span><h3>${e(t('profile.over', '{winner} over {loser}', { winner: wName, loser: lName }))}</h3><p>${wOutfit ? e(t('profile.outfitOver', '{winner} over {loser}', { winner: wOutfit, loser: lOutfit })) : e(t('profile.crownedLook', "You crowned {winner}'s look.", { winner: wName }))}</p></div>
      <div class="duel-tags">${vote.feedback ? `<span class="duel-chip is-good">${I('Check', 13)} ${e(tRule(vote.feedback))}</span>` : `<span class="duel-chip">${e(t('profile.noCritique', 'No critique'))}</span>`}<span class="duel-chip is-win">${I('Trophy', 13)} ${e(t('profile.yourPick', 'Your pick'))}</span></div>
    </article>`;
  }).join('')}</div><p class="duel-window">${I('Arrow', 14)} ${e(t('profile.rollingWindow', 'Rolling 7-day window. Older votes drop off to keep the feed fresh.'))}${votes.length > 12 ? ` <button class="text-link" data-view="Vote History">${e(t('profile.seeAll', 'SEE ALL {n}', { n: votes.length }))} ${I('Arrow', 13)}</button>` : ''}</p>`;
}

function looksPanel(mine) {
  const results = S.store.settledResults || [];
  const STATUS = {
    open: t('profile.statusOpen', 'Taking entries'),
    voting: t('profile.statusVoting', 'In voting'),
    settled: t('profile.statusSettled', 'Settled'),
  };
  const looks = mine.length ? `<div class="duel-feed">${mine.map((entry, index) => {
    const place = (S.store.leaderboard || []).indexOf(entry.id) + 1;
    const ranked = entry.matches >= S.store.rankedMatches && place > 0; const photo = entry.image || firstPhoto(entry.pieces);
    const theme = tDynamic(entry.theme);
    return `<article class="duel-row look-row deal" id="look-${e(entry.id)}" style="--i:${Math.min(index, 8)}"><button class="card-hit" data-modal="look" data-id="${e(entry.id)}" data-cursor="VIEW" aria-label="${e(t('profile.viewLook', 'View {outfit}', { outfit: entry.outfit }))}"></button>
      <figure class="duel-side is-pick" data-grow>${photo ? `<img src="${e(photo)}" alt="" loading="lazy">` : initial(entry.outfit)}<figcaption>${e(entry.number)}</figcaption></figure>
      <div class="duel-info"><span class="duel-when">${e(theme)} · ${e(STATUS[entry.challenge_status] || t('profile.statusEntered', 'Entered'))}${entry.entered ? ` · ${e(formatMonthDay(entry.entered))}` : ''}</span><h3>${e(entry.outfit)}</h3><p>${e(tCount(entry.matches, 'match', 'match', 'matches'))} · ${e(tCount(entry.votes || 0, 'vote', 'vote'))}</p></div>
      <div class="duel-tags"><span class="duel-chip is-win">${e(t('profile.ratingChip', 'Rating {elo}', { elo: entry.elo }))}</span><span class="duel-chip">${e(ranked ? t('profile.rankOnBoard', '#{place} on the board', { place }) : tCount(Math.max(0, S.store.rankedMatches - entry.matches), 'toRank', 'to rank', 'to rank'))}</span></div></article>`;
  }).join('')}</div>` : `<div class="empty-state profile-empty">${closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' })}<strong>${e(t('profile.looksEmptyTitle', 'No looks on the runway yet.'))}</strong><span>${e(t('profile.looksEmptySub', 'Enter a challenge to get your first rating.'))}</span><button class="button primary" data-view="Battle">${e(t('profile.enterClash', 'Enter a clash'))} ${I('Arrow', 15)}</button></div>`;
  const settled = results.length ? `<div class="subsection-head profile-subhead"><h2>${e(t('profile.settledResults', 'Settled results'))}</h2></div><div class="settled-list">${results.map((row) => settledCard(row, 22)).join('')}</div>` : '';
  return looks + settled;
}

export { earnAuraBody, profilePage, styleDiary };
