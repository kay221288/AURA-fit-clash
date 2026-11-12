// Single source of truth for the client-side UI state.
// Every field a view or handler may read is declared here, so nothing is
// invented at assignment time.

export const VIEWS = ['Home', 'Wardrobe', 'Battle', 'Explore', 'Profile'];

export const S = {
  // session
  user: null,
  store: null,
  authMode: 'signup',

  // navigation
  view: 'Home',
  lastView: '',
  mobileOpen: false,
  filter: 'All pieces',
  query: '',
  modal: '',
  challengeId: '',

  // async work in flight
  voteBusy: false,
  searchTimer: null,
  subscription: null,
  refreshTimer: null,

  // interactions
  touch: null,
  drag: 0,
  builder: null,
  activeCritique: null,

  // one-off animation bookkeeping
  voteCountSeen: 0,
  countersShown: false,
};
