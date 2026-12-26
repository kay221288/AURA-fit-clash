import { S, enterOpen, closetOpen } from '../state.js';
import { COPY } from './calibration.js';
import { e, I, sparkle } from '../lib/ui.js';
import CLOSET_LINES from '../lib/closetLines.json';

// The 4-Act C.L.O.S.E.T. tutorial flow:
//   Act I   (Learn & Identity): Lesson 1 -> Me / Profile -> Practice & Chapter Exam
//   Act II  (Atelier):          Add Wardrobe piece -> Clean Fit Coins & Tidy -> Streak Seal -> C.L.O.S.E.T. Menu & Voice
//   Act III (Judge):            Judge a clash + Critique tags -> (contextual Mirror / Invite)
//   Act IV  (Contender):        Enter a clash -> Verify Fit room -> (after 1st settled clash) Leaderboard -> (L2+Ch II) Duel Tutorial
// All tutorial copy for the 4-Act micro-tutorials comes from server/aura/stylist.py via closetLines.json.
const T = (key, fallback = '') => CLOSET_LINES.tutorial?.[key]?.[0] || fallback;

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
const actsKey = () => `aura-tutorial-acts:${S.user?.id || 'guest'}`;

function readTutorial() {
  try { const saved = JSON.parse(localStorage.getItem(tutorialKey()) || 'null'); if (saved?.mode) return { mode: saved.mode, skip: saved.skip || [], clash: saved.clash || 0, closet: Boolean(saved.closet), star: Boolean(saved.star) }; } catch { /* private mode or bad JSON */ }
  return { mode: '', skip: [], clash: 0, closet: false, star: false };
}
function saveTutorial(next) {
  S.tutorial = next;
  try { localStorage.setItem(tutorialKey(), JSON.stringify(next)); } catch { /* private mode: it lasts this visit */ }
}

function readTutorialActs() {
  try {
    const saved = JSON.parse(localStorage.getItem(actsKey()) || 'null');
    if (saved && Array.isArray(saved.done)) return { done: saved.done, beat: saved.beat || {} };
  } catch { /* private mode or bad JSON */ }
  return { done: [], beat: {} };
}
function saveTutorialActs(next) {
  S.tutorialActs = next;
  try { localStorage.setItem(actsKey(), JSON.stringify(next)); } catch { /* private mode */ }
}
const actDone = (id) => (S.tutorialActs?.done || []).includes(id);
const actBeat = (id) => Number(S.tutorialActs?.beat?.[id] || 0);
function completeTutorialAct(id) {
  if (!id || actDone(id)) return;
  const cur = S.tutorialActs || { done: [], beat: {} };
  const beat = { ...(cur.beat || {}) };
  delete beat[id];
  saveTutorialActs({ done: [...(cur.done || []), id], beat });
}
function advanceTutorialAct(id, totalBeats = 1) {
  if (!id || actDone(id)) return;
  const next = actBeat(id) + 1;
  if (next >= totalBeats) { completeTutorialAct(id); return; }
  const cur = S.tutorialActs || { done: [], beat: {} };
  saveTutorialActs({ done: cur.done || [], beat: { ...(cur.beat || {}), [id]: next } });
}

// A fit check that passed counts before the next refresh lands; one still running holds the step.
const lessonsDone = () => (S.store?.school?.lessonsDone || 0) >= 1;
const lessonReady = () => (S.store?.school?.units || []).some((unit) => unit.lessons.some((lesson) => lesson.ready));
const fitJob = () => (S.fitJobs || []).find((job) => ['checking', 'entered'].includes(job.status));

function milestones() {
  const server = S.store?.tutorial?.milestones || {};
  const units = S.store?.school?.units || [];
  const uid = S.store?.userId || S.user?.id;
  const myEntries = (S.store?.entries || []).filter((row) => (uid && row.user_id === uid) || row.isOwn);
  const byId = new Map((S.store?.challenges || []).map((row) => [row.id, row]));
  return {
    lessonDone: Boolean(server.lessonDone) || lessonsDone(),
    examReady: Boolean(server.examReady) || units.some((u) => u.exam?.unlocked && u.exam?.ready && !u.exam?.passed),
    wardrobeReady: Boolean(server.wardrobeReady) || (closetOpen() && (S.store?.wardrobe || []).length > 0),
    clashSettled: Boolean(server.clashSettled)
      || myEntries.some((row) => row.challenge_status === 'settled')
      || (S.store?.settledResults || []).some((row) => row.mine),
    clashPending: Boolean(server.clashPending)
      || myEntries.some((row) => row.challenge_status !== 'settled' && !byId.get(row.challenge_id)?.live),
    hasOwnWin: Boolean(server.hasOwnWin) || (S.store?.settledResults || []).some((row) => row.mine),
  };
}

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
const navSelector = (view) => `${window.matchMedia('(max-width: 920px)').matches ? '.mobile-tabbar' : '.side-nav'} [data-view="${view}"]`;

