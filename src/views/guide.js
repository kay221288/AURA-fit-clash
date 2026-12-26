import { S, closetOpen, enterOpen } from '../state.js';
import { COPY } from './calibration.js';
import { HOWTO_TUTORIALS } from './tutorial.js';
import { e, I, sparkle } from '../lib/ui.js';

// The three moves of the game, in loop order.
const MOVES = [
  { key: 'lesson', word: 'Learn', icon: 'Learn', line: 'Two-minute lessons: colour, fit, proportion.' },
  { key: 'vote', word: 'Judge', icon: 'Duel', line: "Pick the look you'd wear, and say why." },
  { key: 'look', word: 'Enter', icon: 'Crown', line: 'Hang your pieces, snap a mirror selfie. Most picks wins.' },
];

// First visit (and from the menu after that): the whole game + interactive C.L.O.S.E.T. tutorial launcher.
function howToBody() {
  const guides = HOWTO_TUTORIALS.map((topic) => {
    const locked = (topic.need === 'closet' && !closetOpen()) || (topic.need === 'enter' && !enterOpen());
    const lockTag = locked ? ` <b class="lock-tag">${I('Lock', 10)} ${e(topic.need === 'enter' ? COPY.entryBadge : 'Level 1')}</b>` : '';
    const iconSvg = topic.icon === 'Sparkle' ? sparkle() : I(topic.icon, 16);
    return `<button type="button" class="howto-guide-btn${locked ? ' is-locked' : ''}" data-action="tutorial-replay" data-id="${e(topic.key)}"><span class="howto-guide-ico" aria-hidden="true">${iconSvg}</span><span class="howto-guide-copy"><strong>${e(topic.title)}${lockTag}</strong><small>${e(topic.sub)}</small></span></button>`;
  }).join('');
  return `<span class="fit-eyebrow">HOW TO PLAY</span><h2 id="howto-title">Three moves. <em>One crown.</em></h2><ol class="howto-steps">${MOVES.map((step, index) => { const locked = step.key === 'look' && !enterOpen(); return `<li style="--i:${index}" ${locked ? `class="is-locked" aria-label="${e(`${step.word}: ${COPY.entryLock}`)}"` : ''}><span class="howto-art" aria-hidden="true">${I(step.icon, 26)}<b>${index + 1}</b></span><div><strong>${step.word}${locked ? ` <b class="lock-tag">${I('Lock', 11)} ${e(COPY.entryBadge)}</b>` : ''}</strong><p>${step.line}</p></div></li>`; }).join('')}</ol><p class="howto-foot">${sparkle()}<span><strong>AURA</strong> is your score. ${e(COPY.howFoot)}</span></p><div class="howto-guides-wrap"><span class="howto-guides-label">Tap any guide — C.L.O.S.E.T. will show you</span><div class="howto-guides">${guides}</div></div><button class="button primary" data-action="close-modal">Start playing ${I('Arrow', 16)}</button><button class="link-button sheet-aside" data-action="tutorial-start">Take the full tutorial</button>`;
}

// 24 foil pieces for a level-up or a win. Positions come from the index, so a re-render never reshuffles them.
function confetti() {
  return `<div class="confetti" aria-hidden="true">${Array.from({ length: 24 }, (_, index) => `<i style="--x:${(index * 37) % 100};--r:${(index * 67) % 360};--d:${(index * 53) % 9};--c:${index % 4}"></i>`).join('')}</div>`;
}

export { confetti, howToBody };
