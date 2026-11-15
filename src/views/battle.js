import { S } from '../state.js';
import { e, I, sparkle, avatar, plural } from '../lib/ui.js';

// The server ranks every votable pair (server/aura/matchmaking.py). Here we
// only take the ones this session hasn't voted on or skipped yet.
function openPairs() {
  const data = S.store;
  if (!data) return [];
  const byId = new Map(data.entries.map((entry) => [entry.id, entry]));
  const done = new Set([...(data.votes || []), ...(data.skippedPairs || [])]);
  return (data.matchups || [])
    .map((pair) => ({ left: byId.get(pair.left), right: byId.get(pair.right), pairKey: pair.pairKey }))
    .filter((pair) => pair.left && pair.right && !done.has(pair.pairKey));
}

const getMatchup = () => openPairs()[0] || null;

const entriesById = (ids = []) => {
  const byId = new Map((S.store.entries || []).map((entry) => [entry.id, entry]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
};

const TASTE_GOAL = 20;

// Voters judge the mirror photo; the pieces are revealed only once the battle is settled.
// Entries without a photo (older ones not yet blurred) fall back to their pieces board.
function outfitBoard(entry, side) {
  const pieces = entry.image ? [] : (entry.pieces || []).slice(0, 4);
  const place = pieces.length ? pieces.map((piece) => `<span class="board-piece">${piece.image_url ? `<img src="${e(piece.image_url)}" alt="" draggable="false" decoding="async">` : ''}<small>${e(piece.name)}</small></span>`).join('') : '<span class="board-neutral"><small>Look details</small></span>';
  return `<article class="duel-card duel-card-${side}" data-side="${side}" aria-label="${e(entry.name)}: ${e(entry.outfit)}"><div class="duel-image"><span class="look-number">${side === 'back' ? 'Look 01' : 'Look 02'}</span><span class="tag-chip">${e(entry.theme)}</span>${entry.image ? `<img class="duel-photo" src="${e(entry.image)}" alt="" draggable="false" decoding="async">` : `<div class="fit-board ${pieces.length ? `fit-${Math.min(4, pieces.length)}` : 'fit-neutral'}">${place}</div>`}</div><div class="duel-card-foot"><span class="voter-avatar">${e((entry.name || '?')[0].toUpperCase())}</span><div><strong>${e(entry.name)}${entry.isOwn ? ' <em class="own-tag">you</em>' : ''}</strong><small>${e(entry.outfit)}</small></div><span class="elo-tag" title="${entry.matches >= S.store.rankedMatches ? 'Elo rating' : `Ranked after ${S.store.rankedMatches} matches`}">${entry.matches >= S.store.rankedMatches ? entry.elo : 'New'}</span></div><span class="vote-stamp" aria-hidden="true">${sparkle()}Chosen</span></article>`;
}

// an empty spot on the runway, waiting for a look
const ghostFrame = (label, side) => `<div class="ghost-frame ghost-${side}" aria-hidden="true">${sparkle()}<span>${e(label)}</span></div>`;

function scoreboard(mode, queue) {
  const status = { live: 'Live duel', waiting: 'Awaiting a challenger', empty: 'No duels yet', done: 'All duels judged' }[mode];
  const pips = Math.min(queue, 6);
  return `<div class="arena-board"><span class="arena-status is-${mode}"><i></i>${status}</span>
    <span class="arena-queue" aria-label="${queue} ${queue === 1 ? 'duel' : 'duels'} waiting">${pips ? `<span class="queue-pips">${Array.from({ length: pips }, (_, index) => `<i class="${index === 0 ? 'now' : ''}"></i>`).join('')}</span>` : ''}<b>${queue}</b> ${queue === 1 ? 'duel' : 'duels'} waiting</span>
    <span class="arena-picks ${S.sessionPicks ? '' : 'is-zero'}" aria-label="${plural(S.sessionPicks, 'pick')} this session">${sparkle()}<b>${S.sessionPicks}</b> ${S.sessionPicks === 1 ? 'pick' : 'picks'}</span></div>`;
}

function liveStage(pair) {
  const lane = (entry, side, action, number, cls) => `<div class="duel-lane lane-${side}">${outfitBoard(entry, side === 'left' ? 'back' : 'front')}<button class="vote-pick ${cls}" data-action="${action}" aria-label="Pick look ${number}, ${e(entry.name)}">${side === 'left' ? `<kbd aria-hidden="true">${I('Arrow', 15, 'flip')}</kbd>` : ''}<span>Pick look ${number}</span>${side === 'right' ? `<kbd aria-hidden="true">${I('Arrow', 15)}</kbd>` : ''}</button></div>`;
  return `<div class="duel-stage ${S.dealIn ? 'deal-in' : ''}" id="duel-${e(pair.pairKey)}" data-drag="none">${lane(pair.left, 'left', 'vote-left', '01', 'vote-no')}<div class="vs-burst" aria-hidden="true"><i class="vs-glow"></i><span>VS</span></div>${lane(pair.right, 'right', 'vote-right', '02', 'vote-yes')}</div><p class="arena-hint"><span>Drag a look toward its side</span><span class="hint-keys">or press <kbd>←</kbd> <kbd>→</kbd></span></p>`;
}

function scene(mode, own) {
  const copy = {
    waiting: ['Your look is on the runway.', 'The duel opens the moment a challenger enters. You can’t vote on your own look.', `<button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 14)}</button>`],
    empty: ['The runway is empty.', 'Duels open here once two looks enter the same challenge. Start one, or join an open challenge.', `<button class="button primary" data-view="Explore">Find a challenge ${I('Arrow', 14)}</button><button class="button ghost" data-modal="new-challenge">${I('Plus', 14)} Create a duel</button>`],
    done: ['Every duel judged.', `You made ${plural(S.sessionPicks, 'pick')} this session. New duels arrive as players enter looks.`, `<button class="button primary" data-view="Vote History">See your picks ${I('Arrow', 14)}</button><button class="button ghost" data-view="Explore">Explore challenges</button>`],
  }[mode];
  const left = mode === 'waiting' && own ? `<div class="duel-lane lane-left">${outfitBoard({ ...own, isOwn: true }, 'back')}</div>` : ghostFrame('Look 01', 'left');
  const right = ghostFrame(mode === 'waiting' ? 'Challenger wanted' : 'Look 02', 'right');
  return `<div class="arena-scene is-${mode}">${left}<div class="scene-copy"><h2>${copy[0]}</h2><p>${copy[1]}</p><div class="scene-actions">${copy[2]}</div></div>${right}</div>`;
}

// Today's AURA and how many paid votes are left; voting past the cap still counts.
function dailyStrip() {
  const today = S.store.today;
  if (!today) return '';
  const left = Math.max(0, today.voteCap - today.votes);
  const fill = Math.min(100, (today.votes / today.voteCap) * 100);
  const note = left ? `Next vote <strong>+${today.voteReward}</strong> · ${left} paid votes left today` : 'Daily vote AURA collected. Your votes still shape the ranking.';
  return `<div class="daily-strip"><div class="daily-head">${sparkle()}<strong>+${today.earned}</strong><span>AURA today</span></div><div class="daily-track" role="progressbar" aria-label="Paid votes today" aria-valuemin="0" aria-valuemax="${today.voteCap}" aria-valuenow="${Math.min(today.votes, today.voteCap)}"><span style="width:${fill}%"></span></div><p>${note}</p></div>`;
}

function battlePage() {
  const pairs = openPairs();
  const pair = pairs[0] || null;
  const own = pair ? null : (S.store.entries || []).find((entry) => entry.user_id === S.store.userId) || null;
  const mode = pair ? 'live' : S.sessionPicks ? 'done' : own ? 'waiting' : 'empty';
  const crit = S.activeCritique;
  const top = entriesById(S.store.topPicks);
  const taste = S.store.tasteMatch || { unlocked: false, votes: 0, match_percent: null };
  const votes = taste.votes || 0;
  const cast = (S.store.voteHistory || []).length;
  const tasteLine = !taste.unlocked
    ? `<strong>${Math.max(0, TASTE_GOAL - votes)}</strong> more ${TASTE_GOAL - votes === 1 ? 'vote' : 'votes'} unlock your score`
    : taste.match_percent == null ? 'Your score appears once pairs have 3+ crowd votes' : `Your picks agree with the crowd <strong>${taste.match_percent}%</strong> of the time`;

  return `<div class="page battle-page"><header class="battle-head"><h1>Fit Clash <em>Battle</em></h1><p>Two looks, one pick. Choose the one you’d wear.</p></header>
    <section class="arena is-${mode}" aria-label="Duel">${scoreboard(mode, pairs.length)}${pair ? liveStage(pair) : scene(mode, own)}</section>
    ${crit ? `<div class="feedback-card"><div><strong>Why this look?</strong><small>A quick note for the look you picked. Optional.</small></div><div class="critique-tags">${['Color', 'Fit', 'Theme'].map((tag) => `<button data-action="critique-tag" data-tag="${tag.toLowerCase()}" aria-pressed="${crit.tags.includes(tag.toLowerCase())}" class="${crit.tags.includes(tag.toLowerCase()) ? 'selected' : ''}">${tag}</button>`).join('')}<button class="skip-feedback" data-action="critique-skip">Skip</button></div><textarea id="critique-text" rows="2" maxlength="300" placeholder="What made this look work?" aria-label="Critique note">${e(crit.body || '')}</textarea><button class="button primary" data-action="save-critique">Send critique ${I('Arrow', 14)}</button></div>` : ''}
    <div class="battle-extras">
      <div class="taste-card ${S.dealIn ? 'bump' : ''}"><div class="taste-head"><span class="taste-ring" role="progressbar" aria-label="Votes toward Taste Match" aria-valuemin="0" aria-valuemax="${TASTE_GOAL}" aria-valuenow="${Math.min(votes, TASTE_GOAL)}"><svg viewBox="0 0 40 40" aria-hidden="true"><circle class="taste-track" cx="20" cy="20" r="16" pathLength="100"/><circle class="taste-fill" cx="20" cy="20" r="16" pathLength="100" style="stroke-dashoffset:${100 - Math.min(100, (votes / TASTE_GOAL) * 100)}"/></svg>${I('Trophy', 15)}</span><strong>Taste Match</strong><span>${Math.min(votes, TASTE_GOAL)}<small> / ${TASTE_GOAL}</small></span></div><p>${tasteLine}</p>${dailyStrip()}</div>
      <button class="top-picks-card" data-view="Leaderboard"><span class="top-picks-head">${sparkle()}<span>Top picks this week</span>${I('Arrow', 16)}</span><span class="top-pick-images">${top.length ? top.map((entry, index) => `<span class="top-pick-mini"><span class="mini-fit">${avatar(entry.image, entry.name)}</span><small>${String(index + 1).padStart(2, '0')} · ${e(entry.name)}</small></span>`).join('') : '<span class="top-pick-empty">The first winners land here.</span>'}</span></button>
      <button class="votes-card" data-view="Vote History"><span class="votes-count">${cast}</span><span><strong>Your picks</strong><small>${cast ? 'Winners you crowned in the last 7 days' : 'Your picks from the last 7 days land here'}</small></span>${I('Arrow', 16)}</button>
    </div>
  </div>`;
}

export { getMatchup, entriesById, outfitBoard, battlePage };
