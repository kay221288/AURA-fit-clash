// Single source of truth for the client-side UI state.
// Every field a view or handler may read is declared here, so nothing is
// invented at assignment time.

// Tabs: Learn (Style School), Clash (judge + open clashes), Wardrobe, Me (profile, diary).
// Level 1 opens Wardrobe and Clash (server store.unlocks: aura/state.py); below it both tabs show as
// locked slots and tapping one only says so. It is a UI gate on top of the server's own 403s.
// A shared challenge link (S.clashPass = that clash's id) lets the visitor judge THAT clash only:
// battleOpen() lets the Battle page render, pairsFor() in views/battle.js narrows it to the clash.
export const NAV_LABELS = { Battle: 'Clash', Profile: 'Me' };
export const CLASH_VIEWS = new Set(['Battle', 'Challenges', 'Leaderboard', 'Vote History']);
export const TAB_FEATURE = { Wardrobe: 'closet', Battle: 'clash' };
const OPEN_BY_DEFAULT = { closet: true, clash: true, duel: false, layered: false };
export const featureOpen = (feature) => Boolean({ ...OPEN_BY_DEFAULT, ...(S.store?.unlocks || {}) }[feature]);
export const clashOpen = () => featureOpen('clash');
export const closetOpen = () => featureOpen('closet');
export const battleOpen = () => clashOpen() || Boolean(S.clashPass);
// Can this page be shown now? (Learn and Me are always open.)
// Is this the phone layout (phone.css)? There Clash has a locked scene below level 1; desktop keeps the toast.
export const lockedSceneHere = () => Boolean(globalThis.matchMedia?.('(max-width: 920px)').matches);
export const viewOpen = (view) => (view === 'Wardrobe' ? closetOpen() : view === 'Battle' ? battleOpen() || lockedSceneHere() : CLASH_VIEWS.has(view) ? clashOpen() : true);
export const views = () => ['Learn', 'Battle', 'Wardrobe', 'Profile'];

export const S = {
  // session
  user: null,
  store: null,
  authMode: 'signup',

  // navigation
  view: 'Learn',
  lastView: '',
  filter: 'All pieces',
  query: '',
  wardrobeQuery: '',
  wardrobeSort: 'newest',
  modal: '',
  challengeId: '',
  focusChallenge: '', // the challenge picked in Explore; Battle shows its duel first

  // async work in flight
  voteBusy: false,
  searchTimer: null,
  subscription: null,
  refreshTimer: null,

  // interactions
  touch: null,
  drag: 0,
  builder: null,
  rack: [],           // C.L.O.S.E.T. Inspection Rack: wardrobe piece ids for the entry being built
  rackFor: '',        // the challenge that rack belongs to
  closetCalled: false, // C.L.O.S.E.T. summoned from the top bar, on this page
  closetDay: null,    // "Dress me": the outfit he is suggesting
  closetGreet: null,  // his smug or dramatic hello
  closetTurn: -1,     // counts the calls, so the line changes
  closetScan: null,   // { verdict, line, slots, unlisted }: the scan state shown in the entry sheet
  fitJobs: [],         // background Fit Authenticator checks: { key, challengeId, title, form, labels, photo, status, v, message }
  lastPick: null,      // { voteId, name, split, noted, tags }: what the last vote did, shown under the duel
  combo: 0,            // picks in a row that agree with the crowd
  commentPick: null,   // { voteId, winner, tags, body }: a real pick waiting for its comment (Send or Skip)
  tutorial: { mode: '', skip: [], clash: 0 }, // first-run tutorial: mode '' (not asked) | on | off (skipped) | done
  tutorialFor: '',     // the user id S.tutorial was read for
  lessons: null,       // GET /api/lessons: units, lessons with questions and answers, exams
  lesson: null,        // the lesson being played (src/lib/school.js)
  exam: null,          // the exam being taken
  calib: null,         // the first-run quiz and placement check (src/views/calibration.js), while open
  tutorialPick: null,  // { round, winner }: a tutorial-clash pick waiting for its comment

  // one-off animation bookkeeping
  countersShown: false,
  auraShown: null,     // ring fill (percent of the level) the sidebar last displayed
  levelShown: null,    // level the sidebar ring last displayed
  sessionPicks: 0,     // votes cast since the page opened
  dealIn: false,       // the next render deals a fresh pair onto the stage
  reward: null,        // { from, to } for the AURA win moment
  clashPass: '',       // id of the clash a shared invite link opened: its matchups may be judged below level 1
  clashJustOpened: false, // the last refresh unlocked Clash: the reward sheet or a toast says so
};
