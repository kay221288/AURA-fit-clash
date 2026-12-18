import { S, enterOpen, closetOpen } from '../state.js';
import { COPY } from './calibration.js';
import { e, I, sparkle } from '../lib/ui.js';

// The first-run tutorial, in loop order: a Style School lesson, then (once level 1 opens the Wardrobe and
// Clash) a first wardrobe piece, a judged clash, a clash entry and the streak star.
// Which steps exist and are done comes from the server (aura/guide.py tutorial: below level 1 it lists only
// calibrate and lesson, so the coach never points at a locked tab); the star step is done once the player
// taps the star. On/done lives in the browser. The quiz (calibration.js) is full screen, not a coach step.
// Every player who hasn't finished it starts it after the quiz; there is no skip.
const STEPS = {
  lesson: { word: 'Learn', icon: 'Learn', view: 'Learn', title: 'Take lesson 1', line: 'Tap the glowing tag.' },
  piece: { word: 'Wardrobe', icon: 'Wardrobe', view: 'Wardrobe', title: 'Add a piece', line: 'Photograph something you own.' },
  vote: { word: 'Judge', icon: 'Duel', view: 'Battle', title: 'Judge a clash', line: "Pick the look you'd wear." },
  enter: { word: 'Enter', icon: 'Crown', view: 'Battle', title: 'Enter a clash', line: 'Rack, then mirror.' },
  closet: { word: 'C.L.O.S.E.T.', icon: 'Sparkle', view: '', title: 'Call C.L.O.S.E.T.', line: 'Need me, darling? Press this button—or just call me with the microphone.' },
  streak: { word: 'Streak', icon: 'Flame', view: '', title: 'Keep your streak', line: 'Tap the seal.' }, // the seal is on every page
};
const ORDER = ['lesson', 'piece', 'streak', 'vote', 'closet', 'enter'];

// The tutorial's own clash: three sample duels (public/tutorial, team-supplied photos), judged only here.
// Picks and comments stay in this browser; nothing reaches real players or the leaderboard.
const sample = (n, name, outfit) => ({ id: `tutorial-${n}`, name, outfit, image: `/tutorial/look-${n}.webp`, elo: 1000, sample: true });
const TUTORIAL_CLASH = [
  { theme: 'Mirror check', looks: [sample(1, 'June', 'Black tailoring'), sample(2, 'Mira', 'Red peplum')] },
  { theme: 'Layer it up', looks: [sample(3, 'Theo', 'Burgundy knit'), sample(4, 'Dane', 'Navy over blue')] },
  { theme: 'City walk', looks: [sample(5, 'Rin', 'Leather and buckles'), sample(6, 'Ama', 'Pinstripe and cream')] },
];
const CLASH_ROUNDS = TUTORIAL_CLASH.length;
const COMMENT_CHIPS = ['Color', 'Proportion', 'Silhouette', 'Fit', 'Occasion'];

const tutorialKey = () => `aura-tutorial:${S.user?.id || 'guest'}`;

function readTutorial() {
  try { const saved = JSON.parse(localStorage.getItem(tutorialKey()) || 'null'); if (saved?.mode) return { mode: saved.mode, skip: saved.skip || [], clash: saved.clash || 0, closet: Boolean(saved.closet), star: Boolean(saved.star) }; } catch { /* private mode or bad JSON */ }
  return { mode: '', skip: [], clash: 0, closet: false, star: false };
}
function saveTutorial(next) {
  S.tutorial = next;
  try { localStorage.setItem(tutorialKey(), JSON.stringify(next)); } catch { /* private mode: it lasts this visit */ }
}

// A fit check that passed counts before the next refresh lands; one still running holds the step.
const lessonsDone = () => (S.store?.school?.lessonsDone || 0) >= 1;
const lessonReady = () => (S.store?.school?.units || []).some((unit) => unit.lessons.some((lesson) => lesson.ready));

const fitJob = () => (S.fitJobs || []).find((job) => ['checking', 'entered'].includes(job.status));

