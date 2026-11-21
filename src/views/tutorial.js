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

const tutorialKey = () => `aura-tutorial:${S.user?.id || 'guest'}`;

function readTutorial() {
  try { const saved = JSON.parse(localStorage.getItem(tutorialKey()) || 'null'); if (saved?.mode) return { mode: saved.mode, skip: saved.skip || [] }; } catch { /* private mode or bad JSON */ }
  return { mode: '', skip: [] };
}
function saveTutorial(next) {
  S.tutorial = next;
  try { localStorage.setItem(tutorialKey(), JSON.stringify(next)); } catch { /* private mode: it lasts this visit */ }
}

// A fit check that passed counts before the next refresh lands; one still running holds the step.
const fitJob = () => (S.fitJobs || []).find((job) => ['checking', 'entered'].includes(job.status));

function tutorialSteps() {
  const server = S.store?.tutorial?.steps || [];
  return ORDER.map((key) => {
    const row = server.find((step) => step.key === key) || { key, done: false };
    const done = row.done || (key === 'enter' && fitJob()?.status === 'entered');
    return { ...STEPS[key], ...row, done, skipped: !done && S.tutorial.skip.includes(key) };
  });
}
// The server may put a step first (vote before a clash nobody can enter yet); otherwise loop order.
function currentStep() {
  const steps = tutorialSteps();
  const first = steps.find((step) => step.key === S.store?.tutorial?.current && !step.done && !step.skipped);
  return first || steps.find((step) => !step.done && !step.skipped) || null;
}
const tutorialOn = () => S.tutorial.mode === 'on' && Boolean(S.store?.tutorial);
const sameView = (view) => S.view === view || (view === 'Challenges' && S.view === 'Explore');

// The element the ring points at on the step's page, or null.
function coachTarget(step) {
  if (!step || !sameView(step.view) || S.modal) return null;
  if (step.key === 'piece') return '.wardrobe-page [data-modal="add-item"]';
  if (step.key === 'outfit') return (S.builder?.items || []).length ? '[data-action="save-outfit"]' : '.picker-piece';
  if (step.key === 'enter') return step.enter ? `[data-action="enter-challenge"][data-id="${CSS.escape(step.enter)}"]` : step.create ? '.lobby-toolbar [data-modal="new-challenge"], .arena-actions [data-modal="new-challenge"]' : null;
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
  const line = checking ? 'Checking your fit…' : stuck ? 'Nothing open yet.' : step.line;
  const action = checking ? '' : stuck
    ? `<button class="button outline coach-cta" id="coach-next" data-action="tutorial-skip-step" data-id="${step.key}">${steps.filter((row) => !row.done && !row.skipped).length === 1 ? 'Finish' : 'Next step'} ${I('Arrow', 14)}</button>`
    : here ? '' : `<button class="button primary coach-cta" id="coach-go" data-action="tutorial-go">Go to ${e(step.word)} ${I('Arrow', 14)}</button>`;
  const track = steps.map((row, at) => `<li class="${row.done ? 'is-done' : at === index ? 'is-now' : ''}" aria-label="${e(row.word)}${row.done ? ', done' : at === index ? ', now' : ''}">${row.done ? I('Check', 12) : at + 1}</li>`).join('');
  // While a sheet is open the dock stays put but out of reach: visibility, not display, so its entrance doesn't replay.
  return `<aside class="coach-dock" id="coach-dock" ${S.modal ? 'inert data-covered' : ''} aria-label="Tutorial, step ${index + 1} of ${ORDER.length}" aria-live="polite"><ol class="coach-track">${track}</ol><div class="coach-copy"><strong>${e(step.title)}</strong><span>${e(line)}</span></div>${action}<button class="coach-skip" id="coach-skip" data-action="tutorial-skip" aria-label="Skip the tutorial" title="Skip the tutorial">${I('Close', 16)}</button></aside>`;
}

function tutorialIntroBody() {
  const list = ORDER.map((key, index) => `<li style="--i:${index}"><span class="howto-art" aria-hidden="true">${I(STEPS[key].icon, 26)}<b>${index + 1}</b></span><div><strong>${STEPS[key].word}</strong><p>${STEPS[key].line}</p></div></li>`).join('');
  return `<span class="fit-eyebrow">TUTORIAL</span><h2 id="tutorial-title">Your first <em>clash.</em></h2><ol class="howto-steps">${list}</ol><button class="button primary" data-action="tutorial-start" autofocus>Start ${I('Arrow', 16)}</button><button class="link-button sheet-aside" data-action="tutorial-skip">Skip tutorial</button>`;
}

function tutorialDoneBody() {
  return `<span class="fit-eyebrow">TUTORIAL</span><h2 id="tutorial-done-title">You're in the game.</h2><p class="reward-gain">${sparkle()} Wardrobe · Fit · Clash · Vote</p><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button>`;
}

export { STEPS, coachDock, coachTarget, currentStep, readTutorial, saveTutorial, tutorialDoneBody, tutorialIntroBody, tutorialOn };
