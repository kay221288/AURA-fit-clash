// Single source of truth for the client-side UI state.
// Every field a view or handler may read is declared here, so nothing is
// invented at assignment time.

// Tabs: Learn (Style School), Clash (judge + open clashes), Wardrobe, Me (profile, diary).
// Clash stays hidden until the server says it's unlocked (level 2, or the player already
// voted or entered: aura/state.py clashUnlocked). It is a UI gate only: a shared challenge
// link opens Clash for the visit (S.clashPass) so a friend's invite always works.
export const NAV_LABELS = { Battle: 'Clash', Profile: 'Me' };
export const CLASH_VIEWS = new Set(['Battle', 'Challenges', 'Leaderboard']);
export const clashOpen = () => S.store?.clashUnlocked !== false || S.clashPass;
export const views = () => ['Learn', ...(clashOpen() ? ['Battle'] : []), 'Wardrobe', 'Profile'];

export const S = {
  // session
  user: null,
  store: null,
  authMode: 'signup',

  // navigation
  view: 'Learn',
  lastView: '',
  mobileOpen: false,
  filter: 'All pieces',
  query: '',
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
  fitJobs: [],         // background Fit Authenticator checks: { key, challengeId, title, form, labels, photo, status, v, message }
  lastPick: null,      // { voteId, name, split, noted, tags }: what the last vote did, shown under the duel
  combo: 0,            // picks in a row that agree with the crowd
  commentPick: null,   // { voteId, winner, tags, body }: a real pick waiting for its comment (Send or Skip)
  tutorial: { mode: '', skip: [], clash: 0 }, // first-run tutorial: mode '' (not asked) | on | off (skipped) | done
  tutorialFor: '',     // the user id S.tutorial was read for
  lessons: null,       // GET /api/lessons: units, lessons with questions and answers, exams
  lesson: null,        // the lesson being played (src/lib/school.js)
  exam: null,          // the exam being taken
  tutorialPick: null,  // { round, winner }: a tutorial-clash pick waiting for its comment

  // one-off animation bookkeeping
  voteCountSeen: 0,
  countersShown: false,
  auraShown: null,     // ring fill (percent of the level) the sidebar last displayed
  levelShown: null,    // level the sidebar ring last displayed
  sessionPicks: 0,     // votes cast since the page opened
  dealIn: false,       // the next render deals a fresh pair onto the stage
  reward: null,        // { from, to } for the AURA win moment
  clashPass: false,    // a shared challenge link opened Clash for this visit
  clashJustOpened: false, // the last refresh unlocked Clash: the reward sheet or a toast says so
};
