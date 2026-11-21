import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';

// The first-run tutorial, in the order a new player needs things: clothes, a fit, a clash, a vote.
// Which steps are done comes from the server (aura/guide.py tutorial); on/skipped lives in the browser.
const STEPS = {
  piece: { word: 'Wardrobe', icon: 'Wardrobe', view: 'Wardrobe', title: 'Add your clothes', line: 'Snap the pieces you own.' },
  outfit: { word: 'Build', icon: 'Outfit Builder', view: 'Outfit Builder', title: 'Build a fit', line: 'Pick your pieces, then save the look.' },
  enter: { word: 'Clash', icon: 'Crown', view: 'Challenges', title: 'Enter a clash', line: 'Wear your fit and add a mirror shot.' },
  vote: { word: 'Vote', icon: 'Duel', view: 'Battle', title: 'Vote', line: "Pick the look you'd wear." },
};
const ORDER = ['piece', 'outfit', 'enter', 'vote'];

// The tutorial's own clash: three sample duels (public/tutorial, Pexels photos), judged only here.
// Picks and comments stay in this browser; nothing reaches real players or the leaderboard.
const sample = (n, name, outfit) => ({ id: `tutorial-${n}`, name, outfit, image: `/tutorial/look-${n}.webp`, elo: 1000, sample: true });
const TUTORIAL_CLASH = [
  { theme: 'Street style', looks: [sample(1, 'Mira', 'Denim day'), sample(2, 'June', 'Lace at night')] },
  { theme: 'Layer it up', looks: [sample(3, 'Theo', 'Camel coat'), sample(4, 'Kofi', 'Plaid and stripes')] },
  { theme: 'Utility', looks: [sample(5, 'Dane', 'Utility vest'), sample(6, 'Ama', 'All white')] },
];
const CLASH_ROUNDS = TUTORIAL_CLASH.length;
const COMMENT_CHIPS = ['Color', 'Fit', 'Theme', 'Vibe'];

const tutorialKey = () => `aura-tutorial:${S.user?.id || 'guest'}`;

function readTutorial() {
  try { const saved = JSON.parse(localStorage.getItem(tutorialKey()) || 'null'); if (saved?.mode) return { mode: saved.mode, skip: saved.skip || [], clash: saved.clash || 0 }; } catch { /* private mode or bad JSON */ }
  return { mode: '', skip: [], clash: 0 };
}
function saveTutorial(next) {
  S.tutorial = next;
  try { localStorage.setItem(tutorialKey(), JSON.stringify(next)); } catch { /* private mode: it lasts this visit */ }
}

// A fit check that passed counts before the next refresh lands; one still running holds the step.
// Pieces saving in the background after the add sheet closes (S.saving in app.js).
const savingNow = () => (S.saving || []).some((job) => job.status === 'saving');
const savedOne = () => (S.saving || []).some((job) => job.status === 'done');
const saveFailed = () => (S.saving || []).some((job) => job.status === 'failed');

const fitJob = () => (S.fitJobs || []).find((job) => ['checking', 'entered'].includes(job.status));

