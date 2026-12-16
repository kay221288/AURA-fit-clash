import { S, voteOpen } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';
import { countdown, lobbyButton, lobbyOf } from './challenges.js';
import { duelLocked } from './modals.js';
import { currentStep, duelStep, tutorialCommentScene, tutorialPair } from './tutorial.js';

// The server ranks every votable pair (server/aura/matchmaking.py). Here we
// only take the ones this session hasn't voted on or skipped yet.
function allOpenPairs() {
  const data = S.store;
  if (!data || !voteOpen()) return [];
  const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
  const done = new Set([...(data.votes || []), ...(data.skippedPairs || [])]);
  return (data.matchups || [])
    .map((pair) => ({ left: byId.get(pair.left), right: byId.get(pair.right), pairKey: pair.pairKey }))
    .filter((pair) => pair.left && pair.right && !done.has(pair.pairKey))
    // a challenge picked on the wall goes first (a stable sort keeps the server's order otherwise)
    .sort((a, b) => Number(b.left.challenge_id === S.focusChallenge) - Number(a.left.challenge_id === S.focusChallenge));
}

function matchesGenderFilter(pair, filter) {
  if (!filter || filter === 'all') return true;
  const scope = pair.left.gender_scope || pair.right.gender_scope || 'all';
  if (scope === filter) return true;
  return pair.left.gender === filter && pair.right.gender === filter;
}

function openPairs() {
  return allOpenPairs().filter((pair) => matchesGenderFilter(pair, S.clashGender));
}

// Practice runway: AI-generated event looks (server/aura/practice.py), offered while fewer than two real duels are open.
// A player whose own look is waiting sees that (and the invite button) instead.
function practicePairs() {
  const data = S.store; const looks = data?.practiceLooks || {};
  const cap = data?.today?.practiceVoteCap ?? 3;
  const used = data?.today?.practiceVotes ?? 0;
  if (used >= cap) return [];
  if ((data?.entries || []).some((entry) => entry.user_id === data.userId && entry.challenge_status !== 'settled')) return [];
  const done = new Set([...(data?.practiceVotes || []), ...(data?.skippedPairs || [])]);
  const look = (id) => looks[id] && { id, name: looks[id].title, outfit: looks[id].event, image: looks[id].image, elo: 1000, practice: true };
  return (data?.practice || [])
    .map((pair) => ({ left: look(pair.left), right: look(pair.right), pairKey: pair.pairKey, theme: pair.theme || look(pair.left)?.outfit, practice: true }))
    .filter((pair) => pair.left && pair.right && !done.has(pair.pairKey));
}

// A tutorial step that enters or creates a clash needs the wall, where those buttons live; voting waits.
const wallForced = () => currentStep()?.key === 'enter' || ['create', 'own'].includes(duelStep()?.key);
const getMatchup = () => tutorialPair() || (wallForced() ? null : openPairs()[0] || practicePairs()[0] || null);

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
  return `<article class="duel-card duel-card-${side}" data-side="${side}" tabindex="0" role="button" aria-label="Vote for ${e(entry.name)}: ${e(entry.outfit)}"><div class="duel-image">${entry.image ? `<img class="duel-fill" src="${e(entry.image)}" alt="" draggable="false" decoding="async" aria-hidden="true" data-no-develop><img class="duel-photo" src="${e(entry.image)}" alt="" draggable="false" decoding="async">` : `<div class="fit-board ${pieces.length ? `fit-${Math.min(4, pieces.length)}` : 'fit-neutral'}">${place}</div>`}</div><div class="duel-card-foot"><span class="voter-avatar">${e((entry.name || '?')[0].toUpperCase())}</span>${entry.sample ? `<span class="practice-name"><strong>${e(entry.name)}</strong><small><span class="piece-of">${e(entry.outfit)} · </span>Sample look</small></span>` : entry.practice ? `<span class="practice-name"><strong>${e(entry.name)}</strong><small>${e(entry.outfit)}</small></span>` : `<strong>${e(entry.name)}${entry.isOwn ? ' <em class="own-tag">you</em>' : ''}</strong>`}</div>${mirrorArt}${entry.image ? `<button type="button" class="duel-zoom" data-modal="zoom" data-id="${e(entry.id)}" aria-label="Enlarge ${e(entry.name)}’s look"><img src="/room/zoom-button.webp" alt="" width="30" height="30" draggable="false" data-no-develop></button>` : ''}<span class="vote-stamp" aria-hidden="true">${sparkle()}Chosen</span></article>`;
}

