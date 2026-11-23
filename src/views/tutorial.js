import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';

// The first-run tutorial, in the order a new player needs things: clothes, a fit, a vote, a clash,
// then the streak star. Which of the first four are done comes from the server (aura/guide.py
// tutorial); the star step is done once the player taps the star. On/done lives in the browser.
// Every player who hasn't finished it starts on the welcome (welcome.js); there is no skip.
const STEPS = {
  piece: { word: 'Wardrobe', icon: 'Wardrobe', view: 'Wardrobe', title: 'Add your clothes', line: 'Snap the pieces you own.' },
  outfit: { word: 'Build', icon: 'Outfit Builder', view: 'Outfit Builder', title: 'Build a fit', line: 'Name it, pick your pieces, save.' },
  enter: { word: 'Clash', icon: 'Crown', view: 'Challenges', title: 'Enter a clash', line: 'Wear your fit and add a mirror shot.' },
  vote: { word: 'Vote', icon: 'Duel', view: 'Battle', title: 'Vote', line: "Pick the look you'd wear." },
  streak: { word: 'Streak', icon: 'Flame', view: '', title: 'Keep your streak', line: 'Tap the star.' }, // the star is on every page
};
const ORDER = ['piece', 'outfit', 'vote', 'enter', 'streak'];

// The tutorial's own clash: three sample duels (public/tutorial, team-supplied photos), judged only here.
// Picks and comments stay in this browser; nothing reaches real players or the leaderboard.
const sample = (n, name, outfit) => ({ id: `tutorial-${n}`, name, outfit, image: `/tutorial/look-${n}.webp`, elo: 1000, sample: true });
const TUTORIAL_CLASH = [
  { theme: 'Mirror check', looks: [sample(1, 'June', 'Black tailoring'), sample(2, 'Mira', 'Red peplum')] },
  { theme: 'Layer it up', looks: [sample(3, 'Theo', 'Burgundy knit'), sample(4, 'Dane', 'Navy over blue')] },
  { theme: 'City walk', looks: [sample(5, 'Rin', 'Leather and buckles'), sample(6, 'Ama', 'Pinstripe and cream')] },
];
const CLASH_ROUNDS = TUTORIAL_CLASH.length;
const COMMENT_CHIPS = ['Color', 'Fit', 'Theme', 'Vibe'];

const tutorialKey = () => `aura-tutorial:${S.user?.id || 'guest'}`;

function readTutorial() {
  try { const saved = JSON.parse(localStorage.getItem(tutorialKey()) || 'null'); if (saved?.mode) return { mode: saved.mode, skip: saved.skip || [], clash: saved.clash || 0, star: Boolean(saved.star) }; } catch { /* private mode or bad JSON */ }
  return { mode: '', skip: [], clash: 0, star: false };
}
function saveTutorial(next) {
  S.tutorial = next;
  try { localStorage.setItem(tutorialKey(), JSON.stringify(next)); } catch { /* private mode: it lasts this visit */ }
}

// A fit check that passed counts before the next refresh lands; one still running holds the step.
// Pieces saving in the background after the add sheet closes (S.saving in app.js).
const savingNow = () => (S.saving || []).some((job) => job.status === 'saving');
// Pieces in the wardrobe plus ones saved in the background but not yet refreshed in (no overlap: app.js drops a
// finished save once its piece arrives). The step needs enough for a fit.
const enoughPieces = () => (S.store?.wardrobe || []).length + (S.saving || []).filter((job) => job.status === 'done').length >= (S.store?.minPieces || 2);
const saveFailed = () => (S.saving || []).some((job) => job.status === 'failed');

const fitJob = () => (S.fitJobs || []).find((job) => ['checking', 'entered'].includes(job.status));