function tutorialSteps() {
  const server = S.store?.tutorial?.steps || [];
  const shown = ORDER.filter((key) => (['streak', 'closet'].includes(key) ? closetOpen() : server.some((step) => step.key === key)));
  return shown.map((key) => {
    const row = server.find((step) => step.key === key) || { key, done: false };
    const done = row.done || (key === 'lesson' && lessonsDone()) || (key === 'piece' && (S.store?.wardrobe || []).length > 0) || (key === 'enter' && fitJob()?.status === 'entered') || (key === 'vote' && (S.tutorial.clash || 0) >= CLASH_ROUNDS) || (key === 'closet' && S.tutorial.closet) || (key === 'streak' && S.tutorial.star);
    // the tutorial clash, C.L.O.S.E.T. button and the star are always there; a lesson only once one is ready
    const ready = ['vote', 'closet', 'streak'].includes(key) ? true : key === 'lesson' ? lessonReady() : key === 'piece' ? row.ready !== false : row.ready;
    return { ...STEPS[key], ...row, ready, done, skipped: !done && S.tutorial.skip.includes(key) };
  });
}
// Follow ORDER so client-side steps (streak after piece, closet after vote) are never skipped.
function currentStep() {
  return tutorialSteps().find((step) => !step.done && !step.skipped) || null;
}
const tutorialOn = () => S.tutorial.mode === 'on' && Boolean(S.store?.tutorial);
// While the player is still on Learn, Wardrobe or Streak in the tutorial, Clash shows the locked mirror wall.
function tutorialClashLocked() {
  if (!tutorialOn()) return false;
  const step = currentStep();
  return Boolean(step && ['lesson', 'piece', 'streak'].includes(step.key));
}
// Fallback sample duel only if no Practice Clash looks are available on the vote step.
function tutorialPair() {
  if (!tutorialOn() || S.tutorialPick || currentStep()?.key !== 'vote') return null;
  const round = S.tutorial.clash || 0; const pair = TUTORIAL_CLASH[round];
  return pair ? { left: pair.looks[0], right: pair.looks[1], theme: pair.theme, pairKey: `tutorial-${round}`, tutorial: true, round } : null;
}

// After a pick: the chosen look and a comment on why. Chips fill the box; Send moves on.
function tutorialCommentScene(board) {
  const pick = S.tutorialPick; if (!pick) return '';
  const chips = COMMENT_CHIPS.map((chip) => `<button type="button" data-action="tutorial-chip" data-tag="${chip}">${chip}</button>`).join('');
  return `<div class="arena-scene is-waiting is-comment"><div class="duel-lane lane-left">${board(pick.winner, 'back')}</div><div class="scene-copy"><h2>Why ${e(pick.winner.name)}’s look?</h2><form class="comment-form" id="tutorial-comment-form"><div class="comment-chips" role="group" aria-label="Quick reasons">${chips}</div><label class="sr-only" for="tutorial-comment">Your comment</label><textarea id="tutorial-comment" name="comment" rows="2" maxlength="140" required placeholder="e.g. The coat makes it"></textarea><button class="button primary" type="submit">Send ${I('Arrow', 15)}</button></form></div></div>`;
}

const sameView = (view) => !view || S.view === view;
// On a phone the star sits in the menu drawer, so the menu button comes first.

