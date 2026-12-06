import { S, enterOpen, closetOpen } from '../state.js';
import { e, I, sparkle, plural, avatar } from '../lib/ui.js';
import { challengeCard, countdown, lobbyOf } from './challenges.js';
import { duelLocked } from './modals.js';
import { tutorialCommentScene, tutorialPair } from './tutorial.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';

// The server ranks every votable pair (server/aura/matchmaking.py). Here we
// only take the ones this session hasn't voted on or skipped yet.
function openPairs() {
  const data = S.store;
  if (!data) return [];
  const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
  const done = new Set([...(data.votes || []), ...(data.skippedPairs || [])]);
  return (data.matchups || [])
    .map((pair) => ({ left: byId.get(pair.left), right: byId.get(pair.right), pairKey: pair.pairKey }))
    .filter((pair) => pair.left && pair.right && !done.has(pair.pairKey))
    // a challenge picked in Explore goes first (a stable sort keeps the server's order otherwise)
    .sort((a, b) => Number(b.left.challenge_id === S.focusChallenge) - Number(a.left.challenge_id === S.focusChallenge));
}

// Practice runway: AI-generated event looks (server/aura/practice.py), offered while fewer than two real duels are open.
// A player whose own look is waiting sees that (and the invite button) instead.
function practicePairs() {
  const data = S.store; const looks = data?.practiceLooks || {};
  if ((data?.entries || []).some((entry) => entry.user_id === data.userId && entry.challenge_status !== 'settled')) return [];
  const done = new Set([...(data?.practiceVotes || []), ...(data?.skippedPairs || [])]);
  const look = (id) => looks[id] && { id, name: looks[id].title, outfit: looks[id].event, image: looks[id].image, elo: 1000, practice: true };
  return (data?.practice || [])
    .map((pair) => ({ left: look(pair.left), right: look(pair.right), pairKey: pair.pairKey, practice: true }))
    .filter((pair) => pair.left && pair.right && !done.has(pair.pairKey));
}

const getMatchup = () => tutorialPair() || openPairs()[0] || practicePairs()[0] || null;

