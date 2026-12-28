import { closetOpen, enterOpen } from '../state.js';
import { HOWTO_TUTORIALS } from './tutorial.js';
import { e, I, sparkle } from '../lib/ui.js';
import { t } from '../lib/i18n.js';

const TUTORIAL_KEYS = {
  lesson: ['tutorial.tLessonTitle', 'tutorial.tLessonSub'],
  exam: ['tutorial.tExamTitle', 'tutorial.tExamSub'],
  piece: ['tutorial.tPieceTitle', 'tutorial.tPieceSub'],
  coins: ['tutorial.tCoinsTitle', 'tutorial.tCoinsSub'],
  streak: ['tutorial.tStreakTitle', 'tutorial.tStreakSub'],
  diary: ['tutorial.tDiaryTitle', 'tutorial.tDiarySub'],
  menu: ['tutorial.tMenuTitle', 'tutorial.tMenuSub'],
  vote: ['tutorial.tVoteTitle', 'tutorial.tVoteSub'],
  verify: ['tutorial.tVerifyTitle', 'tutorial.tVerifySub'],
  duel: ['tutorial.tDuelTitle', 'tutorial.tDuelSub'],
  leaderboard: ['tutorial.tLbTitle', 'tutorial.tLbSub'],
  profile: ['tutorial.tProfileTitle', 'tutorial.tProfileSub'],
};

function howToBody() {
  const moves = [
    { key: 'lesson', word: t('guide.moveLearn', 'Learn'), icon: 'Learn', line: t('guide.moveLearnLine', 'Two-minute lessons: color, fit, proportion.') },
    { key: 'vote', word: t('guide.moveJudge', 'Judge'), icon: 'Duel', line: t('guide.moveJudgeLine', "Pick the look you'd wear, and say why.") },
    { key: 'look', word: t('guide.moveEnter', 'Enter'), icon: 'Crown', line: t('guide.moveEnterLine', 'Hang your pieces, snap a mirror selfie. Most picks wins.') },
  ];
  const entryBadge = t('calibration.entryBadge', 'Ch I');
  const entryLock = t('calibration.entryLock', 'Finish Chapter I to enter clashes');
  const lvl1Badge = t('profile.levelLabel', 'Level {level}', { level: 1 });
  const howFoot = t('calibration.howFoot', 'Everyone can vote. Level 1 opens the Wardrobe. Chapter I opens entries. Level 2 lets you start your own clash.');

  const guides = HOWTO_TUTORIALS.map((topic) => {
    const locked = (topic.need === 'closet' && !closetOpen()) || (topic.need === 'enter' && !enterOpen());
    const lockTag = locked ? ` <b class="lock-tag">${I('Lock', 10)} ${e(topic.need === 'enter' ? entryBadge : lvl1Badge)}</b>` : '';
    const iconSvg = topic.icon === 'Sparkle' ? sparkle() : I(topic.icon, 16);
    const [tk, sk] = TUTORIAL_KEYS[topic.key] || [];
    const title = tk ? t(tk, topic.title) : topic.title;
    const sub = sk ? t(sk, topic.sub) : topic.sub;
    return `<button type="button" class="howto-guide-btn${locked ? ' is-locked' : ''}" data-action="tutorial-replay" data-id="${e(topic.key)}"><span class="howto-guide-ico" aria-hidden="true">${iconSvg}</span><span class="howto-guide-copy"><strong>${e(title)}${lockTag}</strong><small>${e(sub)}</small></span></button>`;
  }).join('');

  return `<span class="fit-eyebrow">${e(t('guide.eyebrow', 'HOW TO PLAY'))}</span><h2 id="howto-title">${t('guide.title', 'Three moves. <em>One crown.</em>')}</h2><ol class="howto-steps">${moves.map((step, index) => { const locked = step.key === 'look' && !enterOpen(); return `<li style="--i:${index}" ${locked ? `class="is-locked" aria-label="${e(`${step.word}: ${entryLock}`)}"` : ''}><span class="howto-art" aria-hidden="true">${I(step.icon, 26)}<b>${index + 1}</b></span><div><strong>${e(step.word)}${locked ? ` <b class="lock-tag">${I('Lock', 11)} ${e(entryBadge)}</b>` : ''}</strong><p>${e(step.line)}</p></div></li>`; }).join('')}</ol><p class="howto-foot">${sparkle()}<span>${t('guide.auraFoot', '<strong>AURA</strong> is your score. {foot}', { foot: e(howFoot) })}</span></p><div class="howto-guides-wrap"><span class="howto-guides-label">${e(t('guide.guidesLabel', 'Tap any guide — C.L.O.S.E.T. will show you'))}</span><div class="howto-guides">${guides}</div></div><button class="button primary" data-action="close-modal">${e(t('guide.startPlaying', 'Start playing'))} ${I('Arrow', 16)}</button><button class="link-button sheet-aside" data-action="tutorial-start">${e(t('guide.fullTutorial', 'Take the full tutorial'))}</button>`;
}

function confetti() {
  return `<div class="confetti" aria-hidden="true">${Array.from({ length: 24 }, (_, index) => `<i style="--x:${(index * 37) % 100};--r:${(index * 67) % 360};--d:${(index * 53) % 9};--c:${index % 4}"></i>`).join('')}</div>`;
}

export { confetti, howToBody };