// The element the ring points at on the step's page, or null.
// What the spotlight lights: `holes` the player may use, `point` the one the arrow aims at.
// Off the step's page, the light is on that page's menu button. null: no spotlight (a sheet
// is open, or a fit check is running), so the player is never shut in with nothing to tap.
function coachPlan(step) {
  if (!step || S.modal) return null;
  if (S.lesson || S.exam) return null; // a lesson, its done screen and an exam are never covered
  if (['enter', 'own'].includes(step.key) && fitJob()?.status === 'checking') return null;
  if (!sameView(step.view)) {
    const where = window.matchMedia('(max-width: 920px)').matches ? '.mobile-tabbar' : '.side-nav';
    const button = `${where} [data-view="${step.view}"]`;
    return { holes: button, point: button };
  }
  if (step.key === 'lesson') return { holes: '.tag.is-now .tag-card', point: '.tag.is-now .tag-card' };
  if (step.key === 'piece') return { holes: '.page-actions [data-modal="add-item"], .wardrobe-grid .empty-state [data-modal="add-item"]', point: '.page-actions [data-modal="add-item"]' };
  if (step.key === 'create') return { holes: '.clash-open [data-modal="new-challenge"]', point: '.clash-open [data-modal="new-challenge"]' };
  if (step.key === 'own') {
    const button = step.enter ? `[data-action="enter-challenge"][data-id="${CSS.escape(step.enter)}"]` : '';
    return { holes: button, point: button };
  }
  if (step.key === 'enter') {
    const button = step.enter ? `[data-action="enter-challenge"][data-id="${CSS.escape(step.enter)}"]` : step.create ? '.clash-open [data-modal="new-challenge"]' : '';
    return { holes: button, point: button };
  }
  if (step.key === 'closet') return { holes: '.closet-call', point: '.closet-call' };
  if (step.key === 'streak') return { holes: '.streak-orbit', point: '.streak-orbit' }; // the sidebar's, or the bottom bar's on phones
  if (step.key === 'vote') return S.tutorialPick ? { holes: '.is-comment .scene-copy', point: '#tutorial-comment' } : { holes: '.duel-stage, .duel-head', point: '.duel-head' };
  return null;
}

// The second tutorial, once a player reaches the duel level: start a clash, then enter it.
// Which steps are done comes from the server (aura/guide.py duel_tutorial); on/done lives here.
const DUEL_STEPS = {
  create: { word: 'Create', view: 'Battle', title: 'Start your own clash', line: 'Tap Create a duel. Pick a theme, players and length.' },
  own: { word: 'Enter', view: 'Battle', title: 'Enter your clash', line: 'Your look and a mirror shot.' },
};
const DUEL_ORDER = ['create', 'own'];
const duelKey = () => `aura-duel-tutorial:${S.user?.id || 'guest'}`;
function readDuelTutorial() {
  try { return localStorage.getItem(duelKey()) || ''; } catch { return ''; }
}
function saveDuelTutorial(mode) {
  S.duelTutorial = mode;
  try { localStorage.setItem(duelKey(), mode); } catch { /* private mode: it lasts this visit */ }
}
const duelTutorialOn = () => S.duelTutorial === 'on' && !tutorialOn() && Boolean(S.store?.duelTutorial?.unlocked);
function duelSteps() {
  const server = S.store?.duelTutorial?.steps || [];
  return DUEL_ORDER.map((key) => {
    const row = server.find((step) => step.key === key) || { key, done: false };
    return { ...DUEL_STEPS[key], ...row, done: row.done || (key === 'own' && fitJob()?.status === 'entered') };
  });
}
const duelStep = () => (duelTutorialOn() ? duelSteps().find((step) => !step.done) || null : null);

function dock(steps, step, line, action) {
  const index = steps.findIndex((row) => row.key === step.key);
  const track = steps.map((row, at) => `<li class="${row.done ? 'is-done' : at === index ? 'is-now' : ''}" aria-label="${e(row.word)}${row.done ? ', done' : at === index ? ', now' : ''}">${row.done ? I('Check', 12) : at + 1}</li>`).join('');
  // While a sheet is open the dock stays put but out of reach: visibility, not display, so its entrance doesn't replay.
  return `<aside class="coach-dock" id="coach-dock" ${S.modal ? 'inert data-covered' : ''} aria-label="Tutorial, step ${index + 1} of ${steps.length}" aria-live="polite"><ol class="coach-track">${track}</ol><div class="coach-copy"><strong>${e(step.title)}</strong><span>${e(line)}</span></div>${action}</aside>`;
}

