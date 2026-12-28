import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';
import { api } from '../lib/api.js';
import { demoCalibrate, demoPlacement, isDemo } from '../lib/demoStore.js';
import { loadDemoPlacement } from '../lib/demoLessons.js';
import { art } from './school.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';
import { t, tPlacementPrompt } from '../lib/i18n.js';

// ------------------------------------------------------------------------------------------------
// Every string the first-run quiz, the placement check and the level locks show lives here, so a
// wording change is a one-line edit. The quiz wording is the owner's own (spec 2026-11-24); the rest
// was approved by the owner on 2026-11-25.
// ------------------------------------------------------------------------------------------------
export const COPY = {
  quiz: [
    { key: 'skill', title: 'How would you describe your eye for style?', options: [
      { value: 1, label: 'Style Rookie', note: "I mostly dress for comfort and haven't studied fashion rules yet." },
      { value: 2, label: 'Everyday Dresser', note: 'I know basic matching, but want to build sharper, more intentional outfits.' },
      { value: 3, label: 'Fashion Enthusiast', note: 'I pay attention to silhouettes, color harmony, and trends when I get dressed.' },
      { value: 4, label: 'Seasoned Stylist', note: 'Proportion, layering, and dress codes are second nature—test me to skip ahead.' },
    ] },
    { key: 'motivation', title: 'What is your main goal in AURA?', options: [
      { value: 'duels', label: 'Win 1v1 Fit Clash Duels' },
      { value: 'eye', label: 'Train My Eye' },
      { value: 'wardrobe', label: 'Upgrade My Daily Wardrobe' },
      { value: 'voter', label: 'Become a Top Voter' },
    ] },
    { key: 'aesthetic', title: 'Which style world speaks to you most?', options: [
      { value: 'minimalist', label: 'Clean Minimalist' },
      { value: 'retro90s', label: '90s Retro' },
      { value: 'cyberstreet', label: 'Cyberpunk Streetwear' },
      { value: 'editorial', label: 'High-Fashion Editorial' },
    ] },
    { key: 'goal', title: 'What is your daily style goal?', options: [
      { value: 'casual', label: 'Casual', note: '(1 lesson/day)' },
      { value: 'regular', label: 'Regular', note: '(2 lessons/day)' },
      { value: 'runway', label: 'Runway Ready', note: '(2+ lessons + daily fit upload)' },
    ] },
  ],
  forkTitle: 'Skip Chapter I?',
  forkCheck: 'Take the 3-look check',
  forkSkip: 'Start Chapter I',
  checkPrompt: 'Which works?', // the server's own prompt wins when it sends one
  passReward: (paid) => `+${paid} AURA`,
  openCloset: 'Open the Closet',
  startChapter: 'Start Chapter I',
  back: 'Back',
  chapterSkipped: 'Skipped', // a Chapter I header after a passed placement check
  // level 1 opens the Wardrobe (below it the tab is a locked slot); Chapter I opens clash entries
  lockBadge: 'L1',
  lockToast: 'Reach level 1',
  lockedLabel: (name) => `${name}, locked until level 1`,
  entryBadge: 'Ch I',
  entryLock: 'Finish Chapter I to enter clashes',
  entriesAfter: 'Entries open after Chapter I.',
  streakLearn: 'Take a lesson to keep your streak',
  duelLock: 'Reach level 2 to create clashes.',
  closetUnlocked: 'Wardrobe unlocked',
  entriesUnlocked: 'Entries unlocked',
  howFoot: 'Everyone can vote. Level 1 opens the Wardrobe. Chapter I opens entries. Level 2 lets you start your own clash.',
};

const TOTAL_CHECK = 3;

// -- view -------------------------------------------------------------------------------------------

const bar = (now, of) => `<div class="calib-bar" role="progressbar" aria-label="${e(t('calibration.progressAria', 'Progress'))}" aria-valuemin="0" aria-valuemax="${of}" aria-valuenow="${now}"><i style="--p:${(100 * now / of).toFixed(1)}%"></i></div>`;
const back = (show) => `<button type="button" class="calib-back" data-action="calib-back" ${show ? '' : 'hidden'} aria-label="${e(t('calibration.back', COPY.back))}">${I('Arrow', 18, 'flip')}</button>`;
const head = (title) => `<h2 id="calib-title" class="calib-title" tabindex="-1" autofocus>${e(title)}</h2>`;
const frame = (inner, now, of, showBack) => `<section class="calib-screen" role="dialog" aria-modal="true" aria-labelledby="calib-title">${bar(now, of)}<div class="calib-top">${back(showBack)}</div><div class="calib-body">${inner}</div></section>`;

