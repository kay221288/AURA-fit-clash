import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';

const KIND = { duel: '1V1 DUEL', theme: 'WEEKLY THEME' };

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

function challengeCard(challenge, index) {
  const lobby = (S.store.lobby || {})[challenge.id] || { canEnter: false, label: 'Enter a look' };
  return `<article class="challenge-card deal" id="challenge-${e(challenge.id)}" style="--i:${Math.min(index, 10)}" data-tilt><button class="card-hit" data-modal="challenge" data-id="${e(challenge.id)}" data-cursor="VIEW" aria-label="View ${e(challenge.title)}"></button>${challengeCover(challenge)}<div class="challenge-detail"><span class="card-meta ${challenge.type === 'theme' ? 'is-theme' : ''}"><i class="live-dot" aria-hidden="true"></i>${e(challenge.theme)} · ${KIND[challenge.type] || 'COMMUNITY CHALLENGE'}</span><h3>${e(challenge.title)}</h3><div class="challenge-meta"><span>${I('Trophy', 15)} ${e(challenge.prize)}</span><span>${I('Profile', 15)} ${e(challenge.entries)}</span><span>${I('Arrow', 15)} ${e(challenge.time)}</span></div></div><button class="button outline" data-action="enter-challenge" data-id="${e(challenge.id)}" ${lobby.canEnter ? '' : 'disabled'}>${lobby.label} ${I('Arrow', 15)}</button></article>`;
}

function challengesPage() {
  const query = S.query.trim().toLowerCase();
  const list = S.store.challenges.filter((challenge) => challenge.status !== 'settled' && (!query || `${challenge.title} ${challenge.theme}`.toLowerCase().includes(query)));
  return `<div class="page"><div class="page-header"><div><h1>Challenge Lobby</h1><p>Find your next theme, or start a one-on-one duel.</p></div><button class="button primary" data-modal="new-challenge">${I('Plus', 16)} Create a duel</button></div><div class="challenge-feature"><div><h2>Style that feels like you.</h2><p>Enter a community challenge with an outfit made only from pieces in your own wardrobe.</p><button class="button light" data-view="Outfit Builder">Build an outfit ${I('Arrow', 15)}</button></div><span class="feature-art" aria-hidden="true">${sparkle()}</span></div><label class="explore-search">${I('Search', 17)}<input id="explore-search" type="search" placeholder="Search challenges…" aria-label="Search challenges" value="${e(S.query)}"></label><div class="subsection-head lobby-title"><h2>Open challenges</h2><span>${list.length} to explore</span></div><div class="challenge-list">${list.map(challengeCard).join('') || `<div class="empty-state">${sparkle()}<strong>No open challenges match yet.</strong><span>Create a duel to get the community started.</span><button class="button primary" data-modal="new-challenge">Create a duel ${I('Arrow', 15)}</button></div>`}</div>${settledSection()}
  </div>`;
}

// Read-only detail: the cover grown large, the facts, and the looks entered so far.
function challengeSheetBody(challenge) {
  const lobby = (S.store.lobby || {})[challenge.id] || { canEnter: false, label: 'Enter a look' };
  const looks = (S.store.entries || []).filter((entry) => entry.challenge_id === challenge.id);
  return `<div class="detail-photo grow-target">${challengeCover(challenge, 'sheet')}</div><div class="detail-body"><span class="detail-eyebrow">${e(challenge.theme)} · ${KIND[challenge.type] || 'COMMUNITY CHALLENGE'}</span><h2 id="challenge-title">${e(challenge.title)}</h2><dl class="detail-facts"><div><dt>Prize</dt><dd>${e(challenge.prize)}</dd></div><div><dt>Entries</dt><dd>${e(challenge.entries)}</dd></div><div><dt>Time</dt><dd>${e(challenge.time)}</dd></div></dl>${looks.length ? `<p class="detail-note">${plural(looks.length, 'look')} on the runway: ${looks.slice(0, 4).map((entry) => e(entry.name)).join(', ')}${looks.length > 4 ? '…' : ''}</p>` : '<p class="detail-note">No looks yet. Be the first on the runway.</p>'}<button class="button primary" data-action="enter-challenge" data-id="${e(challenge.id)}" ${lobby.canEnter ? '' : 'disabled'}>${lobby.label} ${I('Arrow', 15)}</button></div>`;
}

function settledSection() {
  const results = S.store.settledResults || [];
  return results.length ? `<div class="subsection-head lobby-title"><h2>Recently settled</h2></div><div class="challenge-list">${results.slice(0, 3).map((row) => `<article class="settled-card"><div class="settled-icon">${I('Trophy', 21)}</div><div><strong>${e(row.challenge)}</strong><small>Winner: ${e(row.winner)}</small></div></article>`).join('')}</div>` : '';
}


export { challengeSheetBody, challengesPage, settledSection };