function duelDock() {
  const step = duelStep(); if (!step) return '';
  const here = sameView(step.view);
  const checking = step.key === 'own' && fitJob()?.status === 'checking';
  const stuck = here && step.key === 'own' && !step.enter && !checking;
  const line = checking ? 'Checking your fit…' : !here ? 'Tap Clash to go there.' : stuck ? 'Your clash is full.' : step.line;
  const action = stuck ? `<button class="button outline coach-cta" id="coach-next" data-action="duel-tutorial-finish">Finish ${I('Arrow', 14)}</button>` : '';
  return dock(duelSteps(), step, line, action);
}

function duelUnlockBody() {
  return `<span class="fit-eyebrow">LEVEL ${S.store.duelMinLevel || 2}</span><h2 id="duel-unlock-title">Start your own clash.</h2><p class="reward-gain">${sparkle()} Theme · Players · Length</p><button class="button primary" data-action="duel-tutorial-start">Show me ${I('Arrow', 16)}</button>`;
}
function duelDoneBody() {
  return `<span class="fit-eyebrow">YOUR CLASH</span><h2 id="duel-done-title">It’s live.</h2><p class="reward-gain">${sparkle()} Create · Enter · Win</p><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button>`;
}

// Tutorial window (.coach-dock) is replaced by C.L.O.S.E.T.'s own dialogue bubble (.coach-say).
function coachDock() {
  return '';
}

function coachDialogue() {
  if (S.lesson || S.exam || S.modal) return '';
  if (duelTutorialOn()) {
    const step = duelStep();
    if (!step) return '';
    const here = sameView(step.view);
    const checking = step.key === 'own' && fitJob()?.status === 'checking';
    const stuck = here && step.key === 'own' && !step.enter && !checking;
    return checking ? 'Checking your fit…' : !here ? 'Tap Clash to start your own clash.' : stuck ? 'Your clash is full, darling.' : step.line;
  }
  if (!tutorialOn()) return '';
  const step = currentStep();
  if (!step) return '';
  const here = sameView(step.view);
  const checking = step.key === 'enter' && fitJob()?.status === 'checking';
  const locked = step.key === 'enter' && !enterOpen();
  const round = Math.min((S.tutorial.clash || 0) + 1, CLASH_ROUNDS);
  const hasPractice = Boolean((S.store?.practice || []).length);
  const voteLine = S.tutorialPick
    ? 'Tell me why you picked it, darling.'
    : hasPractice
      ? 'Welcome to Practice Clash, darling. Same-style looks go head-to-head — tap the one you’d wear to earn AURA.'
      : `Judge the look you’d wear — tap twice to choose. ${round} of ${CLASH_ROUNDS}.`;
  if (checking) return 'Checking your fit…';
  if (locked) return 'Finish Chapter II to enter a clash, darling.';
  if (!here) return step.key === 'vote' ? 'Wardrobe done — tap Clash to try Practice Clash.' : `Tap ${{ lesson: 'Learn', piece: 'Wardrobe', enter: 'Clash', vote: 'Clash' }[step.key]} to go there.`;
  return step.key === 'vote' ? voteLine : step.key === 'closet' ? step.line : `${step.title} — ${step.line}`;
}

function tutorialDoneBody() {
  return `<span class="fit-eyebrow">TUTORIAL</span><h2 id="tutorial-done-title">You're in the game.</h2><p class="reward-gain">${sparkle()} Learn · Wardrobe · Streak · Judge · C.L.O.S.E.T. · Enter</p><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button>`;
}

export { CLASH_ROUNDS, TUTORIAL_CLASH, tutorialClashLocked, tutorialCommentScene, tutorialPair, STEPS, coachDialogue, coachDock, coachPlan, currentStep, readTutorial, saveTutorial, tutorialDoneBody, tutorialOn, duelDoneBody, duelStep, duelTutorialOn, duelUnlockBody, readDuelTutorial, saveDuelTutorial };
