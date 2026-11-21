import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';

// The three moves of the game, in loop order. The same words name the starter quests on Home.
const MOVES = [
  { key: 'vote', word: 'Judge', icon: 'Duel', line: "Pick the look you'd wear. +AURA per vote." },
  { key: 'piece', word: 'Build', icon: 'Wardrobe', line: 'Snap the clothes you own.' },
  { key: 'look', word: 'Battle', icon: 'Crown', line: 'Wear them, take a mirror shot, enter. Most picks wins.' },
];

// A move from the server (aura/guide.py) has exactly one target: a page, a sheet, or a challenge to enter.
const target = (move) => (move.view ? `data-view="${e(move.view)}"` : move.modal ? `data-modal="${e(move.modal)}"` : `data-action="enter-challenge" data-id="${e(move.enter)}"`);

// Home: one card, one button. New players see the three starter quests beside it; after that, today's AURA.
function nextMoveCard() {
  const move = S.store.nextMove; if (!move) return '';
  const quests = S.store.starter || [];
  // light the step the button is about, which is not always the first one left (no duel may be open yet)
  const now = { 'first-vote': 'vote', 'first-piece': 'piece', 'first-look': 'look' }[move.key] || quests.find((quest) => !quest.done)?.key;
  const side = now
    ? `<ol class="move-track" aria-label="Starter quests">${MOVES.map((step, index) => {
      const quest = quests.find((row) => row.key === step.key) || {};
      return `<li class="${quest.done ? 'is-done' : step.key === now ? 'is-now' : ''}" style="--i:${index}"><i aria-hidden="true">${quest.done ? I('Check', 14) : index + 1}</i><span><strong>${step.word}</strong><small>${quest.done ? 'Done' : `+${quest.reward || 0} AURA`}</small></span></li>`;
    }).join('')}</ol>`
    : `<div class="move-today"><b>+${S.store.today?.earned || 0}</b><span>AURA today</span></div>`;
  return `<section class="next-move rise" style="--i:8" id="move-${e(move.key)}" aria-labelledby="move-title"><div class="move-copy"><span class="move-eyebrow">${sparkle()}Your next move</span><h2 id="move-title">${e(move.title)}</h2><p>${e(move.body)}</p><div class="move-actions"><button class="button primary" ${target(move)}>${e(move.cta)} ${I('Arrow', 15)}</button>${move.reward ? `<span class="move-reward">${sparkle()}${e(move.reward)}</span>` : ''}<button class="link-button move-help" data-modal="how-to">How to play</button></div></div>${side}</section>`;
}

// First visit (and from the menu after that): the whole game in three moves.
function howToBody() {
  return `<span class="fit-eyebrow">HOW TO PLAY</span><h2 id="howto-title">Three moves. <em>One crown.</em></h2><ol class="howto-steps">${MOVES.map((step, index) => `<li style="--i:${index}"><span class="howto-art" aria-hidden="true">${I(step.icon, 26)}<b>${index + 1}</b></span><div><strong>${step.word}</strong><p>${step.line}</p></div></li>`).join('')}</ol><p class="howto-foot">${sparkle()}<span><strong>AURA</strong> is your score. It levels you up, and level ${S.store.duelMinLevel || 3} lets you start your own duel.</span></p>${S.store.tutorial?.current ? `<button class="button primary" data-action="close-modal">Start playing ${I('Arrow', 16)}</button><button class="link-button sheet-aside" data-action="tutorial-start">Take the tutorial</button>` : `<button class="button primary" data-action="close-modal">Start playing ${I('Arrow', 16)}</button>`}`;
}

// 24 foil pieces for a level-up or a win. Positions come from the index, so a re-render never reshuffles them.
function confetti() {
  return `<div class="confetti" aria-hidden="true">${Array.from({ length: 24 }, (_, index) => `<i style="--x:${(index * 37) % 100};--r:${(index * 67) % 360};--d:${(index * 53) % 9};--c:${index % 4}"></i>`).join('')}</div>`;
}

export { confetti, howToBody, nextMoveCard };