function tutorialSteps() {
  const server = S.store?.tutorial?.steps || [];
  return ORDER.map((key) => {
    const row = server.find((step) => step.key === key) || { key, done: false };
    const done = row.done || (key === 'piece' && savedOne()) || (key === 'enter' && fitJob()?.status === 'entered') || (key === 'vote' && (S.tutorial.clash || 0) >= CLASH_ROUNDS);
    const ready = key === 'vote' ? true : row.ready; // the tutorial clash is always there to judge
    return { ...STEPS[key], ...row, ready, done, skipped: !done && S.tutorial.skip.includes(key) };
  });
}
// The server may put a step first (vote before a clash nobody can enter yet); otherwise loop order.
function currentStep() {
  const steps = tutorialSteps();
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

const sameView = (view) => S.view === view || (view === 'Challenges' && S.view === 'Explore');

// The element the ring points at on the step's page, or null.
// What the spotlight lights: `holes` the player may use, `point` the one the arrow aims at.
// Off the step's page, the light is on that page's menu button. null: no spotlight (a sheet
// is open, or a fit check is running), so the player is never shut in with nothing to tap.
function coachPlan(step) {
  if (!step || S.modal) return null;
  if (step.key === 'enter' && fitJob()?.status === 'checking') return null;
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
  if (step.key === 'outfit') return { holes: '.builder-canvas, .builder-pieces', point: (S.builder?.items || []).length ? '[data-action="save-outfit"]' : '.picker-piece' };
  if (step.key === 'enter') {
    const button = step.enter ? `[data-action="enter-challenge"][data-id="${CSS.escape(step.enter)}"]` : step.create ? '.lobby-toolbar [data-modal="new-challenge"], .arena-actions [data-modal="new-challenge"]' : '';
    return { holes: button, point: button };
  }
  if (step.key === 'vote') return S.tutorialPick ? { holes: '.is-comment .scene-copy', point: '#tutorial-comment' } : { holes: '.duel-stage, .duel-head', point: '' };
  return null;
}

// One bar at the foot of the page: where you are in four steps, what to do, one button.
function coachDock() {
  if (!tutorialOn()) return '';
  const steps = tutorialSteps(); const step = currentStep();
  if (!step) return '';
  const index = steps.findIndex((row) => row.key === step.key);
  const here = sameView(step.view);
  const checking = step.key === 'enter' && fitJob()?.status === 'checking';
  const stuck = here && ((step.key === 'enter' && !step.enter && !step.create) || (step.key === 'vote' && !step.ready));
  const round = Math.min((S.tutorial.clash || 0) + 1, CLASH_ROUNDS);
  const voteLine = S.tutorialPick ? 'Say why you picked it.' : `Double-tap or drag the look you’d wear. ${round} of ${CLASH_ROUNDS}.`;
  const line = checking ? 'Checking your fit…' : step.key === 'piece' && savingNow() ? 'Saving your clothes…' : step.key === 'piece' && saveFailed() ? 'Tap Retry, or add another piece.' : stuck ? 'Nothing open yet.' : !here ? `Tap ${{ piece: 'Wardrobe', outfit: 'Builder', enter: 'Explore', vote: 'Battle' }[step.key]} to go there.` : step.key === 'vote' ? voteLine : step.line;
  const action = checking ? '' : stuck
    ? `<button class="button outline coach-cta" id="coach-next" data-action="tutorial-skip-step" data-id="${step.key}">${steps.filter((row) => !row.done && !row.skipped).length === 1 ? 'Finish' : 'Next step'} ${I('Arrow', 14)}</button>`
    : '';
  const track = steps.map((row, at) => `<li class="${row.done ? 'is-done' : at === index ? 'is-now' : ''}" aria-label="${e(row.word)}${row.done ? ', done' : at === index ? ', now' : ''}">${row.done ? I('Check', 12) : at + 1}</li>`).join('');
  // While a sheet is open the dock stays put but out of reach: visibility, not display, so its entrance doesn't replay.
  return `<aside class="coach-dock" id="coach-dock" ${S.modal ? 'inert data-covered' : ''} aria-label="Tutorial, step ${index + 1} of ${ORDER.length}" aria-live="polite"><ol class="coach-track">${track}</ol><div class="coach-copy"><strong>${e(step.title)}</strong><span>${e(line)}</span></div>${action}</aside>`;
}

function tutorialIntroBody() {
  const list = ORDER.map((key, index) => `<li style="--i:${index}"><span class="howto-art" aria-hidden="true">${I(STEPS[key].icon, 26)}<b>${index + 1}</b></span><div><strong>${STEPS[key].word}</strong><p>${STEPS[key].line}</p></div></li>`).join('');
  return `<span class="fit-eyebrow">TUTORIAL</span><h2 id="tutorial-title">Your first <em>clash.</em></h2><ol class="howto-steps">${list}</ol><button class="button primary" data-action="tutorial-start" autofocus>Start ${I('Arrow', 16)}</button><button class="link-button sheet-aside" data-action="tutorial-skip">Skip tutorial</button>`;
}

function tutorialDoneBody() {
  return `<span class="fit-eyebrow">TUTORIAL</span><h2 id="tutorial-done-title">You're in the game.</h2><p class="reward-gain">${sparkle()} Wardrobe · Fit · Clash · Vote</p><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button>`;
}

export { CLASH_ROUNDS, tutorialCommentScene, tutorialPair, STEPS, coachDock, coachPlan, currentStep, readTutorial, saveTutorial, tutorialDoneBody, tutorialIntroBody, tutorialOn };
