import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';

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

// Voters judge the mirror photo; the pieces are revealed only once the battle is settled.
// Entries without a photo (older ones not yet blurred) fall back to their pieces board.
function outfitBoard(entry, side) {
  const pieces = entry.image ? [] : (entry.pieces || []).slice(0, 4);
  const place = pieces.length ? pieces.map((piece) => `<span class="board-piece">${piece.image_url ? `<img src="${e(piece.image_url)}" alt="" draggable="false" decoding="async">` : ''}<small>${e(piece.name)}</small></span>`).join('') : '<span class="board-neutral"><small>Look details</small></span>';
  return `<article class="duel-card duel-card-${side}" data-side="${side}" aria-label="${e(entry.name)}: ${e(entry.outfit)}"><div class="duel-image">${entry.image ? `<img class="duel-photo" src="${e(entry.image)}" alt="" draggable="false" decoding="async">` : `<div class="fit-board ${pieces.length ? `fit-${Math.min(4, pieces.length)}` : 'fit-neutral'}">${place}</div>`}</div><div class="duel-card-foot"><span class="voter-avatar">${e((entry.name || '?')[0].toUpperCase())}</span><strong>${e(entry.name)}${entry.isOwn ? ' <em class="own-tag">you</em>' : ''}</strong></div><span class="vote-stamp" aria-hidden="true">${sparkle()}Chosen</span></article>`;
}

// an empty spot on the runway, waiting for a look
const ghostFrame = (label, side) => `<div class="ghost-frame ghost-${side}" aria-hidden="true">${sparkle()}<span>${e(label)}</span></div>`;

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
  const words = `<div class="scene-copy"><h2>${copy[0]}</h2><p>${copy[1]}</p><div class="scene-actions">${copy[2]}</div></div>`;
  if (mode === 'waiting') return `<div class="arena-scene is-waiting"><div class="duel-lane lane-left">${outfitBoard({ ...own, isOwn: true }, 'back')}</div>${words}</div>`;
  return `<div class="arena-scene is-${mode}">${ghostFrame('Look 01', 'left')}${words}${ghostFrame('Look 02', 'right')}</div>`;
}

function battlePage() {
  const pair = getMatchup();
  const own = pair ? null : (S.store.entries || []).find((entry) => entry.user_id === S.store.userId) || null;
  const mode = pair ? 'live' : S.sessionPicks ? 'done' : own ? 'waiting' : 'empty';
  const crit = S.activeCritique;

  return `<div class="page battle-page">
    <h1 class="sr-only">Fit Clash Battle</h1>
    <section class="arena is-${mode}" aria-label="Duel">${pair ? liveStage(pair) : scene(mode, own)}</section>
    ${crit ? `<div class="feedback-card"><div><strong>Why this look?</strong><small>A quick note for the look you picked. Optional.</small></div><div class="critique-tags">${['Color', 'Fit', 'Theme'].map((tag) => `<button data-action="critique-tag" data-tag="${tag.toLowerCase()}" aria-pressed="${crit.tags.includes(tag.toLowerCase())}" class="${crit.tags.includes(tag.toLowerCase()) ? 'selected' : ''}">${tag}</button>`).join('')}<button class="skip-feedback" data-action="critique-skip">Skip</button></div><textarea id="critique-text" rows="2" maxlength="300" placeholder="What made this look work?" aria-label="Critique note">${e(crit.body || '')}</textarea><button class="button primary" data-action="save-critique">Send critique ${I('Arrow', 14)}</button></div>` : ''}
  </div>`;
}

export { getMatchup, entriesById, outfitBoard, battlePage };