// Nothing to judge: one big mirror in the middle of the wall, showing the player's own camera.
function mirrorStage() {
  const act = (action, label, kind = 'primary') => `<button class="button ${kind}" type="button" data-action="${action}">${label}</button>`;
  const controls = S.mirrorShot
    ? act('mirror-retake', 'Retake', 'ghost') // the shot waits in S; an Enter button beside the mirror picks the clash
    : S.mirrorCam === 'live' ? `<button class="button primary" type="button" data-action="mirror-snap" ${S.mirrorCount ? 'disabled' : ''}>Snap</button>`
      : `<button class="button primary" type="button" data-action="mirror-open" ${S.mirrorCam === 'starting' ? 'disabled' : ''}>Open mirror</button>${S.mirrorCam === 'denied' ? '<p class="mirror-off" role="status">Camera is off.</p>' : ''}`;
  return `<div class="big-mirror${S.mirrorPondering ? ' is-pondering' : ''}"><div class="mirror-glass" id="mirror-glass" data-mirror data-keep></div>${mirrorArt}${S.mirrorCount ? `<b class="mirror-count" role="status">${S.mirrorCount}</b>` : ''}</div><div class="mirror-controls">${controls}</div>`;
}

const genderBar = () => {
  const active = S.clashGender || 'all';
  const opts = [['all', 'All'], ['female', 'Female'], ['male', 'Male']];
  return `<div class="clash-gender-bar" role="group" aria-label="Filter live clashes by gender">${opts.map(([val, label]) => `<button type="button" class="clash-gender-btn${active === val ? ' is-active' : ''}" data-action="clash-gender" data-id="${val}" aria-pressed="${active === val}">${label}</button>`).join('')}</div>`;
};

function liveStage(pair) {
  const lane = (entry, side) => `<div class="duel-lane lane-${side}">${outfitBoard(entry, side === 'left' ? 'back' : 'front')}</div>`;
  const practice = duelHead(pair);
  const switcher = !pair.tutorial && !pair.practice ? genderBar() : '';
  return `${practice}${switcher}<div class="duel-stage ${S.dealIn ? 'deal-in' : ''}" id="duel-${e(pair.pairKey)}" data-drag="none">${lane(pair.left, 'left')}<div class="vs-burst" aria-hidden="true"><i class="vs-glow"></i><span>VS</span></div>${lane(pair.right, 'right')}</div>`;
}

// The theme the two looks answer, centred above the stage, with what kind of duel it is.
function duelHead(pair) {
  const challenge = pair.tutorial || pair.practice ? null : (S.store.challenges || []).find((row) => row.id === pair.left.challenge_id);
  const theme = pair.tutorial ? pair.theme : pair.practice ? (pair.theme || pair.left.outfit) : challenge?.theme;
  // Only the theme names a clash here; a challenge's own title is not shown.
  const kind = pair.tutorial ? `Tutorial clash · ${pair.round + 1} of 3` : pair.practice ? 'Practice clash' : 'Theme';
  const label = theme ? `${String(theme)[0].toUpperCase()}${String(theme).slice(1)}` : ''; // duels store "night out"
  return label ? `<header class="duel-head"><span>${e(kind)}</span><strong>${e(label)}</strong></header>` : '';
}

// A clash's theme, capitalised ("night out" -> "Night out").
const themeName = (challenge) => { const theme = String(challenge?.theme || challenge?.title || ''); return theme ? theme[0].toUpperCase() + theme.slice(1) : 'Clash'; };

// The clock a clash runs on: entries closing, else the whole battle ending. app.js ticks [data-ends] every second.
function clock(challenge) {
  const future = (iso) => iso && Date.parse(iso) > Date.now();
  const close = future(challenge?.entries_close_at) ? challenge.entries_close_at : future(challenge?.ends_at) ? challenge.ends_at : '';
  return close ? `<b class="clash-time" data-ends="${e(close)}">${countdown(close)}</b>` : `<b class="clash-time">${e(challenge?.time || '')}</b>`;
}

