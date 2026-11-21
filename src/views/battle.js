import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';
import { countdown } from './challenges.js';
import { duelLocked } from './modals.js';
import { tutorialCommentScene, tutorialPair } from './tutorial.js';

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

// Voters judge the mirror photo; the pieces are revealed only once the battle is settled.
// Entries without a photo (older ones not yet blurred) fall back to their pieces board.
function outfitBoard(entry, side) {
  const pieces = entry.image ? [] : (entry.pieces || []).slice(0, 4);
  const place = pieces.length ? pieces.map((piece) => `<span class="board-piece">${piece.image_url ? `<img src="${e(piece.image_url)}" alt="" draggable="false" decoding="async">` : ''}<small>${e(piece.name)}</small></span>`).join('') : '<span class="board-neutral"><small>Look details</small></span>';
  return `<article class="duel-card duel-card-${side}" data-side="${side}" aria-label="${e(entry.name)}: ${e(entry.outfit)}"><div class="duel-image">${entry.image ? `<img class="duel-fill" src="${e(entry.image)}" alt="" draggable="false" decoding="async" aria-hidden="true" data-no-develop><img class="duel-photo" src="${e(entry.image)}" alt="" draggable="false" decoding="async">${entry.practice || entry.sample ? '' : `<button class="duel-zoom" data-modal="zoom" data-id="${e(entry.id)}" aria-label="See ${e(entry.name)}’s look full size">${I('Expand', 16)}</button>`}` : `<div class="fit-board ${pieces.length ? `fit-${Math.min(4, pieces.length)}` : 'fit-neutral'}">${place}</div>`}</div><div class="duel-card-foot"><span class="voter-avatar">${e((entry.name || '?')[0].toUpperCase())}</span>${entry.practice || entry.sample ? `<span class="practice-name"><strong>${e(entry.name)}</strong><small>${e(entry.outfit)} · ${entry.sample ? 'Sample look' : 'AI-generated'}</small></span>` : `<strong>${e(entry.name)}${entry.isOwn ? ' <em class="own-tag">you</em>' : ''}</strong>`}</div><span class="vote-stamp" aria-hidden="true">${sparkle()}Chosen</span></article>`;
}

// an empty spot on the runway, waiting for a look
const ghostFrame = (label, side) => `<div class="ghost-frame ghost-${side}" aria-hidden="true">${sparkle()}<span>${e(label)}</span></div>`;

function liveStage(pair) {
  const lane = (entry, side, action, number, cls) => `<div class="duel-lane lane-${side}">${outfitBoard(entry, side === 'left' ? 'back' : 'front')}<button class="vote-pick ${cls}" data-action="${action}" aria-label="Pick look ${number}, ${e(entry.name)}">${side === 'left' ? `<kbd aria-hidden="true">${I('Arrow', 15, 'flip')}</kbd>` : ''}<span>Pick look ${number}</span>${side === 'right' ? `<kbd aria-hidden="true">${I('Arrow', 15)}</kbd>` : ''}</button></div>`;
  const practice = duelHead(pair);
  return `${practice}<div class="duel-stage ${S.dealIn ? 'deal-in' : ''}" id="duel-${e(pair.pairKey)}" data-drag="none">${lane(pair.left, 'left', 'vote-left', '01', 'vote-no')}<div class="vs-burst" aria-hidden="true"><i class="vs-glow"></i><span>VS</span></div>${lane(pair.right, 'right', 'vote-right', '02', 'vote-yes')}</div>${S.lastPick || pair.tutorial ? '' : '<p class="arena-hint"><span>Double-tap or drag a look to pick it</span><span class="hint-keys">or press <kbd>←</kbd> <kbd>→</kbd></span></p>'}`;
}

