import { S, enterOpen } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';
import { t, tCount, tDynamic, tText } from '../lib/i18n.js';

const kindLabel = (type) => (type === 'duel'
  ? t('challenges.kindDuel', '1V1 CLASH')
  : type === 'theme'
    ? t('challenges.kindTheme', 'WEEKLY THEME')
    : t('challenges.kindCommunity', 'COMMUNITY CHALLENGE'));

// "04d : 18h : 31m : 45s" until an ISO time; app.js re-runs it every second on [data-ends].
function countdown(iso) {
  const left = Math.max(0, Math.floor((Date.parse(iso) - Date.now()) / 1000));
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(Math.floor(left / 86400))}d : ${pad(Math.floor(left / 3600) % 24)}h : ${pad(Math.floor(left / 60) % 60)}m : ${pad(left % 60)}s`;
}

const lobbyOf = (id) => (S.store.lobby || {})[id] || { canEnter: false, label: 'Enter a look' };

// Enter when entries are open; otherwise go judge (or watch) this challenge's duel.
function lobbyButton(challenge, cls) {
  const lobby = lobbyOf(challenge.id);
  const job = (S.fitJobs || []).find((row) => row.challengeId === challenge.id && ['checking', 'entered'].includes(row.status));
  if (job?.status === 'checking') return `<button class="button ${cls}" disabled>${e(t('challenges.checkingFit', 'Checking your fit…'))}</button>`;
  const entered = lobby.entered || Boolean(job);
  if (!enterOpen() && lobby.canEnter && !entered && !lobby.watch) return `<button class="button ${cls}" data-modal="locked-entry">${I('Lock', 15)} ${e(t('calibration.entryBadge', 'Ch I'))}</button>`;
  const action = lobby.canEnter && !entered && enterOpen() ? 'enter-challenge' : lobby.watch || entered ? 'watch-challenge' : '';
  const judgeOnly = !enterOpen() && lobby.canEnter && lobby.watch;
  const label = entered
    ? t('challenges.yourLookIsIn', 'Your look is in')
    : judgeOnly
      ? t('challenges.voteInBattle', 'Vote in this battle')
      : tDynamic(lobby.label);
  return `<button class="button ${cls}" ${action ? `data-action="${action}" data-id="${e(challenge.id)}"` : 'disabled'}>${e(label)} ${I('Arrow', 15)}</button>`;
}

// The AURA rank ladder, with the player's own rank lit.
function ranksPanel() {
  const ranks = S.store.ranks || []; if (!ranks.length) return '';
  const level = S.store.level?.level ?? 0;
  const win = (S.store.earn || []).find((row) => row.label === 'Win a clash');
  return `<aside class="tier-panel" aria-labelledby="tier-title"><div class="tier-head"><i aria-hidden="true"></i><h2 id="tier-title">${e(t('challenges.auraLevelTitle', 'AURA level'))}</h2><span>${e(t('challenges.youLv', 'YOU · LV {level}', { level }))}</span></div><ol class="tier-list">${ranks.map((rank, index) => {
    const next = ranks[index + 1]; const reached = level >= rank.level; const yours = reached && (!next || level < next.level);
    return `<li class="tier ${yours ? 'is-you' : reached ? 'is-reached' : ''}" ${yours ? 'aria-current="true"' : ''}><i aria-hidden="true"></i><span><strong>${e(tText(rank.name))}${yours ? ` ${sparkle()}` : ''}</strong><small>${e(yours ? t('challenges.yourRank', 'Your rank') : reached ? t('challenges.reached', 'Reached') : t('challenges.notYet', 'Not yet'))}</small></span><b>LV ${rank.level}</b></li>`;
  }).join('')}</ol><p class="tier-note">${e(t('challenges.tierNote', 'Level up with AURA from votes, critiques and entries.'))}${win ? ` ${e(t('challenges.tierWinBonus', 'A challenge win pays {amount}.', { amount: win.amount }))}` : ''}</p></aside>`;
}

function challengeCover(challenge, size = 'card') {
  const photos = (S.store.entries || [])
    .filter((entry) => entry.challenge_id === challenge.id)
    .flatMap((entry) => entry.pieces || [])
    .filter((piece) => piece.image_url)
    .slice(0, 4);
  if (!photos.length) return `<div class="cover cover-poster cover-${size}" ${size === 'card' ? 'data-grow' : ''}><span aria-hidden="true">${sparkle()}</span><strong>${e(tDynamic(challenge.theme))}</strong></div>`;
  return `<div class="cover cover-collage collage-${photos.length} cover-${size}" ${size === 'card' ? 'data-grow' : ''}>${photos.map((piece) => `<img src="${e(piece.image_url)}" alt="${e(piece.name)}" loading="lazy">`).join('')}</div>`;
}

function challengeSheetBody(challenge) {
  const looks = (S.store.entries || []).filter((entry) => entry.challenge_id === challenge.id);
  const names = looks.slice(0, 4).map((entry) => entry.name).join(', ') + (looks.length > 4 ? '…' : '');
  return `<div class="detail-photo grow-target">${challengeCover(challenge, 'sheet')}</div><div class="detail-body"><span class="detail-eyebrow">${e(tDynamic(challenge.theme))} · ${e(kindLabel(challenge.type))}</span><h2 id="challenge-title">${e(tDynamic(challenge.title))}</h2><dl class="detail-facts"><div><dt>${e(t('challenges.prize', 'Prize'))}</dt><dd>${e(tDynamic(challenge.prize))}</dd></div><div><dt>${e(t('challenges.entries', 'Entries'))}</dt><dd>${e(tDynamic(challenge.entries))}</dd></div><div><dt>${e(t('challenges.time', 'Time'))}</dt><dd>${e(tDynamic(challenge.time))}</dd></div></dl>${looks.length ? `<p class="detail-note">${e(t('challenges.onRunway', '{count} on the runway: {names}', { count: tCount(looks.length, 'look', 'look'), names }))}</p>` : `<p class="detail-note">${e(t('challenges.noLooksYet', 'No looks yet. Be the first on the runway.'))}</p>`}${lobbyButton(challenge, 'primary')}</div>`;
}

function settledCard(row, iconSize = 21) {
  const pieces = (row.winnerPieces || []).map((piece) => `<li>${piece.image_url ? `<img src="${e(piece.image_url)}" alt="" loading="lazy" decoding="async">` : ''}<small>${e(piece.name)}</small></li>`).join('');
  return `<article class="settled-card"><div class="settled-icon">${row.winnerImage ? `<img src="${e(row.winnerImage)}" alt="" loading="lazy" decoding="async">` : I('Trophy', iconSize)}</div><div><strong>${e(tDynamic(row.challenge))}</strong><small>${e(t('challenges.winnerPrefix', 'Winner: {winner}', { winner: row.winner }))}${row.winnerOutfit ? ` · ${e(row.winnerOutfit)}` : ''}</small>${pieces ? `<ul class="winner-pieces" aria-label="${e(t('challenges.winningOutfitAria', 'Winning outfit'))}">${pieces}</ul>` : ''}</div></article>`;
}

export { challengeSheetBody, countdown, lobbyButton, lobbyOf, ranksPanel, settledCard };