const QUIZ_KEYS = [
  { title: 'calibration.q1Title', opts: [['calibration.q1o1Label', 'calibration.q1o1Note'], ['calibration.q1o2Label', 'calibration.q1o2Note'], ['calibration.q1o3Label', 'calibration.q1o3Note'], ['calibration.q1o4Label', 'calibration.q1o4Note']] },
  { title: 'calibration.q2Title', opts: [['calibration.q2o1'], ['calibration.q2o2'], ['calibration.q2o3'], ['calibration.q2o4']] },
  { title: 'calibration.q3Title', opts: [['calibration.q3o1'], ['calibration.q3o2'], ['calibration.q3o3'], ['calibration.q3o4']] },
  { title: 'calibration.q4Title', opts: [['calibration.q4o1Label', 'calibration.q4o1Note'], ['calibration.q4o2Label', 'calibration.q4o2Note'], ['calibration.q4o3Label', 'calibration.q4o3Note']] },
];

function quizBody(c) {
  const step = COPY.quiz[c.step]; const chosen = c.answers[step.key];
  const keys = QUIZ_KEYS[c.step];
  const opts = step.options.map((opt, index) => {
    const [lk, nk] = keys?.opts?.[index] || [];
    const label = lk ? t(lk, opt.label) : opt.label;
    const note = opt.note ? (nk ? t(nk, opt.note) : opt.note) : '';
    return `<button type="button" class="calib-opt${step.key === 'skill' ? ' is-skill' : ''}" data-action="calib-pick" data-id="${e(opt.value)}" aria-pressed="${chosen === opt.value}" ${c.busy ? 'disabled' : ''}><kbd aria-hidden="true">${step.key === 'skill' ? String(index + 1).padStart(2, '0') : index + 1}</kbd><span class="calib-opt-text"><strong>${e(label)}</strong>${note ? `<small>${e(note)}</small>` : ''}</span></button>`;
  }).join('');
  const hello = c.step ? '' : closet2dTag(EXPRESSIONS.firstVisit, { play: true, who: 'first-visit', kind: 'c2-spot' });
  const title = keys ? t(keys.title, step.title) : step.title;
  return frame(`${hello}${head(title)}<div class="calib-opts" role="group" aria-labelledby="calib-title">${opts}</div>`, c.step + (c.busy ? 1 : 0), COPY.quiz.length, c.step > 0 && !c.busy);
}

function forkBody() {
  return frame(`${head(t('calibration.forkTitle', COPY.forkTitle))}<div class="calib-actions"><button type="button" class="button primary calib-go" data-action="calib-check"><kbd aria-hidden="true">1</kbd>${e(t('calibration.forkCheck', COPY.forkCheck))} ${I('Arrow', 16)}</button><button type="button" class="button outline calib-go" data-action="calib-skip"><kbd aria-hidden="true">2</kbd>${e(t('calibration.forkSkip', COPY.forkSkip))}</button></div>`, COPY.quiz.length, COPY.quiz.length, false);
}

function checkBody(c) {
  const prompt = tPlacementPrompt(c.prompt || COPY.checkPrompt);
  if (!c.items) return frame(`${head(prompt)}<p class="calib-wait" role="status">${closet2dTag(EXPRESSIONS.scanning, { kind: 'c2-spot' })}<span class="sr-only">${e(t('calibration.loading', 'Loading'))}</span></p>`, 0, TOTAL_CHECK, true);
  const item = c.items[c.at]; const chosen = c.picks[item.id];
  const pics = item.options.map((opt, index) => `<button type="button" class="calib-pic" data-action="check-pick" data-id="${e(opt.id)}" aria-pressed="${chosen === opt.id}" aria-label="${index + 1}" ${c.busy ? 'disabled' : ''}>${art(opt.image, '')}<kbd aria-hidden="true">${index + 1}</kbd></button>`).join('');
  return frame(`${head(prompt)}<div class="calib-pair" role="group" aria-labelledby="calib-title">${pics}</div>`, c.at + (c.busy ? 1 : 0), c.items.length, c.at > 0 && !c.busy);
}

function resultBody(c) {
  const { score, total, passed, paid } = c.result;
  const reward = passed ? `<p class="calib-reward">${sparkle()} ${e(COPY.passReward(paid ?? 100))}</p>` : '';
  const go = passed ? t('calibration.openCloset', COPY.openCloset) : t('calibration.startChapter', COPY.startChapter);
  return frame(`${closet2dTag(passed ? EXPRESSIONS.perfect : EXPRESSIONS.judged, { kind: 'c2-result' })}<h2 id="calib-title" class="calib-title calib-score" tabindex="-1" autofocus>${score}/${total}</h2>${reward}<div class="calib-actions"><button type="button" class="button primary calib-go" data-action="calib-done">${e(go)} ${I('Arrow', 16)}</button></div>`, TOTAL_CHECK, TOTAL_CHECK, false);
}

export function calibrationBody() {
  const c = S.calib;
  if (!c) return '';
  if (c.phase === 'fork') return forkBody();
  if (c.phase === 'check') return checkBody(c);
  if (c.phase === 'result') return resultBody(c);
  return quizBody(c);
}

// -- controller -------------------------------------------------------------------------------------
// app.js hands over what it owns: render, adopting a returned store, the toast, going to a page and
// starting the tutorial once the quiz is over.
let ctx = { render: () => {}, adopt: () => {}, toast: () => {}, go: () => {}, startTutorial: () => {} };
export const initCalibration = (given) => { ctx = { ...ctx, ...given }; };