// The element the ring points at on the step's page, or null.
function coachPlan(step) {
  if (!step || S.modal) return null;
  if (S.lesson || S.exam) return null; // a lesson, its done screen and an exam are never covered
  if (['enter', 'own'].includes(step.key) && fitJob()?.status === 'checking') return null;
  if (!sameView(step.view)) {
    const button = navSelector(step.view);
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
  if (step.key === 'vote') return S.tutorialPick ? { holes: '.is-comment .scene-copy', point: '.is-comment .comment-chips' } : { holes: '.duel-stage, .duel-head', point: '.duel-head' };
  return null;
}

// 4-Act contextual micro-tutorials: returns { act, point, line, nextLabel, totalBeats } or null.
// Every beat is gated by a real earned milestone or active UI surface so players are never pulled to empty screens.
function activeMicroGuide(root) {
  if (!S.user || !S.store || S.lesson || S.exam) return null;
  const m = milestones();
  const has = (sel) => Boolean(root?.querySelector(sel));

  // 1. Inside Verify Fit full-room overlay (Act IV — seamless handoff from Enter)
  if (S.modal === 'enter-challenge') {
    if (actDone('verify')) return null;
    const verdict = S.closetScan?.verdict;
    if (['scanning', 'verified', 'entered'].includes(verdict)) return null;
    if (S.verifyPickOpen) return null; // don't crowd the Clash Picker dialog
    if (!S.challengeId && has('.verify-plaque')) {
      return { act: 'verify', point: '.verify-plaque', line: T('verify_plaque'), nextLabel: 'Got it', totalBeats: 1 };
    }
    if ((S.rack || []).length < 2 && has('.verify-w-grid')) {
      return { act: 'verify', point: '.verify-w-grid', line: T('verify_rack'), nextLabel: 'Got it', totalBeats: 1 };
    }
    if (!S.mirrorShot && has('.verify-mirror')) {
      return { act: 'verify', point: '.verify-mirror', line: T('verify_mirror'), nextLabel: 'Got it', totalBeats: 1 };
    }
    if (has('.verify-cta')) {
      return { act: 'verify', point: '.verify-cta', line: T('verify_submit'), nextLabel: 'Got it', totalBeats: 1 };
    }
    return null;
  }

  // 2. Inside Piece Detail modal (Act II — Tidy photo with Clean Fit Coins)
  if (S.modal === 'piece') {
    if (!actDone('tidy') && has('.piece-tidy-btn')) {
      return { act: 'tidy', point: '.piece-tidy-btn', line: T('coins_tidy'), nextLabel: 'Got it', totalBeats: 1 };
    }
    return null;
  }

  // Other modals (reward, win, add-item, edit-profile, etc.) stay clear of the guide.
  if (S.modal) return null;

  // 3. Inside C.L.O.S.E.T. popover menu (Act II — merged Menu & Voice tour)
  if (S.closetMenuOpen && !actDone('menu')) {
    const beat = actBeat('menu');
    if (beat === 0 && has('.closet-menu-grid')) {
      return { act: 'menu', point: '.closet-menu-grid', line: T('menu_stylist'), nextLabel: 'Next →', totalBeats: 2 };
    }
    if (has('.closet-menu-row')) {
      return { act: 'menu', point: '.closet-menu-row', line: T('menu_atelier'), nextLabel: 'Got it', totalBeats: 2 };
    }
  }

  // 4. Act I — Me / Profile tour right after taking Lesson 1
  if (m.lessonDone && !actDone('profile')) {
    if (S.view === 'Profile') {
      const beat = actBeat('profile');
      if (beat === 0 && has('.win-cabinet')) {
        return { act: 'profile', point: '.win-cabinet', line: T('profile_cabinet'), nextLabel: 'Next →', totalBeats: 3 };
      }
      if (beat <= 1 && has('.profile-tabs')) {
        return { act: 'profile', point: '.profile-tabs', line: T('profile_stats'), nextLabel: 'Next →', totalBeats: 3 };
      }
      if (has('.name-edit')) {
        return { act: 'profile', point: '.name-edit', line: T('profile_edit'), nextLabel: 'Got it', totalBeats: 3 };
      }
    } else if (tutorialOn() && currentStep()?.key !== 'lesson') {
      return { act: 'profile', point: navSelector('Profile'), line: "Lesson done! Tap Me to inspect your profile and Winner's Cabinet.", nextLabel: '', totalBeats: 3 };
    }
  }

  // 5. Act II — Clean Fit Coins callout right after first piece lands in Wardrobe
  if (S.view === 'Wardrobe' && m.wardrobeReady && !actDone('coins') && has('.coin-pill')) {
    return { act: 'coins', point: '.coin-pill', line: T('coins_pill'), nextLabel: 'Got it', totalBeats: 1 };
  }

  // Yield to active core / duel tutorial steps before showing later contextual page tours.
  if ((tutorialOn() && currentStep()) || (duelTutorialOn() && duelStep())) return null;

  // 6. Act I — Style School Exam & Practice (contextual on Learn)
  if (S.view === 'Learn') {
    if (m.examReady && !actDone('exam') && has('.tag.is-exam.is-now .tag-card')) {
      return { act: 'exam', point: '.tag.is-exam.is-now .tag-card', line: T('school_exam'), nextLabel: 'Got it', totalBeats: 1 };
    }
    if (!actDone('practice') && has('[data-action="lesson-practice"]')) {
      return { act: 'practice', point: '[data-action="lesson-practice"]', line: T('school_practice'), nextLabel: 'Got it', totalBeats: 1 };
    }
  }

  // 7. Act IV — Leaderboard & Rating (triggers ONLY after the player's first Clash settles, win or lose)
  if (m.clashSettled && !actDone('leaderboard')) {
    if (S.view === 'Leaderboard') {
      const beat = actBeat('leaderboard');
      const boardTarget = has('.lb-podium') ? '.lb-podium' : '.lb-list';
      if (beat === 0 && has(boardTarget)) {
        return { act: 'leaderboard', point: boardTarget, line: T('lb_podium'), nextLabel: 'Next →', totalBeats: 2 };
      }
      if (has('.lb-standing')) {
        return { act: 'leaderboard', point: '.lb-standing', line: T('lb_standing'), nextLabel: 'Got it', totalBeats: 2 };
      }
    } else if (S.view === 'Battle' && has('.clash-hub-btn, [data-view="Leaderboard"]')) {
      return { act: 'leaderboard', point: '.clash-hub-btn, [data-view="Leaderboard"]', line: 'Your clash settled! Tap Leaderboard to see your Rating.', nextLabel: '', totalBeats: 2 };
    }
  }

  // 8. Act III — Clash Extras (contextual on Battle)
  if (S.view === 'Battle') {
    if (S.commentPick && !actDone('clash_tags') && has('#vote-comment-form .comment-chips')) {
      return { act: 'clash_tags', point: '#vote-comment-form .comment-chips', line: T('clash_tags'), nextLabel: 'Got it', totalBeats: 1 };
    }
    if (m.clashPending && !actDone('clash_invite') && has('.clash-pending .clash-row-act')) {
      return { act: 'clash_invite', point: '.clash-pending .clash-row-act', line: T('clash_invite'), nextLabel: 'Got it', totalBeats: 1 };
    }
    if (!actDone('clash_mirror') && has('.big-mirror') && has('.mirror-controls')) {
      return { act: 'clash_mirror', point: '.mirror-controls', line: T('clash_mirror'), nextLabel: 'Got it', totalBeats: 1 };
    }
  }

  return null;
}

// True whenever ANY tutorial guide (core, duel, or 4-Act micro-guide) is active so no second C.L.O.S.E.T. spawns.
function isGuiding(root = document.querySelector('#root')) {
  if (S.lesson || S.exam) return false;
  if (activeMicroGuide(root)) return true;
  if (tutorialOn() && currentStep() && !S.modal) return true;
  if (duelTutorialOn() && duelStep() && !S.modal) return true;
  return false;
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
    ? T('clash_tags', 'Tell me why you picked it, darling.')
    : hasPractice
      ? 'Welcome to Practice Clash, darling. Same-style looks go head-to-head — tap the one you’d wear to earn AURA.'
      : `Judge the look you’d wear — tap twice to choose. ${round} of ${CLASH_ROUNDS}.`;
  if (checking) return 'Checking your fit…';
  if (locked) return 'Finish Chapter I to enter a clash, darling.';
  if (!here) return step.key === 'vote' ? 'Wardrobe done — tap Clash to try Practice Clash.' : `Tap ${{ lesson: 'Learn', piece: 'Wardrobe', enter: 'Clash', vote: 'Clash' }[step.key]} to go there.`;
  return step.key === 'vote' ? voteLine : step.key === 'closet' ? step.line : `${step.title} — ${step.line}`;
}

function tutorialDoneBody() {
  return `<span class="fit-eyebrow">TUTORIAL</span><h2 id="tutorial-done-title">You're in the game.</h2><p class="reward-gain">${sparkle()} Learn · Wardrobe · Streak · Judge · C.L.O.S.E.T. · Enter</p><button class="button primary" data-action="close-modal">Keep playing ${I('Arrow', 16)}</button>`;
}

export {
  CLASH_ROUNDS,
  TUTORIAL_CLASH,
  STEPS,
  activeMicroGuide,
  advanceTutorialAct,
  coachDialogue,
  coachDock,
  coachPlan,
  completeTutorialAct,
  currentStep,
  duelDoneBody,
  duelStep,
  duelTutorialOn,
  duelUnlockBody,
  isGuiding,
  readDuelTutorial,
  readTutorial,
  readTutorialActs,
  saveDuelTutorial,
  saveTutorial,
  saveTutorialActs,
  tutorialClashLocked,
  tutorialCommentScene,
  tutorialDoneBody,
  tutorialOn,
  tutorialPair,
};