function tutorialSteps() {
  const server = S.store?.tutorial?.steps || [];
  return ORDER.map((key) => {
    const row = server.find((step) => step.key === key) || { key, done: false };
    const done = row.done || (key === 'piece' && enoughPieces()) || (key === 'enter' && fitJob()?.status === 'entered') || (key === 'vote' && (S.tutorial.clash || 0) >= CLASH_ROUNDS) || (key === 'streak' && S.tutorial.star);
    const ready = ['vote', 'streak'].includes(key) ? true : row.ready; // the tutorial clash and the star are always there
    return { ...STEPS[key], ...row, ready, done, skipped: !done && S.tutorial.skip.includes(key) };
  });
}
// The server may put a step first (vote before a clash nobody can enter yet); otherwise loop order.
// On Battle, the practice clash comes first whatever step is next: a new player who opens Battle
// early gets the sample duel to judge, not an empty runway under the veil.
function currentStep() {
  const steps = tutorialSteps();
  const vote = S.view === 'Battle' && steps.find((step) => step.key === 'vote' && !step.done && !step.skipped);
  if (vote) return vote;
  const first = steps.find((step) => step.key === S.store?.tutorial?.current && !step.done && !step.skipped);
  return first || steps.find((step) => !step.done && !step.skipped) || null;
}
const tutorialOn = () => S.tutorial.mode === 'on' && Boolean(S.store?.tutorial);
// The next sample duel, while the vote step is on and no comment is owed.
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

const sameView = (view) => !view || S.view === view || (view === 'Challenges' && S.view === 'Explore');
// On a phone the star sits in the menu drawer, so the menu button comes first.
const starHidden = () => window.matchMedia('(max-width: 920px)').matches && !S.mobileOpen;

// The element the ring points at on the step's page, or null.
// What the spotlight lights: `holes` the player may use, `point` the one the arrow aims at.
// Off the step's page, the light is on that page's menu button. null: no spotlight (a sheet
// is open, or a fit check is running), so the player is never shut in with nothing to tap.
function coachPlan(step) {
  if (!step || S.modal) return null;
  if (['enter', 'own'].includes(step.key) && fitJob()?.status === 'checking') return null;
  // the pieces are on their way: no spotlight on Add a piece while they save
  if (step.key === 'piece' && savingNow()) return null;
  if (!sameView(step.view)) {
    const nav = step.view === 'Challenges' ? 'Explore' : step.view;
    const where = window.matchMedia('(max-width: 920px)').matches ? '.mobile-tabbar' : '.side-nav';
    const button = `${where} [data-view="${nav}"]`;
    return { holes: button, point: button };
  }
  if (step.key === 'piece' && saveFailed()) return { holes: '.wardrobe-card.is-failed .saving-actions, .wardrobe-page .page-actions [data-modal="add-item"]', point: '.wardrobe-card.is-failed [data-action="retry-save"]' };
  if (step.key === 'piece') return { holes: '.wardrobe-page .page-actions [data-modal="add-item"]', point: '.wardrobe-page .page-actions [data-modal="add-item"]' };
  if (step.key === 'outfit') {
    const named = Boolean((S.builder?.name || '').trim()); const picked = (S.builder?.items || []).length;
    return { holes: '.builder-canvas, .builder-pieces', point: !named ? '#outfit-name' : picked < (S.store.minPieces || 2) ? '.picker-piece:not(.picked)' : '[data-action="save-outfit"]' };
  }
  if (step.key === 'create') return { holes: '.lobby-toolbar [data-modal="new-challenge"], .arena-actions [data-modal="new-challenge"]', point: '.lobby-toolbar [data-modal="new-challenge"], .arena-actions [data-modal="new-challenge"]' };
  if (step.key === 'own') {
    const button = step.enter ? `[data-action="enter-challenge"][data-id="${CSS.escape(step.enter)}"]` : '';
    return { holes: button, point: button };
  }
  if (step.key === 'enter') {
    const button = step.enter ? `[data-action="enter-challenge"][data-id="${CSS.escape(step.enter)}"]` : step.create ? '.lobby-toolbar [data-modal="new-challenge"], .arena-actions [data-modal="new-challenge"]' : '';
    return { holes: button, point: button };
  }
  if (step.key === 'streak') return starHidden() ? { holes: '.mobile-menu', point: '.mobile-menu' } : { holes: '.streak-orbit', point: '.streak-orbit' };
  if (step.key === 'vote') return S.tutorialPick ? { holes: '.is-comment .scene-copy', point: '#tutorial-comment' } : { holes: '.duel-stage, .duel-head', point: '' };
  return null;
}

