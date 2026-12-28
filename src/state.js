// Single source of truth for the client-side UI state.
// Every field a view or handler may read is declared here, so nothing is
// invented at assignment time.

// Tabs: Learn (Style School), Clash (judge + open clashes), Wardrobe, Me (profile, diary).
// Level 1 opens the Wardrobe; below it its tab is a locked slot. Voting is open to everyone. Entering and
// creating a clash open after Chapter I (server store.unlocks.clash: aura/state.py). A UI gate over the 403s.
export const NAV_LABELS = { Battle: 'Clash', Profile: 'Me' };
export const CLASH_VIEWS = new Set(['Battle', 'Leaderboard', 'Vote History']);
export const TAB_FEATURE = { Wardrobe: 'closet' };
const OPEN_BY_DEFAULT = { closet: true, vote: true, clash: true, duel: false, layered: false }; // vote = after Ch I; clash = enter/create after Ch II
export const featureOpen = (feature) => Boolean({ ...OPEN_BY_DEFAULT, ...(S.store?.unlocks || {}) }[feature]);
export const voteOpen = () => featureOpen('vote');
export const enterOpen = () => featureOpen('clash');
export const closetOpen = () => featureOpen('closet');
// Is this the phone layout (phone.css)? Me orders its cards differently there.
export const lockedSceneHere = () => Boolean(globalThis.matchMedia?.('(max-width: 920px)').matches);
// Can this page be shown now? Only the Wardrobe has a locked page.
export const viewOpen = (view) => view !== 'Wardrobe' || closetOpen();
export const views = () => ['Learn', 'Battle', 'Wardrobe', 'Profile'];

