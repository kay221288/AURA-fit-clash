import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';

function challengesPage() {
  const query = S.query.trim().toLowerCase();
  const list = S.store.challenges.filter((challenge) => challenge.status !== 'settled' && (!query || `${challenge.title} ${challenge.theme}`.toLowerCase().includes(query)));
  return `<div class="page"><div class="page-header"><div><h1>Challenge Lobby</h1><p>Find your next theme, or start a one-on-one duel.</p></div><button class="button primary" data-modal="new-challenge">${I('Plus', 16)} Create a duel</button></div><div class="challenge-feature"><div><h2>Style that feels like you.</h2><p>Enter a community challenge with an outfit made only from pieces in your own wardrobe.</p><button class="button light" data-view="Outfit Builder">Build an outfit ${I('Arrow', 15)}</button></div><span class="feature-art" aria-hidden="true">${sparkle()}</span></div><label class="explore-search">${I('Search', 17)}<input id="explore-search" type="search" placeholder="Search challenges…" aria-label="Search challenges" value="${e(S.query)}"></label><div class="subsection-head lobby-title"><h2>Open challenges</h2><span>${list.length} to explore</span></div><div class="challenge-list">${list.map((challenge) => { const lobby = (S.store.lobby || {})[challenge.id] || { canEnter: false, label: 'Enter a look' }; const disabled = !lobby.canEnter; const label = lobby.label; return `<article class="challenge-card"><div class="challenge-symbol">${sparkle()}</div><div class="challenge-detail"><span class="card-meta ${challenge.type === 'theme' ? 'is-theme' : ''}">${e(challenge.theme)} · ${challenge.type === 'duel' ? '1V1 DUEL' : challenge.type === 'theme' ? 'WEEKLY THEME' : 'COMMUNITY CHALLENGE'}</span><h3>${e(challenge.title)}</h3><div class="challenge-meta"><span>${I('Trophy', 15)} ${e(challenge.prize)}</span><span>${I('Profile', 15)} ${e(challenge.entries)}</span><span>${I('Arrow', 15)} ${e(challenge.time)}</span></div></div><button class="button outline" data-action="enter-challenge" data-id="${e(challenge.id)}" ${disabled ? 'disabled' : ''}>${label} ${I('Arrow', 15)}</button></article>`; }).join('') || `<div class="empty-state">${sparkle()}<strong>No open challenges match yet.</strong><span>Create a duel to get the community started.</span><button class="button primary" data-modal="new-challenge">Create a duel ${I('Arrow', 15)}</button></div>`}</div>${settledSection()}
  </div>`;
}


function settledSection() {
  const results = S.store.settledResults || [];
  return results.length ? `<div class="subsection-head lobby-title"><h2>Recently settled</h2></div><div class="challenge-list">${results.slice(0, 3).map((row) => `<article class="settled-card"><div class="settled-icon">${I('Trophy', 21)}</div><div><strong>${e(row.challenge)}</strong><small>Winner: ${e(row.winner)}</small></div></article>`).join('')}</div>` : '';
}


export { challengesPage, settledSection };
