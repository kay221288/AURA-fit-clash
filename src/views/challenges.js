import { S, enterOpen } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';
import { COPY } from './calibration.js';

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



export { challengeSheetBody, countdown, lobbyButton, lobbyOf, ranksPanel, settledCard };