export const S = {
  // session
  lang: 'en',
  user: null,
  session: null,
  store: null,
  authMode: 'signup',
  authStage: 'gate', // 'gate' | 'lore' | 'form'
  storyAct: 0,       // 0 = Golden Age, 1 = The Fall, 2 = The Comeback
  oathSigned: false, // Initiate Oath contract signed before entering the app
  oathSealing: false, // wax seal + C.L.O.S.E.T. celebration in flight
  authClosetLine: '', // C.L.O.S.E.T. dialogue bubble on auth / contract screens

  // navigation
  view: 'Learn',
  lastView: '',
  filter: 'All pieces',
  clashGender: (() => {
    try {
      const saved = localStorage.getItem('aura-clash-gender');
      return saved === 'male' || saved === 'female' ? saved : 'all';
    } catch { return 'all'; }
  })(),
  query: '',
  wardrobeQuery: '',
  wardrobeSearchOpen: false,
  wardrobeSort: 'newest',
  wardrobeWeather: null, // C.L.O.S.E.T. Weather Stylist: { status, temp, wind, precipitation, code, place, muted, audioNote }
  modal: '',
  challengeId: '',
  focusChallenge: '', // the challenge picked from a list or sheet; Battle shows its duel first

  // async work in flight
  voteBusy: false,
  tidyingPieceId: '',
  revealedPieceId: '',
  coinBusyPack: '',
  searchTimer: null,
  subscription: null,
  refreshTimer: null,

  // interactions
  touch: null,
  drag: 0,
  builder: null,
  rack: [],           // C.L.O.S.E.T. Inspection Rack: wardrobe piece ids for the entry being built
  rackFor: '',        // the challenge that rack belongs to
  rackQuery: '',      // what the player is searching the entry sheet for
  rackCat: 'All pieces', // and the category chip there
  verifyPickOpen: false, // clash-picker window opened by clicking the red theme plaque
  verifyWardrobeOpen: false, // enlarged My Wardrobe window inside Verify Outfit
  verifyDiary: false, // when true and no clash is chosen, Verify Outfit saves selfie to Style Diary
  addFor: false,      // add-piece was opened from the entry sheet, so it goes back there
  closetCalled: false, // C.L.O.S.E.T. summoned from the top bar, on this page
  closetPos: null,    // { left, top } viewport px when dragged and placed by the user
  closetSaid: '',     // the line he opened with; it stays while he follows you from page to page
  closetHome: null,   // ' is-on-wardrobe' or '', fixed when he is summoned so his entrance never replays
  closetMenuOpen: false, // 4-button dropdown under the C.L.O.S.E.T. button
  clashHubOpen: false, // compact upper-right menu on Clash (Leaderboard + Outfit builder)
  musicTrack: -1,      // -1 = off, 0+ = active atelier track index
  voiceListening: false, // hands-free "Hey C.L.O.S.E.T." wake-word listening
  voiceAwake: false,   // true for ~9s right after hearing "Hey C.L.O.S.E.T."
  voiceHeard: '',      // last heard phrase shown briefly in the badge
  micPrompted: false,  // asks once per visit to open the mic for "Hey C.L.O.S.E.T."
  closetDay: null,    // "Dress me": the outfit he is suggesting
  dressLocked: [],    // piece ids locked on the Dress Me rail while shuffling the rest
  dressShuffling: false, // brief swing pulse on unlocked garments during shuffle
  closetGreet: null,  // his smug or dramatic hello
  closetTurn: -1,     // counts the calls, so the line changes
  closetScan: null,   // { verdict, line, slots, unlisted }: the scan state shown in the entry sheet
  criticMode: false,  // Wardrobe Color-Harmony Critic selection mode
  criticPick: [],     // selected 2-3 piece ids for CIELAB harmony check
  criticResult: null, // latest /api/closet/critic verdict + swap suggestion
  fitJobs: [],         // background Fit Authenticator checks: { key, challengeId, title, form, labels, photo, status, v, message }
  lastPick: null,      // { voteId, name, split, noted, tags }: what the last vote did, shown under the duel
  combo: 0,            // picks in a row that agree with the crowd
  commentPick: null,   // { voteId, winner, tags, body }: a real pick waiting for its comment (Send or Skip)
  tutorial: { mode: '', skip: [], clash: 0, closet: false, star: false, diary: false }, // first-run tutorial: mode '' (not asked) | on | off (skipped) | done
  tutorialActs: { done: [], beat: {} },       // 4-Act contextual micro-tutorials (Me, Coins, Menu, Verify, Clash extras, Leaderboard, Exams)
  diaryGuidePending: false,                   // set right after uploading a daily fit to guide player to Style Diary
  replayGuide: null,                          // { key, beat }: on-demand C.L.O.S.E.T. tutorial replayed from How to play
  tutorialFor: '',     // the user id S.tutorial was read for
  lessons: null,       // GET /api/lessons: units, lessons with questions and answers, exams
  lesson: null,        // the lesson being played (src/lib/school.js)
  exam: null,          // the exam being taken
  learnUnit: null,     // chapter id to scroll back to when exiting a lesson/exam
  calib: null,         // the first-run quiz and placement check (src/views/calibration.js), while open
  tutorialPick: null,  // { round, winner }: a tutorial-clash pick waiting for its comment

  // one-off animation bookkeeping
  countersShown: false,
  diaryWeek: 0,        // Weekly Style Diary book offset: 0 = this week, 1 = last week, ...
  diaryFlip: '',       // 'prev' | 'next' | '' for the book page-turn animation
  closetHop: '',       // 'next' | 'prev' | '' when C.L.O.S.E.T. flies onto a newly opened page
  introDone: false,    // red velvet curtain + C.L.O.S.E.T. opening sequence played once per load
  auraShown: null,     // ring fill (percent of the level) the sidebar last displayed
  levelShown: null,    // level the sidebar ring last displayed
  sessionPicks: 0,     // votes cast since the page opened
  dealIn: false,       // the next render deals a fresh pair onto the stage
  reward: null,        // { from, to } for the AURA win moment
  mirrorCam: 'off',    // the Clash mirror: 'off' | 'starting' | 'live' | 'denied' (lib/liveMirror.js)
  mirrorCount: 0,      // the countdown before its shutter
  mirrorShot: null,    // the snapshot held for an entry or Today's fit, and its object URL
  mirrorShotUrl: '',
  justOpened: '',      // what the last refresh unlocked: the reward sheet or a toast says so
};