const entriesById = (ids = []) => {
  const byId = new Map((S.store.entries || []).map((entry) => [entry.id, entry]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
};

// the brass frame over a look; the knobs are their own piece, so stretching the sides never squashes them
const mirrorArt = '<span class="mirror-art" aria-hidden="true"></span><span class="mirror-knobs" aria-hidden="true"></span>';

// Voters judge the mirror photo; the pieces are revealed only once the battle is settled.
// Entries without a photo (older ones not yet blurred) fall back to their pieces board.
function outfitBoard(entry, side) {
  const pieces = entry.image ? [] : (entry.pieces || []).slice(0, 4);
  const place = pieces.length ? pieces.map((piece) => `<span class="board-piece">${piece.image_url ? `<img src="${e(piece.image_url)}" alt="" draggable="false" decoding="async">` : ''}<small>${e(piece.name)}</small></span>`).join('') : '<span class="board-neutral"><small>Look details</small></span>';
  return `<article class="duel-card duel-card-${side}" data-side="${side}" aria-label="${e(entry.name)}: ${e(entry.outfit)}"><div class="duel-image">${entry.image ? `<img class="duel-fill" src="${e(entry.image)}" alt="" draggable="false" decoding="async" aria-hidden="true" data-no-develop><img class="duel-photo" src="${e(entry.image)}" alt="" draggable="false" decoding="async">${entry.practice || entry.sample ? '' : `<button class="duel-zoom" data-modal="zoom" data-id="${e(entry.id)}" aria-label="See ${e(entry.name)}’s look full size">${I('Expand', 16)}</button>`}` : `<div class="fit-board ${pieces.length ? `fit-${Math.min(4, pieces.length)}` : 'fit-neutral'}">${place}</div>`}</div><div class="duel-card-foot"><span class="voter-avatar">${e((entry.name || '?')[0].toUpperCase())}</span>${entry.practice || entry.sample ? `<span class="practice-name"><strong>${e(entry.name)}</strong><small><span class="piece-of">${e(entry.outfit)} · </span>${entry.sample ? 'Sample look' : 'AI-generated'}</small></span>` : `<strong>${e(entry.name)}${entry.isOwn ? ' <em class="own-tag">you</em>' : ''}</strong>`}</div>${mirrorArt}<span class="vote-stamp" aria-hidden="true">${sparkle()}Chosen</span></article>`;
}

// Nothing to judge: one big mirror in the middle of the wall, showing the player's own camera.
function mirrorStage() {
  const act = (action, label, kind = 'primary') => `<button class="button ${kind}" type="button" data-action="${action}">${label}</button>`;
  const controls = S.mirrorShot
    ? `${act('mirror-enter', `Enter a clash ${I(enterOpen() ? 'Arrow' : 'Lock', 14)}`)}${closetOpen() ? '<button class="button ghost" type="button" data-modal="daily-fit">Today’s fit</button>' : ''}${act('mirror-retake', 'Retake', 'ghost')}`
    : S.mirrorCam === 'live' ? `<button class="button primary" type="button" data-action="mirror-snap" ${S.mirrorCount ? 'disabled' : ''}>Snap</button>`
      : `<button class="button primary" type="button" data-action="mirror-open" ${S.mirrorCam === 'starting' ? 'disabled' : ''}>Open mirror</button>${S.mirrorCam === 'denied' ? '<p class="mirror-off" role="status">Camera is off.</p>' : ''}`;
  return `<div class="big-mirror"><div class="mirror-glass" id="mirror-glass" data-mirror data-keep></div>${mirrorArt}${S.mirrorCount ? `<b class="mirror-count" role="status">${S.mirrorCount}</b>` : ''}</div><div class="mirror-controls">${controls}</div>`;
}

function liveStage(pair) {
  const lane = (entry, side, action, number, cls) => `<div class="duel-lane lane-${side}">${outfitBoard(entry, side === 'left' ? 'back' : 'front')}<button class="vote-pick ${cls}" data-action="${action}" aria-label="Vote: pick look ${number}, ${e(entry.name)}">${side === 'left' ? `<kbd aria-hidden="true">${I('Arrow', 15, 'flip')}</kbd>` : ''}<span class="pick-long">Pick look ${number}</span><span class="pick-short">Vote</span>${side === 'right' ? `<kbd aria-hidden="true">${I('Arrow', 15)}</kbd>` : ''}</button></div>`;
  const practice = duelHead(pair);
  return `${practice}<div class="duel-stage ${S.dealIn ? 'deal-in' : ''}" id="duel-${e(pair.pairKey)}" data-drag="none">${lane(pair.left, 'left', 'vote-left', '01', 'vote-no')}<div class="vs-burst" aria-hidden="true"><i class="vs-glow"></i><span>VS</span></div>${lane(pair.right, 'right', 'vote-right', '02', 'vote-yes')}</div>${S.lastPick || pair.tutorial ? '' : '<p class="arena-hint"><span>Double-tap or drag a look to pick it</span><span class="hint-keys">or press <kbd>←</kbd> <kbd>→</kbd></span></p>'}`;
}

// The theme the two looks answer, centred above the stage, with what kind of duel it is.
function duelHead(pair) {
  const challenge = pair.tutorial || pair.practice ? null : (S.store.challenges || []).find((row) => row.id === pair.left.challenge_id);
  const theme = pair.tutorial ? pair.theme : pair.practice ? pair.left.outfit : challenge?.theme;
  // Only the theme names a clash here; a challenge's own title is not shown.
  const kind = pair.tutorial ? `Tutorial clash · ${pair.round + 1} of 3` : pair.practice ? 'Practice runway · AI-made looks' : 'Theme';
  const label = theme ? `${String(theme)[0].toUpperCase()}${String(theme).slice(1)}` : ''; // duels store "night out"
  return label ? `<header class="duel-head"><span>${e(kind)}</span><strong>${e(label)}</strong></header>` : '';
}

// How far along the duel is, and when entries close.
function waitingCopy(own) {
  const row = (S.store.lobby || {})[own?.challenge_id] || {};
  const challenge = (S.store.challenges || []).find((item) => item.id === own?.challenge_id);
  const looks = row.looks ?? null; const needed = row.needed ?? null;
  const progress = looks == null || needed == null ? 'Waiting for a challenger.'
    : needed > 0 ? `${looks} of ${looks + needed} looks in.` : 'Live. Players are judging it.';
  // label by the field it counts down to: entries closing, or the whole battle ending
  const future = (iso) => iso && Date.parse(iso) > Date.now();
  const [label, close] = future(challenge?.entries_close_at) ? ['Entries close in', challenge.entries_close_at] : future(challenge?.ends_at) ? ['Ends in', challenge.ends_at] : [];
  return `${progress}${close ? `<br>${label} <b data-ends="${e(close)}">${countdown(close)}</b>` : ''}`;
}

// The Clash wall's leaderboard: the top ranked looks, with a way to the whole list.
function hallOfMirrors() {
  const need = S.store.rankedMatches ?? 0;
  const rows = entriesById(S.store.leaderboard).filter((entry) => entry.matches >= need).slice(0, 5);
  if (!rows.length) return '';
  const list = rows.map((entry, index) => `<li><button type="button" data-modal="look" data-id="${e(entry.id)}" aria-label="View ${e(entry.outfit)} by ${e(entry.name)}"><b>${String(index + 1).padStart(2, '0')}</b><span class="hall-face">${avatar(entry.image, entry.name)}</span><span class="hall-name"><strong>${e(entry.name)}</strong><small>${e(entry.outfit)}</small></span><em>${entry.elo}</em></button></li>`).join('');
  return `<div class="scene-copy hall-of-mirrors"><h2>Hall of Mirrors</h2><ol>${list}</ol><div class="scene-actions"><button class="button ghost" data-view="Leaderboard">See all ${I('Arrow', 14)}</button></div></div>`;
}

function runwaySide(own, copy) {
  return `<aside class="runway-side" aria-label="Your look"><div class="runway-look">${own.image ? `<img src="${e(own.image)}" alt="${e(own.name)}: ${e(own.outfit)}" draggable="false" decoding="async">` : ''}</div><div class="runway-text"><strong class="runway-title">${copy[0]}</strong><span>${copy[1]}</span><div class="scene-actions">${copy[2]}</div></div></aside>`;
}

function scene(mode, own) {
  const copy = {
    waiting: own?.isLive ? ['Your look is in a live duel.', 'The crowd is judging it now.',
      `<button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 14)}</button>`]
      : ['Your look is on the runway.', waitingCopy(own), `<button class="button primary" data-action="share-challenge" data-id="${e(own?.challenge_id)}">Invite a challenger ${I('Arrow', 14)}</button><button class="button ghost" data-view="Explore">Explore challenges</button>`],
    empty: ['Nothing to judge yet.', enterOpen() ? 'Enter a clash below, or take a lesson.' : 'Take a lesson.', `<button class="button primary" data-view="Learn">Take a lesson ${I('Arrow', 14)}</button>`],
    done: ['Every clash judged.', `You made ${plural(S.sessionPicks, 'pick')} this session.`, (S.store.voteHistory || []).length ? `<button class="button primary" data-view="Vote History">See your picks ${I('Arrow', 14)}</button><button class="button ghost" data-view="Explore">Explore challenges</button>` : `<button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 14)}</button>`],
  }[mode];
  const main = mode === 'waiting' ? ['Nothing to judge yet.', enterOpen() ? 'Enter a clash below, or take a lesson.' : 'Take a lesson.', `<button class="button primary" data-view="Learn">Take a lesson ${I('Arrow', 14)}</button>`] : copy;
  const face = closet2dTag(mode === 'done' ? EXPRESSIONS.judged : EXPRESSIONS.empty, { kind: 'c2-spot' });
  const hall = mode === 'done' ? '' : hallOfMirrors();
  const words = hall || `<div class="scene-copy">${face}<h2>${main[0]}</h2><p>${main[1]}</p><div class="scene-actions">${main[2]}</div></div>`;
  // waiting reads as an empty Clash (the mirror in the middle); the runway look is a side card
  const side = mode === 'waiting' ? runwaySide(own, copy) : '';
  return `<div class="arena-scene is-mirror is-${mode}">${mirrorStage()}${words.replaceAll('button primary', 'button ghost')}${side}</div>`;
}

// The Style School rule tags; the database accepts these (and 'theme' on older critiques).
const TAGS = ['Color', 'Proportion', 'Silhouette', 'Fit', 'Occasion'];

// After a pick on a real look: the chosen look, then why. Chips are the tags, the box is the note;
// either one sends. The next duel waits for Send or Skip.
function commentScene() {
  const pick = S.commentPick; if (!pick) return '';
  const chips = TAGS.map((tag) => { const key = tag.toLowerCase(); return `<button type="button" data-action="comment-tag" data-tag="${key}" aria-pressed="${pick.tags.includes(key)}">${tag}</button>`; }).join('');
  return `<div class="arena-scene is-waiting is-comment"><div class="duel-lane lane-left">${outfitBoard(pick.winner, 'back')}</div><div class="scene-copy"><h2>Why ${e(pick.winner.name)}’s look?</h2><form class="comment-form" id="vote-comment-form"><div class="comment-chips" role="group" aria-label="Quick reasons">${chips}</div><label class="sr-only" for="vote-comment">Your comment</label><textarea id="vote-comment" name="comment" rows="2" maxlength="300" placeholder="e.g. The coat makes it">${e(pick.body)}</textarea><div class="comment-actions"><button class="button primary" type="submit">Send ${I('Arrow', 15)}</button><button class="button ghost" type="button" data-action="comment-skip">Skip</button><small class="comment-reward">+${S.store.today?.critiqueReward || 1} AURA</small></div></form></div></div>`;
}

// What your last pick did: your run of picks that agree with the crowd, and the comment you sent.
// It sits where the hint was, so the next duel is never covered.
function pickRow() {
  const last = S.lastPick; if (!last) return '';
  const combo = S.combo >= 2 ? `<span class="combo-badge ${[3, 5, 10].includes(S.combo) ? 'is-milestone' : ''}" aria-label="${S.combo} picks in a row with the crowd"><b>×${S.combo}</b><small>in sync</small></span>` : '';
  const tags = last.noted ? `<span class="pick-tags is-sent">${I('Check', 14)} Noted${last.tags.length ? `: ${e(last.tags.join(', '))}` : ''}</span>` : '';
  return combo || tags ? `<div class="pick-row" id="pick-${e(last.voteId)}" role="status">${combo}${tags}</div>` : '';
}

// Under the duel: the clashes a player can enter now (Explore folded into the Clash tab).
function openClashes() {
  const open = (S.store.challenges || []).filter((row) => row.status !== 'settled' && !lobbyOf(row.id).stalled);
  const create = duelLocked() ? '' : `<button class="button ghost" data-modal="new-challenge">${I('Plus', 14)} Create a clash</button>`;
  return `<section class="clash-lobby lobby-board" aria-labelledby="clash-lobby-title"><div class="lobby-board-head"><h2 id="clash-lobby-title">Open clashes</h2><div class="arena-actions"><button class="button ghost lobby-search" data-action="search" aria-label="Search challenges">${I('Search', 18)}</button>${create}${open.length > 4 ? `<button class="text-link" data-view="Challenges">See all ${I('Arrow', 14)}</button>` : ''}</div></div>${open.length ? `<div class="challenge-list">${open.slice(0, 4).map((row, index) => challengeCard(row, index)).join('')}</div>` : `<p class="clash-lobby-empty">${sparkle()}New themes open every week.</p>`}</section>`;
}

function battlePage() {
  const pair = getMatchup();
  // a look in a settled challenge is no longer on the runway
  const live = pair ? [] : (S.store.entries || []).filter((entry) => entry.user_id === S.store.userId && entry.challenge_status !== 'settled');
  const mine = live.find((entry) => entry.challenge_id === S.focusChallenge) || live[0] || null;
  const own = mine && { ...mine, isLive: Boolean((S.store.challenges || []).find((challenge) => challenge.id === mine.challenge_id)?.live) };
  const mode = pair ? 'live' : S.sessionPicks ? 'done' : own ? 'waiting' : 'empty';

  const onWall = !S.tutorialPick && !S.commentPick && (mode === 'empty' || mode === 'done' || mode === 'waiting');

  return `<div class="page battle-page">
    <h1 class="sr-only">Fit Clash Battle</h1>
    <section class="arena is-${S.tutorialPick || S.commentPick ? 'waiting is-comment' : mode}${onWall ? ' is-mirrored' : ''}" aria-label="Clash">${S.tutorialPick ? tutorialCommentScene(outfitBoard) : S.commentPick ? commentScene() : `${pair ? liveStage(pair) : scene(mode, own)}${pair?.tutorial ? '' : pickRow()}`}</section>
    ${S.tutorialPick || S.commentPick ? '' : openClashes()}
  </div>`;
}

export { getMatchup, entriesById, outfitBoard, battlePage };