// The theme the two looks answer, centred above the stage, with what kind of duel it is.
function duelHead(pair) {
  const challenge = pair.tutorial || pair.practice ? null : (S.store.challenges || []).find((row) => row.id === pair.left.challenge_id);
  const theme = pair.tutorial ? pair.theme : pair.practice ? pair.left.outfit : challenge?.theme;
  const kind = pair.tutorial ? `Tutorial clash · ${pair.round + 1} of 3` : pair.practice ? 'Practice runway · AI-made looks' : challenge?.title && challenge.title.toLowerCase() !== String(theme || '').toLowerCase() ? challenge.title : 'Theme';
  return theme ? `<header class="duel-head"><span>${e(kind)}</span><strong>${e(theme)}</strong></header>` : '';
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

function scene(mode, own) {
  const copy = {
    waiting: own?.isLive ? ['Your look is in a live duel.', 'The crowd is judging it now.',
      `<button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 14)}</button>`]
      : ['Your look is on the runway.', waitingCopy(own), `<button class="button primary" data-action="share-challenge" data-id="${e(own?.challenge_id)}">Invite a challenger ${I('Arrow', 14)}</button><button class="button ghost" data-view="Explore">Explore challenges</button>`],
    empty: ['The runway is empty.', 'Two looks make a duel.', `<button class="button primary" data-view="Explore">Find a challenge ${I('Arrow', 14)}</button>${duelLocked() ? '' : `<button class="button ghost" data-modal="new-challenge">${I('Plus', 14)} Create a duel</button>`}`],
    done: ['Every duel judged.', `You made ${plural(S.sessionPicks, 'pick')} this session.`, (S.store.voteHistory || []).length ? `<button class="button primary" data-view="Vote History">See your picks ${I('Arrow', 14)}</button><button class="button ghost" data-view="Explore">Explore challenges</button>` : `<button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 14)}</button>`],
  }[mode];
  const words = `<div class="scene-copy"><h2>${copy[0]}</h2><p>${copy[1]}</p><div class="scene-actions">${copy[2]}</div></div>`;
  if (mode === 'waiting') return `<div class="arena-scene is-waiting"><div class="duel-lane lane-left">${outfitBoard({ ...own, isOwn: true }, 'back')}</div>${words}</div>`;
  return `<div class="arena-scene is-${mode}">${ghostFrame('Look 01', 'left')}${words}${ghostFrame('Look 02', 'right')}</div>`;
}

const VERDICT = { first: 'You judged it first', with: 'With the crowd', split: 'Dead even', against: 'Against the crowd' };
const TAGS = ['Color', 'Fit', 'Theme'];

// What your last pick did: the real crowd split, your run of picks that agree with the crowd,
// and three one-tap tags for why. It sits where the hint was, so the next duel is never covered.
function pickRow() {
  const last = S.lastPick; if (!last) return '';
  const split = last.split;
  const result = !split ? '<span class="pick-split is-first"><strong>Your pick is in</strong></span>'
    : split.verdict === 'first' ? `<span class="pick-split is-first"><strong>${VERDICT.first}</strong></span>`
      : `<span class="pick-split is-${split.verdict}"><strong><b data-tween="${split.percent}" data-from="0">${split.percent}</b>%<span class="pick-words"> made your pick</span></strong><small>${VERDICT[split.verdict]}</small><i aria-hidden="true" style="--fill:${(split.percent / 100).toFixed(2)}"></i></span>`;
  const combo = S.combo >= 2 ? `<span class="combo-badge ${[3, 5, 10].includes(S.combo) ? 'is-milestone' : ''}" aria-label="${S.combo} picks in a row with the crowd"><b>×${S.combo}</b><small>in sync</small></span>` : '';
  const tags = last.tag ? `<span class="pick-tags is-sent">${I('Check', 14)} Noted: ${e(last.tag)}</span>`
    : last.canTag ? `<span class="pick-tags"><span>Why ${e(last.name)}’s look?</span>${TAGS.map((tag) => `<button data-action="critique-tag" data-tag="${tag.toLowerCase()}">${tag}</button>`).join('')}<small>+${S.store.today?.critiqueReward || 1}</small></span>` : '';
  return `<div class="pick-row" id="pick-${e(last.voteId)}" role="status">${result}${combo}${tags}</div>`;
}

function battlePage() {
  const pair = getMatchup();
  // a look in a settled challenge is no longer on the runway
  const live = pair ? [] : (S.store.entries || []).filter((entry) => entry.user_id === S.store.userId && entry.challenge_status !== 'settled');
  const mine = live.find((entry) => entry.challenge_id === S.focusChallenge) || live[0] || null;
  const own = mine && { ...mine, isLive: Boolean((S.store.challenges || []).find((challenge) => challenge.id === mine.challenge_id)?.live) };
  const mode = pair ? 'live' : S.sessionPicks ? 'done' : own ? 'waiting' : 'empty';

  return `<div class="page battle-page">
    <h1 class="sr-only">Fit Clash Battle</h1>
    <section class="arena is-${S.tutorialPick ? 'waiting' : mode}" aria-label="Duel">${S.tutorialPick ? tutorialCommentScene(outfitBoard) : `${pair ? liveStage(pair) : scene(mode, own)}${pair?.tutorial ? '' : pickRow()}`}</section>
  </div>`;
}

export { getMatchup, entriesById, outfitBoard, battlePage };
