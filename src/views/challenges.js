import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';

function challengesPage() {
  const query = S.query.trim().toLowerCase();
  const list = S.store.challenges.filter((challenge) => challenge.status !== 'settled' && (!query || `${challenge.title} ${challenge.theme}`.toLowerCase().includes(query)));
  return `<div class="page"><div class="page-header"><div><span class="eyebrow">THE STYLE ARENA</span><h1>Challenge Lobby</h1><p>Find your next theme, or start a one-on-one duel.</p></div><button class="button primary" data-modal="new-challenge">${I('Plus', 16)} Create a duel</button></div><div class="challenge-feature"><div><span class="eyebrow">THIS WEEK’S EDIT</span><h2>Style that feels like you.</h2><p>Enter a community challenge with an outfit made only from pieces in your own wardrobe.</p><button class="button light" data-view="Outfit Builder">Build an outfit ${I('Arrow', 15)}</button></div><span class="feature-art" aria-hidden="true">✦</span></div><div class="subsection-head lobby-title"><h2>Open challenges</h2><span>${list.length} to explore</span></div><div class="challenge-list">${list.map((challenge) => { const entered = S.store.entries.some((entry) => entry.challenge_id === challenge.id && entry.user_id === S.store.userId); const full = challenge.entry_count >= challenge.max_entries; const disabled = entered || full || challenge.status !== 'open'; const label = entered ? 'Your look is in' : full || challenge.status === 'voting' ? 'Battle is live' : 'Enter a look'; return `<article class="challenge-card"><div class="challenge-symbol">${sparkle()}</div><div class="challenge-detail"><span class="eyebrow">${e(challenge.theme)} · ${challenge.type === 'duel' ? '1V1 DUEL' : 'COMMUNITY CHALLENGE'}</span><h3>${e(challenge.title)}</h3><div class="challenge-meta"><span>${I('Trophy', 15)} ${e(challenge.prize)}</span><span>${I('Profile', 15)} ${e(challenge.entries)}</span><span>${I('Arrow', 15)} ${e(challenge.time)}</span></div></div><button class="button outline" data-action="enter-challenge" data-id="${e(challenge.id)}" ${disabled ? 'disabled' : ''}>${label} ${I('Arrow', 15)}</button></article>`; }).join('') || `<div class="empty-state">${sparkle()}<strong>No open challenges match yet.</strong><span>Create a duel to get the community started.</span><button class="button primary" data-modal="new-challenge">Create a duel ${I('Arrow', 15)}</button></div>`}</div>${settledSection()}
  </div>`;
}


function settledSection() {
  const results = S.store.settledResults || [];
  return results.length ? `<div class="subsection-head lobby-title"><h2>Recently settled</h2></div><div class="challenge-list">${results.slice(0, 3).map((row) => `<article class="settled-card"><div class="settled-icon">${I('Trophy', 21)}</div><div><strong>${e(row.challenge)}</strong><small>Winner: ${e(row.winner)}</small></div></article>`).join('')}</div>` : '';
}


export { challengesPage, settledSection };