// Left of the mirror: the clashes your fit is in that haven't settled.
function pendingList(mine) {
  if (!mine.length) return '';
  const byId = new Map((S.store.challenges || []).map((row) => [row.id, row]));
  const rows = mine.map((entry) => {
    const challenge = byId.get(entry.challenge_id);
    const fit = entry.image || (entry.pieces || []).find((piece) => piece.image_url)?.image_url;
    const invite = challenge?.live ? '' : `<button type="button" class="clash-row-act" data-action="share-challenge" data-id="${e(entry.challenge_id)}" aria-label="Invite a challenger to ${e(themeName(challenge))}">${I('Duel', 15)}</button>`;
    return `<li class="clash-row"><span class="clash-fit">${fit ? `<img src="${e(fit)}" alt="Your fit: ${e(entry.outfit || '')}" draggable="false" decoding="async">` : ''}</span><span class="clash-text"><strong>${e(themeName(challenge))}</strong>${challenge?.live ? '<small class="clash-live"><i class="live-dot" aria-hidden="true"></i>Live</small>' : ''}${clock(challenge)}</span>${invite}</li>`;
  }).join('');
  return `<section class="clash-list clash-pending" aria-labelledby="clash-pending-h"><h2 id="clash-pending-h">Pending</h2><ol>${rows}</ol></section>`;
}

// Right of the mirror: the clashes you can still enter.
function openList() {
  const open = (S.store.challenges || []).filter((row) => row.status !== 'settled' && !lobbyOf(row.id).stalled && lobbyOf(row.id).canEnter && !lobbyOf(row.id).entered);
  const scopeTag = (scope) => (scope === 'male' ? ' · Male' : scope === 'female' ? ' · Female' : ' · All genders');
  const rows = open.map((challenge) => `<li class="clash-row"><span class="clash-text"><strong>${e(themeName(challenge))}</strong><small class="clash-scope">${scopeTag(challenge.gender_scope)}</small>${clock(challenge)}</span>${lobbyButton(challenge, 'outline')}</li>`).join('');
  const create = duelLocked() ? '' : `<button class="button ghost" type="button" data-modal="new-challenge">${I('Plus', 14)} Create a duel</button>`;
  // the duel tutorial holds the wall until you create and enter; Later lets you go back to judging
  const later = duelStep() ? '<button class="button ghost" type="button" data-action="duel-tutorial-finish">Later</button>' : '';
  const more = `<div class="clash-list-foot">${create}${later}<button class="button ghost" type="button" data-view="Leaderboard">Leaderboard ${I('Arrow', 14)}</button></div>`;
  return `<section class="clash-list clash-open" id="clash-open" aria-labelledby="clash-open-h"><h2 id="clash-open-h">Enter</h2>${rows ? `<ol>${rows}</ol>` : '<p class="clash-none">No open clashes.</p>'}${more}</section>`;
}

// Nothing to judge: your pending clashes, the mirror, the clashes you can enter.
function scene(mode, mine) {
  return `<div class="arena-scene is-mirror is-${mode}">${pendingList(mine)}${mirrorStage()}${openList()}</div>`;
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

function battlePage() {
  const hasAnyLive = !wallForced() && allOpenPairs().length > 0;
  const filteredEmpty = hasAnyLive && S.clashGender !== 'all' && openPairs().length === 0;
  const pair = filteredEmpty ? null : getMatchup();
  // a look in a settled challenge is no longer on the runway
  const mine = pair || filteredEmpty ? [] : (S.store.entries || []).filter((entry) => entry.user_id === S.store.userId && entry.challenge_status !== 'settled')
    .sort((a, b) => Number(b.challenge_id === S.focusChallenge) - Number(a.challenge_id === S.focusChallenge));
  const mode = pair ? 'live' : filteredEmpty ? 'empty' : S.sessionPicks ? 'done' : mine.length ? 'waiting' : 'empty';

  const onWall = !S.tutorialPick && !S.commentPick && !filteredEmpty && (mode === 'empty' || mode === 'done' || mode === 'waiting');
  const emptyFilter = `<div class="clash-gender-empty">${genderBar()}<p>No ${e(S.clashGender)} clashes live right now.</p><button type="button" class="button primary" data-action="clash-gender" data-id="all">Show all clashes</button></div>`;

  return `<div class="page battle-page">
    <h1 class="sr-only">Fit Clash Battle</h1>
    <section class="arena is-${S.tutorialPick || S.commentPick ? 'waiting is-comment' : mode}${onWall ? ' is-mirrored' : ''}" aria-label="Clash">${S.tutorialPick ? tutorialCommentScene(outfitBoard) : S.commentPick ? commentScene() : filteredEmpty ? emptyFilter : `${pair ? liveStage(pair) : scene(mode, mine)}${pair?.tutorial ? '' : pickRow()}`}</section>
  </div>`;
}

export { getMatchup, entriesById, outfitBoard, battlePage };