// The second tutorial, once a player reaches the duel level: start a clash, then enter it.
// Which steps are done comes from the server (aura/guide.py duel_tutorial); on/done lives here.
const DUEL_STEPS = {
  create: { word: 'Create', view: 'Challenges', title: 'Start your own clash', line: 'Tap Create a duel. Pick a theme, players and length.' },
  own: { word: 'Enter', view: 'Challenges', title: 'Enter your clash', line: 'Your look and a mirror shot.' },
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
  const line = checking ? 'Checking your fit…' : !here ? 'Tap Explore to go there.' : stuck ? 'Your clash is full.' : step.line;
  const action = stuck ? `<button class="button outline coach-cta" id="coach-next" data-action="duel-tutorial-finish">Finish ${I('Arrow', 14)}</button>` : '';
  return dock(duelSteps(), step, line, action);
}

function duelUnlockBody() {
  return `<span class="fit-eyebrow">LEVEL ${S.store.duelMinLevel || 3}</span><h2 id="duel-unlock-title">Start your own clash.</h2><p class="reward-gain">${sparkle()} Theme · Players · Length</p><button class="button primary" data-action="duel-tutorial-start">Show me ${I('Arrow', 16)}</button>`;
}
function duelDoneBody() {
  return `<span class="fit-eyebrow">YOUR CLASH</span><h2 id="duel-done-title">It’s live.</h2><p class="reward-gain">${sparkle()} Create · Enter · Win</p><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button>`;
}

// One bar at the foot of the page: where you are in five steps, what to do, one button.
function coachDock() {
  if (duelTutorialOn()) return duelDock();
  if (!tutorialOn()) return '';
  const steps = tutorialSteps(); const step = currentStep();
  if (!step) return '';
  const index = steps.findIndex((row) => row.key === step.key);
  const here = sameView(step.view);
  const checking = step.key === 'enter' && fitJob()?.status === 'checking';
  const stuck = here && ((step.key === 'enter' && !step.enter && !step.create) || (step.key === 'vote' && !step.ready));
  const round = Math.min((S.tutorial.clash || 0) + 1, CLASH_ROUNDS);
  const voteLine = S.tutorialPick ? 'Say why you picked it.' : `Double-tap or drag the look you’d wear. ${round} of ${CLASH_ROUNDS}.`;
  const line = checking ? 'Checking your fit…' : step.key === 'piece' && savingNow() ? 'Saving your clothes…' : step.key === 'piece' && saveFailed() ? 'Tap Retry, or add another piece.' : stuck ? 'Nothing open yet.' : step.key === 'streak' && starHidden() ? 'Open the menu.' : !here ? `Tap ${{ piece: 'Wardrobe', outfit: 'Builder', enter: 'Explore', vote: 'Battle' }[step.key]} to go there.` : step.key === 'vote' ? voteLine : step.line;
  const action = checking ? '' : stuck
    ? `<button class="button outline coach-cta" id="coach-next" data-action="tutorial-skip-step" data-id="${step.key}">${steps.filter((row) => !row.done && !row.skipped).length === 1 ? 'Finish' : 'Next step'} ${I('Arrow', 14)}</button>`
    : '';
  return dock(steps, step, line, action);
}

function tutorialDoneBody() {
  return `<span class="fit-eyebrow">TUTORIAL</span><h2 id="tutorial-done-title">You're in the game.</h2><p class="reward-gain">${sparkle()} Wardrobe · Fit · Vote · Clash · Streak</p><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button>`;
}

export { CLASH_ROUNDS, TUTORIAL_CLASH, tutorialCommentScene, tutorialPair, STEPS, coachDock, coachPlan, currentStep, readTutorial, saveTutorial, tutorialDoneBody, tutorialOn, duelDoneBody, duelStep, duelTutorialOn, duelUnlockBody, readDuelTutorial, saveDuelTutorial };