export const calibrationOpen = () => S.modal === 'calibrate' && Boolean(S.calib);

// The first entry: the quiz opens full screen until the player has been calibrated.
export function startCalibration() {
  S.calib = { phase: 'quiz', step: 0, answers: {}, busy: false, items: null, prompt: '', at: 0, picks: {}, result: null };
  S.modal = 'calibrate'; S.sheetId = ''; S.opener = null;
}

// Re-render, then put focus on the new heading. (Blur first: a focused heading is not morphed.)
// The morph (app.js, ignoreActiveValue) leaves the focused element untouched, so a just-tapped answer
// would keep the previous question's label. Blur whatever has focus in the screen, then focus the new title.
const again = () => { if (document.activeElement?.closest('.calib-screen')) document.activeElement.blur(); ctx.render(); document.querySelector('#calib-title')?.focus({ preventScroll: true }); };

function leave(view) {
  S.calib = null; S.modal = '';
  ctx.startTutorial();
  ctx.go(view);
}

async function submitQuiz(c) {
  c.busy = true; again();
  try {
    const { skill, motivation, aesthetic, goal } = c.answers;
    const store = isDemo ? demoCalibrate(S.store, c.answers) : (await api('/calibration', { method: 'POST', json: { skill, motivation, aesthetic, goal } })).store;
    ctx.adopt(store);
  } catch (error) {
    c.busy = false; again(); ctx.toast(error.message || 'That could not be saved.'); return;
  }
  c.busy = false;
  if (c.answers.skill >= 3 && S.store.placement?.eligible) { c.phase = 'fork'; again(); } else leave('Learn');
}

async function startCheck(c) {
  // Chosen outside the try below: Rollup does not drop dead code inside try blocks, and the demo
  // loader would pull the full lesson manifest (with lesson answers) into the production build.
  const load = isDemo ? loadDemoPlacement : () => api('/placement');
  c.phase = 'check'; c.at = 0; c.picks = {}; c.items = null; again();
  try {
    const data = await load();
    c.items = data.items || []; c.prompt = data.prompt || '';
    if (!c.items.length) throw new Error('No look check right now.');
  } catch (error) { c.phase = 'fork'; again(); ctx.toast(error.message || 'No look check right now.'); return; }
  again();
}

async function submitCheck(c) {
  c.busy = true; again();
  try {
    const res = isDemo ? demoPlacement(S.store, c.picks, c.items.length) : await api('/placement', { method: 'POST', json: { answers: c.picks } });
    ctx.adopt(res.store);
    c.result = { score: res.score, total: res.total ?? c.items.length, passed: res.passed, paid: res.paid };
    c.phase = 'result';
  } catch (error) { ctx.toast(error.message || 'That could not be saved.'); }
  c.busy = false; again();
}

// Returns true when it handled the action.
export function calibrationAction(action, id) {
  const c = S.calib; if (!c || !calibrationOpen()) return false;
  if (action === 'calib-pick' && c.phase === 'quiz' && !c.busy) {
    const step = COPY.quiz[c.step];
    c.answers[step.key] = step.key === 'skill' ? Number(id) : id;
    if (c.step < COPY.quiz.length - 1) { c.step += 1; again(); } else submitQuiz(c);
  } else if (action === 'calib-back' && !c.busy) {
    if (c.phase === 'quiz' && c.step > 0) c.step -= 1;
    else if (c.phase === 'check') { if (c.at > 0) c.at -= 1; else c.phase = 'fork'; }
    again();
  } else if (action === 'calib-check' && c.phase === 'fork') startCheck(c);
  else if (action === 'calib-skip' && c.phase === 'fork') leave('Learn');
  else if (action === 'check-pick' && c.phase === 'check' && c.items && !c.busy) {
    c.picks[c.items[c.at].id] = id;
    if (c.at < c.items.length - 1) { c.at += 1; again(); } else submitCheck(c);
  } else if (action === 'calib-done' && c.phase === 'result') leave(c.result.passed ? 'Wardrobe' : 'Learn');
  else return false;
  return true;
}

// Number keys answer: 1-4 on the quiz, 1 and 2 on the look check and the fork.
export function calibrationKey(event) {
  const c = S.calib;
  if (!c || !calibrationOpen() || event.altKey || event.ctrlKey || event.metaKey || !/^[1-9]$/.test(event.key)) return false;
  const n = Number(event.key);
  if (c.phase === 'quiz') { const opt = COPY.quiz[c.step].options[n - 1]; return opt ? calibrationAction('calib-pick', String(opt.value)) : false; }
  if (c.phase === 'fork') return calibrationAction(n === 1 ? 'calib-check' : n === 2 ? 'calib-skip' : '', '');
  if (c.phase === 'check' && c.items && c.items[c.at].options[n - 1]) return calibrationAction('check-pick', c.items[c.at].options[n - 1].id);
  return false;
}
