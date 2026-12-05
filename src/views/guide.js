import { S, enterOpen } from '../state.js';
import { COPY } from './calibration.js';
import { e, I, sparkle } from '../lib/ui.js';

// The three moves of the game, in loop order.
const MOVES = [
  { key: 'lesson', word: 'Learn', icon: 'Learn', line: 'Two-minute lessons: colour, fit, proportion.' },
  { key: 'vote', word: 'Judge', icon: 'Duel', line: "Pick the look you'd wear, and say why." },
  { key: 'look', word: 'Enter', icon: 'Crown', line: 'Hang your pieces, snap a mirror selfie. Most picks wins.' },
];

// First visit (and from the menu after that): the whole game in three moves.
function howToBody() {
  return `<span class="fit-eyebrow">HOW TO PLAY</span><h2 id="howto-title">Three moves. <em>One crown.</em></h2><ol class="howto-steps">${MOVES.map((step, index) => { const locked = step.key === 'look' && !enterOpen(); return `<li style="--i:${index}" ${locked ? `class="is-locked" aria-label="${e(`${step.word}: ${COPY.entryLock}`)}"` : ''}><span class="howto-art" aria-hidden="true">${I(step.icon, 26)}<b>${index + 1}</b></span><div><strong>${step.word}${locked ? ` <b class="lock-tag">${I('Lock', 11)} ${e(COPY.entryBadge)}</b>` : ''}</strong><p>${step.line}</p></div></li>`; }).join('')}</ol><p class="howto-foot">${sparkle()}<span><strong>AURA</strong> is your score. ${e(COPY.howFoot)}</span></p>${S.store.tutorial?.current ? `<button class="button primary" data-action="close-modal">Start playing ${I('Arrow', 16)}</button><button class="link-button sheet-aside" data-action="tutorial-start">Take the tutorial</button>` : `<button class="button primary" data-action="close-modal">Start playing ${I('Arrow', 16)}</button>`}`;
}

// 24 foil pieces for a level-up or a win. Positions come from the index, so a re-render never reshuffles them.
function confetti() {
  return `<div class="confetti" aria-hidden="true">${Array.from({ length: 24 }, (_, index) => `<i style="--x:${(index * 37) % 100};--r:${(index * 67) % 360};--d:${(index * 53) % 9};--c:${index % 4}"></i>`).join('')}</div>`;
}

export { confetti, howToBody };
