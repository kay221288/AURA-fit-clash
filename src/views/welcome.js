import { S } from '../state.js';
import { e, I } from '../lib/ui.js';
import { TUTORIAL_CLASH } from './tutorial.js';

// The first screen a player sees until they finish the tutorial: two sample looks face off,
// and the welcome is their first pick. "Build yours" starts the tutorial (app.js tutorial-start).
// No skip: owner decision 2026-11-21. Picks here are not saved anywhere.
function welcomeBody() {
  const [left, right] = TUTORIAL_CLASH[0].looks;
  const pick = S.welcomePick;
  const look = (row, side) => {
    const won = pick === side;
    return `<button type="button" class="welcome-look is-${side}${won ? ' is-won' : ''}" data-action="welcome-pick" data-id="${side}" aria-pressed="${won}" ${pick ? 'disabled' : ''}><img src="${e(row.image)}" alt="${e(row.outfit)}" width="600" height="800" decoding="async"><span>${e(row.outfit)}</span>${won ? `<i class="welcome-crown" aria-hidden="true">${I('Crown', 22)}</i>` : ''}</button>`;
  };
  const foot = pick
    ? `<p class="welcome-line is-result">Good eye. That’s the game.</p><button class="button primary welcome-go" data-action="tutorial-start" autofocus>Learn the rules ${I('Arrow', 16)}</button>`
    : '<p class="welcome-line">Which would you wear?</p>';
  return `<section class="welcome-screen" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
    <header class="welcome-head"><span class="welcome-kicker">Welcome to AURA</span><h2 id="welcome-title" tabindex="-1" ${pick ? '' : 'autofocus'}>Fit <em>&amp;</em> Clash</h2></header>
    <div class="welcome-stage${pick ? ' is-picked' : ''}">${look(left, 'left')}<span class="welcome-vs" aria-hidden="true">VS</span>${look(right, 'right')}</div>
    <div class="welcome-foot" aria-live="polite">${foot}</div>
  </section>`;
}

export { welcomeBody };
