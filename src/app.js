import QRCode from 'qrcode';
import { Idiomorph } from 'idiomorph';
import { readLocation, urlFor } from './lib/router.js';
import { enterDialog, leaveDialog, trapTab } from './lib/a11y.js';
import { hideVeil, showVeil } from './lib/coachVeil.js';
import { coachDock, coachPlan, currentStep, duelStep, duelTutorialOn, readDuelTutorial, readTutorial, saveDuelTutorial, saveTutorial, tutorialOn } from './views/tutorial.js';
import { crownBeat, develop, flip, fly, flyAura, forecast, pointerEffects, reduced, touchTilt } from './lib/motion.js';
import { hasSupabaseConfig, supabase } from './lib/supabase.js';
import { api, apiBlob, loadAuraState, subscribeToAura } from './lib/api.js';
import { demoGrant, demoSplit, demoStore, isDemo } from './lib/demoStore.js';
import './styles.css';
import './motion.css';
import './explore.css';
import './profile.css';
import './media.css';
import './arena.css';
import './battle.css';
import './game.css';
import { heroPhoto, heroPhotoAvif } from './lib/media.js';
import { CATEGORIES, MAX_PHOTOS, NOT_A_PHOTO, fillQueue, queuedForms, releasePiece, resetQueue, withRetry } from './lib/pieceQueue.js';
import { AI_PROVIDERS, aiKey, clearAiKey, saveAiKey } from './lib/aiKey.js';
import { NAV_LABELS, S, VIEWS } from './state.js';
import { e, I, sparkle, avatar } from './lib/ui.js';
import { homePage, weatherChip } from './views/home.js';
import { wardrobePage } from './views/wardrobe.js';
import { builderPage } from './views/builder.js';
import { challengesPage, countdown } from './views/challenges.js';
import { battlePage, getMatchup } from './views/battle.js';
import { leaderboardPage, historyPage } from './views/ranked.js';
import { profilePage } from './views/profile.js';
import { fitReport, renderModal } from './views/modals.js';

const root = document.querySelector('#root');
const isActiveView = (label) => S.view === label || (label === 'Explore' && S.view === 'Challenges');
let refreshInFlight = false;
let realtimeTimer = null;

const baseUrl = (url = '') => String(url || '').split('?')[0];
const reuseUrl = (nextUrl, prevUrl) =>
  nextUrl && prevUrl && baseUrl(nextUrl) === baseUrl(prevUrl) ? prevUrl : nextUrl;

function stabilizeImages(nextData, prevStore) {
  if (!prevStore || prevStore.userId !== nextData.userId) return nextData;

  const prevWardrobe = new Map((prevStore.wardrobe || []).map((i) => [i.id, i.image_url]));
  const prevWeek = new Map((prevStore.weekActivity || []).map((d) => [d.date, d.image]));
  const prevPieceUrls = new Map();
  for (const entry of prevStore.entries || []) {
    for (const p of entry.pieces || []) {
      if (p.image_url) prevPieceUrls.set(baseUrl(p.image_url), p.image_url);
    }
  }

  return {
    ...nextData,
    avatarPath: reuseUrl(nextData.avatarPath, prevStore.avatarPath),
    wardrobe: (nextData.wardrobe || []).map((item) => ({
      ...item,
      image_url: reuseUrl(item.image_url, prevWardrobe.get(item.id)),
    })),
    weekActivity: (nextData.weekActivity || []).map((day) => ({
      ...day,
      image: reuseUrl(day.image, prevWeek.get(day.date)),
    })),
    entries: (nextData.entries || []).map((entry) => ({
      ...entry,
      pieces: (entry.pieces || []).map((piece) => ({
        ...piece,
        image_url: reuseUrl(piece.image_url, prevPieceUrls.get(baseUrl(piece.image_url))),
      })),
    })),
  };
}

// Pieces being removed stay hidden even if a refresh lands before the delete does.
const removing = new Set();
const erasing = new Set(); // saved looks on their way out
const withoutRemoving = (store) => (removing.size || erasing.size ? {
  ...store,
  wardrobe: store.wardrobe.filter((item) => !removing.has(item.id)),
  outfits: (store.outfits || []).filter((outfit) => !erasing.has(outfit.id)),
} : store);
async function refresh(isBackground = false) {
  if (isDemo || !S.user || !supabase || refreshInFlight) return;
  if (isBackground && (S.modal || S.voteBusy || document.activeElement?.matches('input, textarea, select'))) return;

  refreshInFlight = true;
  try {
    // Settlement runs on a schedule in the database (pg_cron), not here.
    const rawData = await loadAuraState();
    const sameUser = S.store?.userId === rawData.userId;
    const data = withoutRemoving(stabilizeImages(rawData, S.store));
    const nextStore = {
      ...data,
      skippedPairs: sameUser ? S.store.skippedPairs || [] : [],
    };

    const prevSnapshot = S.store ? JSON.stringify(S.store) : '';
    const prevAura = S.store?.auraPoints;
    const prevLevel = S.store?.level?.level;
    const prevRefs = new Set((S.store?.recentRewards || []).map((reward) => reward.ref));
    S.store = nextStore;
    if (S.saving?.length) { const ids = new Set(nextStore.wardrobe.map((item) => item.id)); S.saving = S.saving.filter((job) => !(job.status === 'done' && ids.has(job.itemId))); }
    let rewardNote = '';
    if (prevAura != null && data.auraPoints > prevAura) rewardNote = celebrate(data.auraPoints - prevAura, prevLevel, prevRefs);

    if (
      S.store.tasteMatch?.unlocked &&
      S.store.tasteMatch.votes >= 20 &&
      S.store.tasteMatch.votes !== S.voteCountSeen &&
      S.store.tasteMatch.votes % 20 === 0
    ) {
      S.voteCountSeen = S.store.tasteMatch.votes;
      S.modal = 'taste';
    }

    const win = unseenWin();
    if (win) { S.win = win; S.modal = 'win'; }

    if (!isBackground || JSON.stringify(S.store) !== prevSnapshot) {
      // Leaderboard rows glide to their new ranks instead of jumping.
      if (S.view === 'Leaderboard' && !S.modal) await flip(() => root, '.leader-row', render); else render();
    }
    if (rewardNote) rewardToast(rewardNote);
  } finally {
    refreshInFlight = false;
  }
}

// A win plays its celebration once per device. All of the player's wins are marked seen together,
// so someone returning to several wins gets one celebration, for the newest.
const WINS_SEEN = 'aura-wins-seen';
function unseenWin() {
  const mine = (S.store.settledResults || []).filter((row) => row.mine && row.id);
  if (!mine.length) return null;
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(WINS_SEEN) || '[]'); } catch { /* private mode: celebrate anyway */ }
  const fresh = mine.filter((row) => !seen.includes(row.id));
  if (!fresh.length) return null;
  try { localStorage.setItem(WINS_SEEN, JSON.stringify([...new Set([...seen, ...mine.map((row) => row.id)])].slice(-200))); } catch { /* ignore */ }
  return fresh[0];
}

const REWARD_LABELS = { vote: 'Vote', critique: 'Critique', entry: 'Look entered', streak: 'Daily streak', taste: 'Taste Match unlocked', starter: 'Starter quest', win: 'Challenge won', legacy: 'AURA' };

// Small gains get a toast; a level-up or a win gets the full reward sheet.
// Returns the toast text, shown after the next render.
function celebrate(gain, prevLevel, prevRefs) {
  const fresh = (S.store.recentRewards || []).filter((reward) => !prevRefs.has(reward.ref));
  const won = fresh.some((reward) => reward.kind === 'win');
  const level = S.store.level || { level: 1 };
  const levelUp = prevLevel != null && level.level > prevLevel;
  if (won || levelUp) {
    const sources = [...new Set(fresh.map((reward) => REWARD_LABELS[reward.kind] || 'AURA'))];
    S.reward = { from: levelUp ? 0 : S.auraShown ?? 0, to: S.store.aura || 0, gain, won, levelUp, level, sources };
    S.modal = 'reward';
    return '';
  }
  const kinds = [...new Set(fresh.map((reward) => REWARD_LABELS[reward.kind] || 'AURA'))];
  return `+${gain} AURA${kinds.length ? ` · ${kinds.join(' · ')}` : ''}`;
}

function subscribe() {
  if (S.subscription && supabase) supabase.removeChannel(S.subscription);
  S.subscription = subscribeToAura(() => {
    clearTimeout(realtimeTimer);
    realtimeTimer = setTimeout(() => refresh(true).catch(showError), 800);
  });
  if (S.refreshTimer) clearInterval(S.refreshTimer);
  S.refreshTimer = setInterval(() => {
    if (!document.hidden) refresh(true).catch(() => { });
  }, 60000);
}

// The featured challenge's countdown ticks each second without a full render.
setInterval(() => root.querySelectorAll('[data-ends]').forEach((node) => { node.textContent = countdown(node.dataset.ends); }), 1000);

// Hidden for now: the /about landing page and the Forgot password link. VITE_LANDING=1 and
// VITE_PASSWORD_RESET=1 bring them back. A reset link already emailed still works.
const SHOW_LANDING = import.meta.env.VITE_LANDING === '1';
const SHOW_PASSWORD_RESET = import.meta.env.VITE_PASSWORD_RESET === '1';

// A password-reset email links back here with type=recovery; read it before the URL is tidied.
const RECOVERING = typeof location !== 'undefined' && /type=recovery/.test(location.hash);
function openPendingSheet() {
  if (!S.pendingSheet || !S.user || !S.store) return;
  const name = S.pendingSheet; S.pendingSheet = ''; openSheet(name, null);
}

async function boot() {
  if (RECOVERING) S.pendingSheet = 'new-password';
  applyLocation();
  const preview = isDemo ? demoStore() : null; // reads ?seed before the URL is tidied
  if (new URLSearchParams(location.search).get('auth') === 'login') S.authMode = 'login'; // the landing page's Sign in link
  history.replaceState(history.state, '', urlFor(S.view, S.modal, S.sheetId));
  if (isDemo) { S.user = { id: 'demo-user', created_at: '2025-01-05T00:00:00.000Z' }; S.store = preview; const win = unseenWin(); if (win) { S.win = win; S.modal = 'win'; } render(); return; }
  if (!hasSupabaseConfig) { renderAuth(); return; }
  const { data: { session } } = await supabase.auth.getSession();
  S.user = session?.user || null;
  supabase.auth.onAuthStateChange((event, nextSession) => {
    const hadUser = Boolean(S.user);
    S.user = nextSession?.user || null;
    // Back from a reset email: signed in by the link, so ask for the new password once the app is up.
    if (event === 'PASSWORD_RECOVERY') S.pendingSheet = 'new-password';
    if (S.user && !hadUser) refresh().then(() => { subscribe(); openPendingSheet(); }).catch(showError);
    else if (event === 'PASSWORD_RECOVERY') openPendingSheet();
    else if (!S.user && hadUser) { S.store = null; S.commentPick = null; S.lastPick = null; S.modal = ''; S.opener = null; shownModal = ''; renderAuth(); }
  });
  if (S.user) {
    try { await refresh(); } catch (error) { if (await sessionLost(error)) return; throw error; }
    subscribe(); openPendingSheet();
  } else renderAuth();
}

// A saved sign-in the server no longer accepts (signed out elsewhere, expired, account erased):
// forget it on this device and show the sign-in page instead of a dead end.
async function sessionLost(error) {
  if (error?.status !== 401 || isDemo || !supabase) return false;
  S.user = null; S.store = null; S.modal = ''; S.opener = null; shownModal = '';
  await supabase.auth.signOut({ scope: 'local' }).catch(() => { });
  renderAuth();
  return true;
}

// -- routing ------------------------------------------------------------------

// Sheets a person opens get a URL, so back closes them and refresh reopens them.
const URL_SHEETS = new Set(['add-item', 'new-challenge', 'enter-challenge', 'edit-profile', 'piece', 'look', 'challenge', 'outfit']);
// Detail sheets grow out of the card that opened them (a shared-element View Transition).
const growSource = (kind, id) => (kind && id ? root.querySelector(`#${kind}-${CSS.escape(id)} [data-grow]`) : null);

// Each page with chips starts on its "all" chip.
const DEFAULT_FILTER = { Wardrobe: 'All pieces', Leaderboard: 'All themes', Challenges: 'All themes', Profile: 'Vote history' };

function applyLocation() {
  const where = readLocation();
  if (where.view !== S.view && DEFAULT_FILTER[where.view]) S.filter = DEFAULT_FILTER[where.view];
  S.view = where.view;
  S.modal = S.modal === 'welcome' ? 'welcome' : URL_SHEETS.has(where.sheet) ? where.sheet : ''; // Back doesn't leave the welcome
  S.sheetId = S.modal ? where.id : '';
  if (S.modal === 'enter-challenge') S.challengeId = where.id;
  S.sheetPushed = Boolean(history.state?.sheet);
}

// Page changes cross-fade with a View Transition; the header and tab bar keep their own names, so they stay still.
// kind "page" fades the content up; kind "grow" leaves the page still and morphs one named element.
function transition(update, kind = 'page') {
  if (!document.startViewTransition || reduced()) { update(); return Promise.resolve(); }
  document.documentElement.dataset.vt = kind;
  const vt = document.startViewTransition(update);
  vt.ready.catch(() => { }); // a newer transition skipped this one: nothing to do
  vt.finished.finally(() => {
    if (document.documentElement.dataset.vt === kind) delete document.documentElement.dataset.vt;
    root.querySelectorAll('[style*="view-transition-name"]').forEach((node) => { node.style.viewTransitionName = ''; });
  });
  return vt.updateCallbackDone;
}

// Name one element "grow" for the old snapshot, hand the name to the new one inside the update.
function grow(from, update) {
  if (!from || !document.startViewTransition || reduced()) { update(); return; }
  from.style.viewTransitionName = 'grow';
  transition(() => { from.style.viewTransitionName = ''; update(); }, 'grow');
}

function go(view, { keepQuery = false } = {}) {
  const next = view === 'Explore' ? 'Challenges' : view;
  const changed = next !== S.view;
  S.view = next;
  if (DEFAULT_FILTER[next]) S.filter = DEFAULT_FILTER[next];
  S.mobileOpen = false; S.modal = ''; S.sheetPushed = false;
  if (!keepQuery) S.query = '';
  const url = urlFor(next);
  if (location.pathname + location.search !== url) history.pushState(null, '', url);
  if (!changed) { render(); window.scrollTo({ top: 0, behavior: 'smooth' }); return Promise.resolve(); }
  return transition(() => { window.scrollTo(0, 0); render(); });
}

const HOW_TO_SEEN = 'aura-how-to-seen';
function openSheet(name, trigger, id = '') {
  S.opener = trigger;
  if (name === 'how-to') { try { localStorage.setItem(HOW_TO_SEEN, '1'); } catch { /* private mode: it shows again next visit */ } }
  if (name === 'enter-challenge') S.challengeId = id;
  if (name === 'add-item') S.addQueue = false;
  if (name === 'daily-fit' && tutorialOn() && !S.tutorial.star) saveTutorial({ ...S.tutorial, star: true }); // the tutorial's last step
  S.eraseOutfit = '';
  if (URL_SHEETS.has(name)) { history.pushState({ sheet: true }, '', urlFor(S.view, name, id)); S.sheetPushed = true; }
  grow(growSource(name, id), () => { S.modal = name; S.sheetId = id; render(); });
}

// The detail sheet shrinks back into its card.
function renderClosing(kind, id) {
  const card = growSource(kind, id);
  const target = root.querySelector('.grow-target');
  if (!card || !target) { render(); return; }
  grow(target, () => { render(); const back = growSource(kind, id); if (back) back.style.viewTransitionName = 'grow'; });
}

// Closing a sheet that has a history entry goes back, so the back button and the close button agree.
function closeSheet() {
  if (!S.modal) return;
  if (S.sheetPushed && history.state?.sheet) { history.back(); return; }
  const [kind, id] = [S.modal, S.sheetId];
  S.modal = '';
  if (location.search) history.replaceState(null, '', urlFor(S.view));
  renderClosing(kind, id);
}

window.addEventListener('popstate', () => {
  if (!S.user || !S.store) return;
  // Going back after a form succeeds must not reopen a parent sheet underneath it.
  if (S.dismissing) { S.dismissing = false; S.modal = ''; S.sheetId = ''; history.replaceState(null, '', urlFor(S.view)); render(); return; }
  const [before, kind, id] = [S.view, S.modal, S.sheetId];
  applyLocation();
  S.mobileOpen = false;
  if (before === S.view && kind && !S.modal) renderClosing(kind, id);
  else if (before === S.view) render();
  else transition(() => { window.scrollTo(0, 0); render(); });
});

// -- rendering ----------------------------------------------------------------

// Morph instead of replacing innerHTML: unchanged nodes (and their loaded images) stay put.
// Nodes marked data-keep (QR code, toasts) keep the content scripts put in them.
const MORPH = {
  morphStyle: 'innerHTML',
  ignoreActiveValue: true,
  callbacks: {
    beforeNodeMorphed: (node) => !(node.nodeType === 1 && node.hasAttribute('data-keep') && node.childNodes.length),
    // data-js-* attributes hold motion state set by scripts; templates never carry them.
    beforeAttributeUpdated: (name, _node, kind) => !(kind === 'remove' && name.startsWith('data-js-')),
  },
};
const paint = (html) => { Idiomorph.morph(root, html, MORPH); develop(root); };
const pageKey = () => (S.view || 'Home').toLowerCase().replace(/\s+/g, '-');
let shownModal = '';
const tweened = new WeakSet(); // a tween plays once per node, not on every morph

// Anyone who hasn't finished the tutorial (new, skipped it before, or stopped partway) lands on the welcome.
// A tutorial in progress carries on; with every step already done there is nothing to teach.
function openWelcome() {
  if (['on', 'done'].includes(S.tutorial.mode) || !S.store.tutorial) return;
  if (!S.store.tutorial?.current) { saveTutorial({ ...S.tutorial, mode: 'done' }); return; }
  S.modal = 'welcome'; S.sheetId = ''; S.opener = null;
}

function render() {
  if (!S.user || !S.store) { renderAuth(); return; }
  if (S.tutorialFor !== S.user.id) { S.tutorial = readTutorial(); S.duelTutorial = readDuelTutorial(); S.duelOffered = false; S.tutorialFor = S.user.id; S.welcomePick = ''; openWelcome(); }
  const firstPaint = !S.countersShown;
  // A new id per page means the page's nodes are new, so its entrance plays once; re-renders morph in place.
  paint(`<div class="app-shell">
    <a class="skip-link" href="#main-content">Skip to content</a>
    ${sidebar(firstPaint)}
    <main class="main-area" id="main-content"><header class="topbar">
      <button class="mobile-menu" data-action="mobile-nav" aria-label="Menu" aria-expanded="${S.mobileOpen}" aria-controls="side-menu">${I('Menu', 22)}</button>
      <span class="mobile-brand">AURA <i>Fit &amp; Clash</i></span>${S.view === 'Home' ? weatherChip() : ''}<div class="topbar-spacer"></div>
      <label class="search-box">${I('Search', 17)}<input id="theme-search" type="search" placeholder="Search challenges…" aria-label="Search challenges" value="${e(S.query)}"></label><button class="search-jump" data-action="search" aria-label="Search challenges">${I('Search', 19)}</button>
      <button class="spark-button" aria-label="Play a round" title="Play a round" data-view="Battle">${sparkle()}</button>
      <span class="avatar-wrap"><button class="avatar-button" data-action="profile" aria-label="Open profile, level ${S.store.level?.level || 1}">${avatar(S.store.avatarPath, S.store.name)}</button><span class="level-pip" aria-hidden="true">${S.store.level?.level || 1}</span></span>
    </header><div class="content-wrap view-enter" id="page-${pageKey()}">${renderPage()}</div>${coachDock()}${mobileTabs()}</main>
    ${fitNotices()}${S.modal ? renderModal() : ''}<div id="toast-region" aria-live="polite" data-keep></div>
  </div>`);
  afterRender();
  if (S.view === 'Home') autoWeather();
}

// -- Home weather: asked for once with a button; later visits load it quietly if the browser still allows it.
const WEATHER_OK = 'aura-weather-ok';
const DEMO_WEATHER = { temp: 22, high: 25, low: 16, rain: 20, code: 2, label: 'Partly cloudy', icon: 'partly', isDay: true, place: 'Demo city' };
let weatherChecked = false;
const remembered = () => { try { return localStorage.getItem(WEATHER_OK) === '1'; } catch { return false; } };
const remember = (on) => { try { if (on) localStorage.setItem(WEATHER_OK, '1'); else localStorage.removeItem(WEATHER_OK); } catch { /* private mode */ } };

// A typed city works when the browser can't (or won't) give a location.
const WEATHER_CITY = 'aura-weather-city';
const savedCity = () => { try { return localStorage.getItem(WEATHER_CITY) || ''; } catch { return ''; } };
const saveCity = (city) => { try { if (city) localStorage.setItem(WEATHER_CITY, city); else localStorage.removeItem(WEATHER_CITY); } catch { /* private mode */ } };
const setWeather = (status, data = null) => { S.weather = { status, data }; render(); };

async function autoWeather() {
  if (weatherChecked || S.weather.status !== 'idle') return;
  weatherChecked = true;
  if (savedCity()) { weatherFor(savedCity()).catch(() => { }); return; }
  if (!remembered()) return;
  const state = await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state, () => 'prompt');
  if (state === 'granted') loadWeather(); // never pops a permission prompt on page load
}

let weatherSeq = 0;
function loadWeather() {
  if (!navigator.geolocation) { setWeather('error'); return; }
  const seq = ++weatherSeq;
  const set = (status, data) => { if (seq === weatherSeq) setWeather(status, data); };
  setWeather('loading');
  // The geolocation timeout only runs once permission is given: an unanswered or silently blocked prompt never calls back.
  const stuck = setTimeout(() => { if (seq === weatherSeq && S.weather.status === 'loading') { weatherSeq += 1; setWeather('error'); } }, 20000);
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    clearTimeout(stuck);
    try {
      const data = isDemo ? DEMO_WEATHER : await api(`/weather?lat=${coords.latitude.toFixed(2)}&lon=${coords.longitude.toFixed(2)}`);
      remember(true); saveCity(''); set('ready', data);
    } catch { set('error'); }
  }, (error) => {
    clearTimeout(stuck);
    if (error.code === error.PERMISSION_DENIED) { remember(false); set('denied'); } else set('error');
  }, { enableHighAccuracy: false, maximumAge: 30 * 60 * 1000, timeout: 15000 });
}

// Weather for a typed city. Throws the server's message so the city sheet can show it.
async function weatherFor(city) {
  const seq = ++weatherSeq;
  setWeather('loading');
  try {
    const data = isDemo ? { ...DEMO_WEATHER, place: city } : await api(`/weather?city=${encodeURIComponent(city)}`);
    saveCity(city);
    if (seq === weatherSeq) setWeather('ready', data);
  } catch (error) {
    if (seq === weatherSeq) setWeather('error');
    throw error;
  }
}

async function setWeatherCity(event) {
  event.preventDefault();
  const formNode = event.target;
  const city = String(new FormData(formNode).get('city') || '').trim().slice(0, 80);
  if (!city) return;
  await submitting(formNode, async () => { await weatherFor(city); dismissSheet(); render(); });
}

// An entrance plays once per node: once it has finished, the node is marked so un-hiding it later
// (a wardrobe filter) does not deal it in a second time.
const ENTRANCES = '.deal, .deal-tilt, .deal-left, .rise';
let doneTimer = 0;
function markEntrancesDone() {
  clearTimeout(doneTimer);
  doneTimer = setTimeout(() => root.querySelectorAll(ENTRANCES).forEach((node) => {
    if (!node.dataset.jsDone && !node.getAnimations().length) node.dataset.jsDone = '1';
  }), 1800);
}

function afterRender() {
  keepToast();
  placeTabInk();
  markEntrancesDone();
  const strip = root.querySelector('.week-strip');
  if (strip) {
    const canScroll = strip.scrollWidth > strip.clientWidth + 1;
    root.querySelectorAll('[data-action="week-left"], [data-action="week-right"]').forEach((button) => { button.disabled = !canScroll; });
  }
  const closed = shownModal && !S.modal ? shownModal : '';
  shownModal = S.modal;
  if (S.modal) enterDialog(root.querySelector('[role="dialog"]'), S.opener);
  else if (closed) leaveDialog(() => root.querySelector(`[data-modal="${closed}"]`) || root.querySelector('#main-content'));
  animateDashboard();
  // Profile stats count up the first time the page is seen this session, never again.
  if (S.view === 'Profile' && !S.profileCounted) {
    S.profileCounted = true;
    root.querySelectorAll('[data-countup]').forEach((el) => tween(0, Number(el.dataset.countup || 0), 1000, (value) => { el.textContent = String(Math.round(value)); }));
  }
  root.querySelectorAll('[data-tween]').forEach((el) => !tweened.has(el) && tweened.add(el) && tween(Number(el.dataset.from || 0), Number(el.dataset.tween), 1200, (value) => { el.textContent = String(Math.round(value)); }));
  S.dealIn = false;
  if (S.view === 'Home') renderQr();
  // First visit with the tutorial already behind them: the game in three moves, once the Home entrance has played.
  if (!S.howToAsked && S.view === 'Home' && !S.modal) {
    S.howToAsked = true;
    let seen = false; try { seen = localStorage.getItem(HOW_TO_SEEN) === '1'; } catch { seen = true; }
    if (!seen && S.tutorial.mode === 'done') setTimeout(() => { if (S.view === 'Home' && !S.modal && S.store) openSheet('how-to', root.querySelector('.move-help')); }, 900);
  }
  coachAfterRender();
  openSharedChallenge();
}

// A challenge shared through the landing page opens once, after sign-in and the welcome/tutorial are out of the way.
function openSharedChallenge() {
  if (!S.user || !S.store || S.modal || S.tutorial?.mode === 'on' || S.finishPending || S.pendingSheet) return;
  let id = null;
  try { id = localStorage.getItem('aura:shared-challenge'); if (id) localStorage.removeItem('aura:shared-challenge'); } catch { return; /* private mode */ }
  if (id && (S.store.challenges || []).some((challenge) => challenge.id === id)) openSheet('challenge', null, id);
}

// The tutorial rings the one thing to tap on the step's page, and ends with a finish sheet.
let coachSeen = '';
function coachAfterRender() {
  const duel = duelTutorialOn();
  const step = tutorialOn() ? currentStep() : duel ? duelStep() : null;
  if (!step) hideVeil();
  if (tutorialOn() && !step && !S.modal) {
    saveTutorial({ ...S.tutorial, mode: 'done' });
    S.duelOffered = true; // one celebration at a time: the clash tutorial waits for the next visit
    // after a vote, the pick's crowd reveal plays first
    S.finishPending = true; // the shared challenge waits for the finish sheet
    setTimeout(() => { S.finishPending = false; if (!S.modal && S.store) openSheet('tutorial-done', null); }, S.view === 'Battle' && S.lastPick ? 2200 : 400);
    return;
  }
  if (duel && !step && !S.modal) {
    saveDuelTutorial('done');
    S.finishPending = true;
    setTimeout(() => { S.finishPending = false; if (!S.modal && S.store) openSheet('duel-done', null); }, 400);
    return;
  }
  offerDuelTutorial();
  const plan = coachPlan(step);
  const holes = plan?.holes ? [...root.querySelectorAll(plan.holes)] : [];
  const target = plan?.point ? root.querySelector(plan.point) : null;
  // Only what the step needs stays lit and clickable. A wanted target that isn't on screen yet
  // (still rendering) lifts the veil rather than shutting the player in.
  if (plan && (holes.length || !plan.holes)) showVeil(holes, target); else hideVeil();
  // data-js-* survives morphs, so the ring's pulse keeps going across re-renders
  root.querySelectorAll('[data-js-coach]').forEach((node) => { if (node !== target) delete node.dataset.jsCoach; });
  if (!target || target.dataset.jsCoach) return;
  target.dataset.jsCoach = '1';
  const where = `${step.key}:${S.view}`;
  if (coachSeen !== where) { coachSeen = where; target.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); }
}

// From the duel level, a player who finished the first tutorial is shown how to start a clash,
// once a visit until they do. One who already made and entered a duel has nothing to learn.
function offerDuelTutorial() {
  const duel = S.store?.duelTutorial;
  if (S.duelOffered || S.modal || S.tutorial.mode !== 'done' || S.duelTutorial || !duel?.unlocked) return;
  S.duelOffered = true;
  if (!duel.current) { saveDuelTutorial('done'); return; }
  S.finishPending = true;
  setTimeout(() => { S.finishPending = false; if (!S.modal && S.store) openSheet('duel-unlock', null); }, 600);
}

function sidebar(firstPaint = false) {
  const nav = VIEWS.map((label) => `<button class="nav-item ${isActiveView(label) ? 'active' : ''}" data-view="${label}" aria-current="${isActiveView(label) ? 'page' : 'false'}">${I(label, 23)}<span>${NAV_LABELS[label] || label}</span></button>`).join('');
  return `<aside id="side-menu" class="sidebar ${S.mobileOpen ? 'is-open' : ''} ${firstPaint ? 'is-first' : ''}"><button class="brand-mark" data-view="Home"><span>AURA:</span><em>Fit &amp; Clash</em></button>${streakStar(S.store.streak || 0, !!S.store.mirrorToday)}<nav class="side-nav" aria-label="Main navigation">${nav}</nav>${auraMeter()}<div class="sidebar-bottom"><button data-modal="how-to">${I('Help', 17)} How to play</button><button data-modal="sign-out">${I('Profile', 17)} Sign out</button></div></aside>`;
}

// Lifetime AURA as a level: the ring fills toward the next level.
function auraMeter() {
  const level = S.store.level || { level: 1, into: 0, cost: 30, rank: 'Style Seeker' };
  return `<button class="aura-meter-side" data-modal="ranks" aria-label="AURA level ${level.level}, ${e(level.rank)}. See all AURA levels"><span class="meter-label">AURA</span><div class="meter-ring" role="img" aria-label="Level ${level.level}, ${level.into} of ${level.cost} AURA to the next level" data-aura="${S.store.aura || 0}" data-level="${level.level}" style="--aura-pct:${S.auraShown ?? 0}"><span data-count="${level.level}">${S.countersShown ? level.level : 0}</span></div><small>${level.into} / ${level.cost}</small><p>${e(level.rank)}</p></button>`;
}

function mobileTabs() {
  return `<nav class="mobile-tabbar" aria-label="Main navigation">${VIEWS.map((label) => `<button class="${isActiveView(label) ? 'active' : ''}" data-view="${label}" aria-current="${isActiveView(label) ? 'page' : 'false'}">${I(label, 21)}<span>${NAV_LABELS[label] || label}</span></button>`).join('')}</nav>`;
}

function renderPage() {
  switch (S.view) {
    case 'Home': return homePage();
    case 'Wardrobe': return wardrobePage();
    case 'Outfit Builder': return builderPage();
    case 'Challenges': return challengesPage();
    case 'Battle': return battlePage();
    case 'Leaderboard': return leaderboardPage();
    case 'Vote History': return historyPage();
    case 'Profile': return profilePage();
    default: return homePage();
  }
}

function renderAuth() {
  hideVeil();
  if (!hasSupabaseConfig && !isDemo) {
    paint(`<main class="auth-shell"><section class="auth-screen setup-screen"><div class="auth-card"><h2>Connect Supabase to start.</h2><p>Copy <code>.env.example</code> to <code>.env.local</code>, add your project URL and publishable key, then restart the dev server.</p><div class="auth-demo-note">Previewing the interface only? Run with <code>VITE_DEMO=1</code>.</div></div></section></main>`);
    return;
  }
  const login = S.authMode === 'login';
  const field = (name, label, type, complete, hint) => `<label class="auth-field">${label}${type === 'password' ? '<span class="pw-wrap">' : ''}<input name="${name}" type="${type}" required autocomplete="${complete}" placeholder="${hint}" aria-describedby="err-${name}">${type === 'password' ? `<button type="button" class="pw-toggle" data-action="toggle-password" aria-pressed="false" aria-label="Show password">${I('Eye', 18)}</button></span>` : ''}<small class="field-error" id="err-${name}"></small></label>`;
  const tab = (mode, label) => `<button type="button" role="tab" id="tab-${mode}" aria-controls="auth-panel" aria-selected="${S.authMode === mode}" tabindex="${S.authMode === mode ? 0 : -1}" class="${S.authMode === mode ? 'active' : ''}" data-auth-mode="${mode}">${label}</button>`;
  paint(`<main class="auth-shell"><section class="auth-screen"><div class="auth-art"><div class="auth-portrait-placeholder" aria-hidden="true"><picture><source srcset="${heroPhotoAvif}" type="image/avif"><img class="auth-photo editorial" src="${heroPhoto}" alt="" width="1000" height="1400" fetchpriority="high" decoding="async"></picture><span>${sparkle()}</span></div><div class="auth-art-copy"><p role="heading" aria-level="1">BUILD A LOOK FROM CLOTHES YOU OWN.<br>ENTER A STYLE CHALLENGE. WIN THE VOTE.</p></div></div><div class="auth-card"><h2>${login ? 'Welcome back.' : 'Start your wardrobe.'}</h2><div class="auth-tabs" role="tablist" aria-label="Account">${tab('signup', 'Create account')}${tab('login', 'Sign in')}<span class="tab-ink" aria-hidden="true"></span></div><div id="auth-panel" role="tabpanel" aria-labelledby="tab-${S.authMode}"><form id="auth-form" class="form-stack" novalidate>${!login ? field('display_name', 'Your name', 'text', 'name', 'How should we call you?') : ''}${field('email', 'Email', 'email', 'email', 'you@example.com')}${field('password', 'Password', 'password', login ? 'current-password' : 'new-password', 'At least 8 characters')}${login && SHOW_PASSWORD_RESET ? '<button type="button" class="link-button auth-forgot" data-action="auth-forgot">Forgot password?</button>' : ''}<div class="auth-error" id="auth-error" role="alert" hidden></div><button class="button primary auth-submit" type="submit">${login ? 'Sign in to AURA' : 'Create my AURA account'} ${I('Arrow', 15)}</button></form>${SHOW_LANDING ? '<a class="link-button auth-about" href="/about">What\'s AURA?</a>' : ''}</div></div></section></main>`);
  placeTabInk();
}

// One highlight slides to the chosen tab or chip, instead of each one switching on and off.
function placeInk(group, active) {
  if (!group || !active) return;
  group.style.setProperty('--ink-x', `${active.offsetLeft}px`);
  group.style.setProperty('--ink-y', `${active.offsetTop}px`);
  group.style.setProperty('--ink-w', `${active.offsetWidth}px`);
  group.style.setProperty('--ink-h', `${active.offsetHeight}px`);
}
const placeTabInk = () => {
  const tabs = root.querySelector('.auth-tabs'); placeInk(tabs, tabs?.querySelector('[aria-selected="true"]'));
  root.querySelectorAll('.filter-pills').forEach((pills) => placeInk(pills, pills.querySelector('[aria-pressed="true"], .chosen')));
};

const AUTH_RULES = {
  display_name: (value) => (value.trim() ? '' : 'Tell us what to call you.'),
  email: (value) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? '' : 'Enter an email like you@example.com.'),
  password: (value) => (value.length >= 8 ? '' : 'Use at least 8 characters.'),
};

function fieldError(input, message) {
  input.setAttribute('aria-invalid', String(Boolean(message)));
  const slot = root.querySelector(`#err-${input.name}`); if (slot) slot.textContent = message;
}

// A small sideways shake says "not yet" without moving anything else.
function shake(node) {
  if (!node || reduced()) return;
  node.classList.remove('is-shaking'); void node.offsetWidth; node.classList.add('is-shaking');
  node.addEventListener('animationend', () => node.classList.remove('is-shaking'), { once: true });
}

function authMessage(text, kind = 'error') {
  const box = root.querySelector('#auth-error'); if (!box) return;
  box.hidden = false; box.textContent = text; box.classList.toggle('is-note', kind === 'note');
  if (kind === 'error') shake(root.querySelector('.auth-card'));
}

let inkFrame = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(inkFrame); inkFrame = requestAnimationFrame(placeTabInk); });
root.addEventListener('focusout', (event) => {
  const input = event.target; const rule = input.closest?.('#auth-form') && AUTH_RULES[input.name];
  if (rule && input.value) fieldError(input, rule(input.value));
});
// The comment draft lives in state, so a refresh while the box isn't focused keeps what was typed.
root.addEventListener('input', (event) => { if (event.target.id === 'vote-comment' && S.commentPick) S.commentPick.body = event.target.value; });
root.addEventListener('input', (event) => { if (event.target.getAttribute?.('aria-invalid') === 'true') fieldError(event.target, AUTH_RULES[event.target.name]?.(event.target.value) || ''); });

// Forgot password: Supabase emails a link back to this site, which opens the new-password sheet.
async function sendPasswordReset() {
  const input = root.querySelector('#auth-form [name=email]'); if (!input) return;
  const message = AUTH_RULES.email(input.value); fieldError(input, message);
  if (message) { input.focus(); return; }
  const { error } = await supabase.auth.resetPasswordForEmail(input.value.trim(), { redirectTo: location.origin });
  if (error) authMessage(error.message || 'Could not send the reset email.');
  else authMessage('Check your email for a link to set a new password.', 'note');
}

async function setNewPassword(event) {
  event.preventDefault();
  const formNode = event.target; const password = String(new FormData(formNode).get('password') || '');
  if (password.length < 8) { toast('Use at least 8 characters.'); return; }
  await submitting(formNode, async () => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    dismissSheet(); toast('Password updated.');
  });
}

async function authSubmit(event) {
  event.preventDefault();
  const formNode = event.target;
  const invalid = [...formNode.querySelectorAll('input[name]')].filter((input) => { const message = AUTH_RULES[input.name]?.(input.value) || ''; fieldError(input, message); return message; });
  if (invalid.length) { invalid[0].focus(); shake(root.querySelector('.auth-card')); return; }
  root.querySelector('#auth-error').hidden = true;
  const form = new FormData(formNode); const button = formNode.querySelector('button[type=submit]');
  button.disabled = true; button.textContent = 'One moment…';
  try {
    const email = String(form.get('email')); const password = String(form.get('password'));
    const result = S.authMode === 'login'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { data: { display_name: String(form.get('display_name') || '').trim() } } });
    if (result.error) throw result.error;
    if (S.authMode === 'signup' && !result.data.session) {
      authMessage('Check your email to verify your account, then sign in.', 'note'); button.disabled = false; button.innerHTML = `Create my AURA account ${I('Arrow', 15)}`;
    }
  } catch (error) { authMessage(error.message || 'Could not sign in.'); button.disabled = false; button.innerHTML = `${S.authMode === 'login' ? 'Sign in to AURA' : 'Create my AURA account'} ${I('Arrow', 15)}`; }
}

// Events are delegated from #root once, so morphing never needs to rebind.
const SUBMITS = { 'auth-form': (event) => authSubmit(event), 'add-item-form': (event) => addWardrobeItem(event), 'new-challenge-form': (event) => createChallenge(event), 'enter-challenge-form': (event) => enterChallenge(event), 'profile-form': (event) => updateProfile(event), 'ai-tidy-form': (event) => saveAiTidy(event), 'weather-city-form': (event) => setWeatherCity(event), 'tutorial-comment-form': (event) => sendTutorialComment(event), 'vote-comment-form': (event) => sendVoteComment(event), 'erase-form': (event) => eraseAccount(event), 'daily-fit-form': (event) => postMirror(event), 'new-password-form': (event) => setNewPassword(event) };

// Erasing deletes the account on the server, then drops the local session (the old token no longer works).
async function eraseAccount(event) {
  event.preventDefault(); if (!liveOnly()) return;
  const formNode = event.target;
  await submitting(formNode, async () => {
    await api('/account/erase', { method: 'POST', json: { confirm: String(new FormData(formNode).get('confirm') || '') } });
    try { localStorage.removeItem(`aura-tutorial:${S.user?.id}`); } catch { /* private mode */ }
    S.modal = '';
    await supabase.auth.signOut({ scope: 'local' }).catch(() => { });
  });
}

// A tutorial comment stays in the browser: the sample looks belong to no one.
function sendTutorialComment(event) {
  event.preventDefault();
  if (!S.tutorialPick || !String(new FormData(event.target).get('comment') || '').trim()) return;
  saveTutorial({ ...S.tutorial, clash: (S.tutorial.clash || 0) + 1 });
  S.tutorialPick = null; S.dealIn = true; S.sessionPicks += 1;
  render();
}

root.addEventListener('click', (event) => {
  const node = event.target.closest('[data-auth-mode], [data-view], [data-modal], [data-filter], [data-action]');
  if (!node || !root.contains(node)) return;
  if (node.dataset.authMode) { S.authMode = node.dataset.authMode; renderAuth(); }
  else if (node.dataset.action === 'toggle-password') {
    const input = node.parentElement.querySelector('input'); const show = input.type === 'password';
    input.type = show ? 'text' : 'password'; node.setAttribute('aria-pressed', String(show)); node.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  }
  else if (node.dataset.action === 'auth-forgot' && SHOW_PASSWORD_RESET) sendPasswordReset();
  else if (node.dataset.view) go(node.dataset.view);
  else if (node.dataset.modal) openSheet(node.dataset.modal, node, node.dataset.id || '');
  else if (node.dataset.filter) {
    const pick = () => { S.filter = node.dataset.filter; render(); };
    const items = { Wardrobe: '.wardrobe-card', Leaderboard: '.leader-row', Challenges: '.challenge-card' }[S.view];
    if (items) flip(() => root, items, pick); else pick();
  }
  else actionClick(event, node);
});

// Step 2 shows the chosen mirror shot right away.
// AI tidy photos with the player's own key. A rejected key or empty quota turns it off for this session.
let aiTidyOff = false;
const aiTidy = async (file) => {
  const saved = aiKey();
  if (!saved || aiTidyOff) throw new Error('AI tidy photos are off');
  const form = new FormData(); form.set('image', file, file.type === 'image/webp' ? 'piece.webp' : file.type === 'image/png' ? 'piece.png' : 'piece.jpg');
  try { return await apiBlob('/items/tidy-image', form, { 'X-AI-Provider': saved.provider, 'X-AI-Key': saved.key }); }
  catch (error) { if (error.status === 400 || error.status === 429) { aiTidyOff = true; toast(error.message); } throw error; }
};
root.addEventListener('change', (event) => {
  if (event.target.name !== 'worn_photo') return;
  const shot = event.target.closest('.fit-drop')?.querySelector('.fit-shot'); const file = event.target.files?.[0];
  if (!shot) return;
  shot.querySelector('img') && URL.revokeObjectURL(shot.querySelector('img').src);
  shot.innerHTML = file ? `<img src="${URL.createObjectURL(file)}" alt="">` : '';
});
// A saved outfit brings its own name and pieces, so the sheet shows them instead of fields it would ignore.
root.addEventListener('change', (event) => {
  if (event.target.name !== 'outfit_id') return;
  const form = event.target.form; const outfit = S.store.outfits.find((row) => row.id === event.target.value);
  const name = form.querySelector('[name=outfit_name]');
  if (name) { name.value = outfit?.name || ''; name.disabled = Boolean(outfit); }
  form.querySelectorAll('[name=item_ids]').forEach((box) => { box.checked = Boolean(outfit?.pieces.includes(box.value)); box.disabled = Boolean(outfit); });
});

// Add piece: each photo becomes one review row per garment (see lib/pieceQueue.js).
const detectPieces = async (file) => {
  if (isDemo) return [];
  const form = new FormData(); form.set('image', file, file.name || 'photo.jpg');
  return (await api('/items/detect', { method: 'POST', form })).pieces || [];
};
// remove.bg via the server first (free monthly allowance); a 503 means it's off or used up,
// so the rest of this session goes straight to the on-device remover.
let cloudCutoutOff = isDemo;
const cloudCutout = async (file) => {
  if (cloudCutoutOff) throw new Error('Cloud cut-out is off.');
  const form = new FormData(); form.set('image', file, 'piece.jpg');
  try { return await apiBlob('/items/cutout', form); }
  catch (error) { if (error.status === 503) cloudCutoutOff = true; throw error; }
};
root.addEventListener('change', (event) => {
  if (event.target.name !== 'image' || !event.target.closest('#add-item-form')) return;
  const form = event.target.closest('form'); const files = [...(event.target.files || [])];
  S.addQueue = files.length > 0; // rendered by the sheet, so a refresh can't bring back the hidden required fields
  form.classList.toggle('has-queue', S.addQueue);
  form.querySelectorAll('.manual-fields input, .manual-fields select').forEach((field) => { field.disabled = S.addQueue; });
  if (files.length > MAX_PHOTOS) toast(`Adding the first ${MAX_PHOTOS} photos. Add the rest in another go.`);
  fillQueue(files, form.querySelector('.piece-queue'), { detect: detectPieces, remote: cloudCutout, aiTidy: !isDemo && aiKey() ? aiTidy : null, fallbackCategory: CATEGORIES.includes(S.sheetId) ? S.sheetId : 'top' });
});
root.addEventListener('submit', (event) => { const handler = SUBMITS[event.target.id]; if (handler) handler(event); });

root.addEventListener('input', (event) => {
  const { id, value } = event.target;
  if (id === 'theme-search' || id === 'explore-search') {
    S.query = value;
    clearTimeout(S.searchTimer);
    S.searchTimer = setTimeout(() => { if (S.view === 'Challenges') render(); else go('Challenges', { keepQuery: true }); }, 220);
  }
  else if (id === 'outfit-name') {
    S.builder = S.builder || { name: '', items: [] };
    const named = Boolean(S.builder.name.trim()); S.builder.name = value;
    if (named !== Boolean(value.trim()) && tutorialOn()) coachAfterRender(); // the arrow moves on once the look has a name
  }
});

// Auth tabs follow the ARIA tabs pattern: arrow keys move between them.
root.addEventListener('keydown', (event) => {
  const tab = event.target.closest?.('[role="tab"]');
  if (!tab || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  S.authMode = S.authMode === 'login' ? 'signup' : 'login';
  renderAuth();
  root.querySelector(`#tab-${S.authMode}`)?.focus();
});

async function actionClick(event, node) {
  const action = node.dataset.action;
  const id = node.dataset.id;
  if (action === 'close-modal') {
    if (node.classList.contains('modal-backdrop') && event.target !== node) return;
    closeSheet();
  }
  else if (action === 'mobile-nav') {
    S.mobileOpen = !S.mobileOpen; render();
    // the menu sits before the page in the DOM, so opening it moves focus in
    if (S.mobileOpen) root.querySelector('.sidebar [aria-current="page"], .sidebar .nav-item')?.focus();
  }
  else if (action === 'profile') go('Profile');
  else if (action === 'welcome-pick') { if (!S.welcomePick) { S.welcomePick = id; render(); root.querySelector('.welcome-go')?.focus({ preventScroll: true }); } }
  else if (action === 'tutorial-start') {
    try { localStorage.setItem(HOW_TO_SEEN, '1'); } catch { /* private mode */ }
    saveTutorial({ mode: 'on', skip: [], clash: 0, star: false });
    const step = currentStep(); S.modal = ''; S.welcomePick = '';
    if (location.search) history.replaceState(null, '', urlFor(S.view)); // a sheet opened from How to play
    if (step?.view) go(step.view); else render();
  }
  else if (action === 'tutorial-chip') {
    const box = root.querySelector('#tutorial-comment');
    if (box) { const tag = node.dataset.tag; box.value = box.value.trim() ? `${box.value.trim()}, ${tag.toLowerCase()}` : tag; box.focus(); }
  }
  else if (action === 'tutorial-go') { const step = currentStep(); if (step) (step.view ? go(step.view) : Promise.resolve()).then(() => root.querySelector('[data-js-coach]')?.focus({ preventScroll: true })); }
  else if (action === 'duel-tutorial-start') {
    saveDuelTutorial('on'); S.modal = '';
    if (location.search) history.replaceState(null, '', urlFor(S.view));
    const step = duelStep(); if (step) go(step.view); else render();
  }
  else if (action === 'duel-tutorial-finish') { saveDuelTutorial('done'); render(); }
  else if (action === 'tutorial-skip-step') { saveTutorial({ ...S.tutorial, skip: [...S.tutorial.skip, id] }); render(); }
  else if (action === 'weather-locate') {
    // A first tap asks for the location; after a refusal or failure, the city sheet offers both ways.
    if (S.weather.status === 'idle' && !savedCity()) loadWeather(); else openSheet('weather-city', node);
  }
  else if (action === 'weather-here') { closeSheet(); saveCity(''); loadWeather(); }
  else if (action === 'search') go('Challenges', { keepQuery: true }).then(() => root.querySelector('#explore-search')?.focus());
  else if (action === 'sign-out') {
    if (isDemo) { closeSheet(); toast('Sign out is disabled in design preview mode.'); return; }
    await supabase.auth.signOut();
  }
  else if (action === 'vote-left') castVote(-1, node);
  else if (action === 'vote-right') castVote(1, node);
  else if (action === 'toggle-piece') togglePiece(id);
  else if (action === 'save-outfit') saveOutfit();
  else if (action === 'enter-challenge') openSheet('enter-challenge', node, id);
  else if (action === 'share-challenge') shareChallenge(id);
  else if (action === 'watch-challenge') { S.focusChallenge = id; leaveTo('Battle'); }
  else if (action === 'fit-retry') { const job = S.fitJobs.find((row) => row.key === id); if (job) { if (S.modal) closeSheet(); runFitCheck(job); } }
  else if (action === 'dismiss-fit') dismissFit(id);
  else if (action === 'comment-tag' && S.commentPick) {
    const tags = S.commentPick.tags; const tag = node.dataset.tag;
    S.commentPick.tags = tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag];
    render();
  }
  else if (action === 'comment-skip') { S.commentPick = null; S.dealIn = true; render(); }
  else if (action === 'remove-item') removeItem(id);
  else if (action === 'erase-outfit-ask') { S.eraseOutfit = S.sheetId; render(); root.querySelector('[data-action="erase-outfit-keep"]')?.focus(); }
  else if (action === 'erase-outfit-keep') { S.eraseOutfit = ''; render(); root.querySelector('.erase-link')?.focus(); }
  else if (action === 'erase-outfit') eraseOutfit(id);
  else if (action === 'retry-save') retrySave(id);
  else if (action === 'dismiss-save') dismissSave(id);
  else if (action === 'ai-tidy-clear') { clearAiKey(); dismissSheet(); toast('AI tidy photos are off. Your key is removed from this device.'); }
  else if (action === 'week-left' || action === 'week-right') { const strip = root.querySelector('.week-strip'); if (!strip) return; const step = strip.querySelector('.week-card')?.getBoundingClientRect().width || 90; strip.scrollBy({ left: action === 'week-left' ? -(step + 9) * 2 : (step + 9) * 2, behavior: 'smooth' }); }
}

// Leaving an open sheet goes back one history entry; navigate only once that has landed.
function leaveTo(view) {
  if (!S.modal) { go(view); return; }
  const leaving = S.sheetPushed && history.state?.sheet;
  if (leaving) window.addEventListener('popstate', () => go(view), { once: true });
  dismissSheet(); if (!leaving) go(view);
}

// After a sheet's form succeeds: drop its URL entry without waiting for popstate.
function dismissSheet() {
  S.modal = '';
  if (S.sheetPushed && history.state?.sheet) { S.dismissing = true; history.back(); }
  else if (location.search) history.replaceState(null, '', urlFor(S.view));
  S.sheetPushed = false;
}

// A picked piece flies from the picker into the look; a removed one flies back.
function togglePiece(id) {
  S.builder = S.builder || { name: '', items: [] };
  const adding = !S.builder.items.includes(id);
  const from = root.querySelector(adding ? `#pick-${CSS.escape(id)} .picker-visual` : `#sel-${CSS.escape(id)}`);
  const fromRect = from?.getBoundingClientRect();
  const ghost = from?.cloneNode(true);
  S.builder.items = adding ? [...S.builder.items, id] : S.builder.items.filter((item) => item !== id);
  render();
  const to = root.querySelector(adding ? `#sel-${CSS.escape(id)}` : `#pick-${CSS.escape(id)} .picker-visual`);
  fly(ghost, fromRect, to, { hideTarget: adding });
}

const liveOnly = () => { if (!isDemo) return true; toast('Connect Supabase to save changes in design preview.'); return false; };

// Empty file inputs still post an empty part; drop them so the server sees "no photo".
function withoutEmptyFiles(form) {
  for (const [key, value] of [...form.entries()]) if (value instanceof File && !value.size) form.delete(key);
  return form;
}

async function submitting(form, work) {
  const button = form.querySelector('[type=submit]'); if (button) button.disabled = true;
  try { await work(); } catch (error) { toast(error.message || 'That could not be saved.'); if (button?.isConnected) button.disabled = false; }
}

async function addWardrobeItem(event) {
  event.preventDefault(); if (!liveOnly()) return;
  const formNode = event.target; const list = formNode.querySelector('.piece-queue');
  await submitting(formNode, async () => {
    if (S.addQueue && !list?.querySelector('.queue-row[data-piece]')) throw new Error(NOT_A_PHOTO); // photos picked, none readable
    if (!list?.querySelector('.queue-row[data-piece]')) { // no photo: the manual fields
      const { tidy } = await api('/items', { method: 'POST', form: withoutEmptyFiles(new FormData(formNode)) });
      dismissSheet(); await refresh(); toast(tidy?.message || 'Added to your wardrobe.');
      return;
    }
    const forms = await queuedForms(list);
    if (!forms.length) throw new Error('Tick at least one piece to save.');
    // Saving runs in the background: the sheet closes now and each piece shows as a "Saving…" card.
    const jobs = forms.map(({ id, fields, ready }) => ({ key: `save-${saveSeq += 1}`, pieceId: id, name: fields.name || 'New piece', category: fields.category, status: 'saving', ready }));
    S.saving = [...(S.saving || []), ...jobs];
    resetQueue(); S.addQueue = false;
    if (S.view === 'Wardrobe') { dismissSheet(); render(); } else leaveTo('Wardrobe'); // the cards are where the player can see them
    toast(jobs.length === 1 ? 'Saving in the background…' : `Saving ${jobs.length} pieces in the background…`);
    runSaves(jobs);
  });
}

// Three uploads at a time, each as soon as its cut-out is ready; a failure leaves a Retry card.
let saveSeq = 0;
function runSaves(jobs) {
  let next = 0;
  const pause = (seconds) => toast(`Pausing ${seconds} s to stay under the upload limit…`);
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      job.status = 'saving'; job.error = '';
      try {
        const form = await job.ready;
        const { item } = await withRetry(() => api('/items', { method: 'POST', form }), pause);
        job.status = 'done'; job.itemId = item?.id;
        job.preview = URL.createObjectURL(form.get('image')); // the photo shows on the card at once
        releasePiece(job.pieceId);
      } catch (error) { job.status = 'failed'; job.error = error.message || 'It could not be saved.'; }
      render();
    }
  };
  Promise.all([worker(), worker(), worker()]).then(() => {
    const failed = jobs.filter((job) => job.status === 'failed').length;
    if (failed) toast(`${failed} ${failed === 1 ? 'piece' : 'pieces'} didn't save. Tap Retry on the card.`);
    refresh().catch(showError); // swaps the finished cards for the real ones
  });
}

function retrySave(key) {
  const job = (S.saving || []).find((row) => row.key === key);
  if (job?.status === 'failed') { job.status = 'saving'; render(); runSaves([job]); }
}

function dismissSave(key) {
  const job = (S.saving || []).find((row) => row.key === key); if (!job) return;
  releasePiece(job.pieceId); S.saving = S.saving.filter((row) => row !== job); render();
}

async function saveOutfit() {
  if (!liveOnly()) return;
  const field = root.querySelector('#outfit-name'); const name = field?.value?.trim() || ''; const pieces = S.builder?.items || [];
  // Every look gets a name: it is what voters and your profile show, so two looks never read "Untitled".
  if (!name) { field?.focus(); if (field) shake(field); toast('Name your look first.'); return; }
  const min = S.store.minPieces || 2;
  if (pieces.length < min) { toast(`A fit needs at least ${min} pieces.`); return; }
  try { await api('/outfits', { method: 'POST', json: { name, item_ids: pieces } }); }
  catch (error) { toast(error.message); return; }
  S.builder = { name: '', items: [] }; await refresh(); toast('Look saved from pieces you own.');
}

async function createChallenge(event) {
  event.preventDefault(); if (!liveOnly()) return;
  const formNode = event.target; const form = new FormData(formNode);
  await submitting(formNode, async () => {
    const made = await api('/challenges', { method: 'POST', json: { theme: String(form.get('theme') || ''), max_players: Number(form.get('max_players') || 2), hours: Number(form.get('hours') || 24) } });
    const id = (Array.isArray(made?.challenge) ? made.challenge[0] : made?.challenge)?.id;
    // Wait for the create sheet's history entry to go, or its popstate would close the entry sheet opened next.
    const gone = S.sheetPushed && history.state?.sheet ? new Promise((done) => window.addEventListener('popstate', done, { once: true })) : null;
    dismissSheet(); await Promise.all([gone, refresh()]);
    // The creator enters first: the entry sheet for the new duel opens straight away.
    if (id && S.store.lobby?.[id]?.canEnter !== false) openSheet('enter-challenge', null, id); else toast('Your duel is open.');
  });
}

// The Fit Authenticator: one request that verifies and only then saves. It runs in the background:
// the sheet closes at once and a notice (plus a system notification if the tab is hidden) reports the verdict.
// shortcut: the check lives in this tab, so closing the tab before it ends loses the notice; the entry still saves.
let fitSeq = 0;
function enterChallenge(event) {
  event.preventDefault();
  const formNode = event.target; const form = withoutEmptyFiles(new FormData(formNode));
  if (!form.get('outfit_id')) form.delete('outfit_id');
  if (!form.get('outfit_id') && form.getAll('item_ids').length < (S.store.minPieces || 2)) { toast(`A fit needs at least ${S.store.minPieces || 2} pieces.`); return; }
  if (!form.get('worn_photo')) { toast('Add a photo of yourself wearing this look.'); return; }
  form.set('challenge_id', S.challengeId);
  const outfit = S.store.outfits.find((row) => row.id === form.get('outfit_id'));
  if (outfit) form.delete('item_ids');
  const ids = outfit ? outfit.pieces || [] : form.getAll('item_ids');
  const labels = ids.map((id) => S.store.wardrobe.find((item) => item.id === id)?.name).filter(Boolean);
  const challenge = S.store.challenges.find((row) => row.id === S.challengeId);
  S.fitJobs.filter((row) => row.challengeId === S.challengeId).forEach((row) => dismissFit(row.key, false));
  const job = { key: `fit-${fitSeq += 1}`, challengeId: S.challengeId, title: challenge?.title || 'the challenge', form, labels, photo: URL.createObjectURL(form.get('worn_photo')), status: 'checking' };
  S.fitJobs = [...S.fitJobs, job];
  dismissSheet();
  runFitCheck(job);
  // Asked during the tap, so the browser allows the prompt. Older Safari returns no promise.
  try { if (window.Notification?.permission === 'default') Notification.requestPermission()?.catch?.(() => { }); } catch { /* no prompt: the in-app notice still shows */ }
}

// The verdict lands while the player may be mid-form or mid-vote: then only the notices repaint.
function paintNotices() {
  if (!(S.modal || S.voteBusy || document.activeElement?.matches('input, textarea, select'))) { render(); return; }
  const box = root.querySelector('.fit-notices'); const html = fitNotices();
  if (box) box.outerHTML = html; else root.querySelector('#toast-region')?.insertAdjacentHTML('beforebegin', html);
}

async function runFitCheck(job) {
  job.status = 'checking'; job.message = ''; paintNotices();
  try {
    if (isDemo) {
      await new Promise((done) => setTimeout(done, 1800));
      job.demo = true; job.v = { status: 'pass', unlisted: [], pieces: job.labels.map((label) => ({ label, seen: true })) };
    } else job.v = (await api('/entries', { method: 'POST', form: job.form })).verification;
    job.status = 'entered';
  } catch (error) {
    if (error.status === 422 && error.data?.verification) { job.status = 'rejected'; job.v = error.data.verification; job.message = error.message; }
    else if (error.status === 503) job.status = 'busy';
    else { job.status = 'error'; job.message = error.message || 'That could not be saved.'; }
  }
  if (job.status === 'entered' && !isDemo) await refresh(true).catch(showError); // skipped while the player is busy; the next refresh catches up
  paintNotices();
  notifyFit(job);
}

const FIT_NOTE = {
  checking: (job) => ['Checking your fit…', `For ${job.title}. Keep playing: we'll tell you when it's done.`],
  entered: (job) => [job.v?.status === 'pass' ? 'Fit verified' : "You're in", `Your look is in ${job.title}.`],
  rejected: (job) => ['Fit not accepted', `${job.title}: see what didn't match.`],
  busy: () => ['Verification was busy', 'Nothing was saved. Try again in a minute.'],
  error: (job) => ['Not entered', job.message],
};

function notifyFit(job) {
  if (!document.hidden || window.Notification?.permission !== 'granted') return;
  const [title, body] = FIT_NOTE[job.status](job);
  try {
    const note = new Notification(`AURA · ${title}`, { body, tag: job.key, icon: '/favicon.svg' });
    note.onclick = () => { window.focus(); note.close(); if (job.status !== 'busy' && job.status !== 'error') openSheet('fit-result', null, job.key); };
  } catch { /* some mobile browsers only notify from a service worker; the in-app notice still shows */ }
}

function dismissFit(key, repaint = true) {
  const job = S.fitJobs.find((row) => row.key === key); if (!job || job.status === 'checking') return;
  URL.revokeObjectURL(job.photo); S.fitJobs = S.fitJobs.filter((row) => row !== job);
  if (repaint) render();
}

// One card per check, bottom right: a scan while it runs, then the verdict and what to do next.
function fitNotices() {
  if (!S.fitJobs.length) return '';
  const close = (job) => (job.status === 'checking' ? '' : `<button class="fit-notice-close" data-action="dismiss-fit" data-id="${e(job.key)}" aria-label="Dismiss">${I('Close', 15)}</button>`);
  const actions = (job) => ({
    entered: `<button class="link-button" data-modal="fit-result" data-id="${e(job.key)}">Report</button><button class="link-button" data-action="watch-challenge" data-id="${e(job.challengeId)}">Go to Battle</button>`,
    rejected: `<button class="link-button" data-modal="fit-result" data-id="${e(job.key)}">See why</button>`,
    busy: `<button class="link-button" data-action="fit-retry" data-id="${e(job.key)}">Try again</button>`,
  }[job.status] || '');
  return `<div class="fit-notices" role="status" aria-live="polite">${S.fitJobs.map((job) => { const [title, line] = FIT_NOTE[job.status](job); return `<article class="fit-notice is-${job.status}" id="${e(job.key)}"><span class="fit-notice-shot"><img src="${e(job.photo)}" alt="">${job.status === 'checking' ? '<i class="scan-line" aria-hidden="true"></i>' : ''}</span><div class="fit-notice-copy"><strong>${e(title)}</strong><small>${e(line)}</small><span class="fit-notice-actions">${actions(job)}</span></div>${close(job)}</article>`; }).join('')}</div>`;
}

function saveAiTidy(event) {
  event.preventDefault();
  const form = new FormData(event.target); const provider = String(form.get('provider')); const key = String(form.get('key') || '').trim();
  if (!AI_PROVIDERS[provider] || !key) { toast('Paste your API key first.'); return; }
  if (!saveAiKey(provider, key)) { toast("This browser won't keep the key (private mode?)."); return; }
  aiTidyOff = false; dismissSheet(); toast(`AI tidy photos are on with ${AI_PROVIDERS[provider]}. New pieces get one.`);
}

// Today's fit: a mirror photo keeps the streak and joins the profile gallery. The preview fakes it locally.
async function postMirror(event) {
  event.preventDefault();
  const formNode = event.target; const file = formNode.querySelector('[name=worn_photo]')?.files?.[0];
  if (!file) { toast('Add a mirror photo of today’s outfit.'); return; }
  const kept = S.store.mirrorToday; const before = S.store.streak || 0;
  if (isDemo) {
    const date = new Date().toISOString().slice(0, 10); const photo = { id: `demo-${Date.now()}`, date, image: URL.createObjectURL(file) };
    const streak = kept ? before : before + 1; const reward = 5 * Math.min(Math.max(streak, 1), 7);
    let store = { ...S.store, mirrors: [photo, ...(S.store.mirrors || [])], mirrorToday: true, streak, weekActivity: kept ? S.store.weekActivity : [...(S.store.weekActivity || []), photo] };
    if (!kept) { store = demoGrant(store, 'streak', reward, `streak:${date}`); store.today = { ...store.today, streakPaid: true, streakReward: reward }; }
    S.store = store; dismissSheet(); render(); if (!kept) rewardToast(`+${reward} AURA · Day ${streak}`);
    return;
  }
  await submitting(formNode, async () => {
    const form = new FormData(); form.set('photo', file, file.name || 'mirror.jpg');
    const made = await api('/mirror', { method: 'POST', form });
    dismissSheet(); await refresh();
    if (!kept) rewardToast(`Day ${Number(made?.streak) || before + 1}`);
  });
}

async function updateProfile(event) {
  event.preventDefault(); if (!liveOnly()) return;
  const formNode = event.target;
  await submitting(formNode, async () => {
    await api('/profile', { method: 'POST', form: withoutEmptyFiles(new FormData(formNode)) });
    dismissSheet(); await refresh(); toast('Profile saved.');
  });
}

// The comment on a real pick: the chosen tags and a few words. The next duel deals in while it
// sends; if it fails, the comment comes back so nothing typed is lost.
async function sendVoteComment(event) {
  event.preventDefault();
  const pick = S.commentPick; if (!pick) return;
  const body = String(new FormData(event.target).get('comment') || '').trim();
  if (!body && !pick.tags.length) { root.querySelector('#vote-comment')?.focus(); return; }
  S.commentPick = null; S.dealIn = true;
  const last = S.lastPick?.voteId === pick.voteId ? S.lastPick : null;
  if (last) { last.noted = true; last.tags = pick.tags; }
  if (isDemo) { S.store = demoGrant(S.store, 'critique', 1, `critique:${pick.voteId}`); render(); rewardToast('+1 AURA · Critique'); return; }
  render();
  try { await api('/critiques', { method: 'POST', json: { vote_id: pick.voteId, tags: pick.tags, body: body || null } }); }
  catch (error) {
    if (last) last.noted = false;
    if (!S.commentPick && S.lastPick?.voteId === pick.voteId) S.commentPick = { ...pick, body }; // no newer vote: offer it again
    render(); toast(error.message); return;
  }
  refresh(true); // skipped while a vote is in flight; that vote's own refresh picks the reward up
}

// Keyboard voters land on the first reason; the text box isn't focused, so a phone keyboard doesn't pop up.
const focusComment = () => { if (S.commentPick && !S.modal) root.querySelector('[data-action="comment-tag"]')?.focus({ preventScroll: true }); };

// What the pick did: the crowd split and the combo. A pick on a real look then asks why;
// critiques go on a player's entry, so practice looks don't take them.
function notePick(voteId, winner, split) {
  if (split?.verdict === 'with') S.combo += 1; else if (split?.verdict === 'against') S.combo = 0;
  S.lastPick = { voteId, name: winner.name, split: split || null, noted: false, tags: [] };
  S.commentPick = winner.practice ? null : { voteId, winner, tags: [], body: '' };
}

// Where earned AURA lands: the sidebar ring on desktop, the level pip by the avatar on phones.
function auraTarget() {
  const ring = root.querySelector('.meter-ring'); const box = ring?.getBoundingClientRect();
  return box && box.width && box.right > 0 && box.left < window.innerWidth ? ring : root.querySelector('.level-pip');
}

// Optimistic: the card goes at once and the request runs behind it; a failure puts it back.
async function removeItem(id) {
  const item = S.store.wardrobe.find((row) => row.id === id); if (!item || removing.has(id)) return;
  removing.add(id); S.store = withoutRemoving(S.store); render(); toast(`Removed ${item.name}.`);
  if (isDemo) { removing.delete(id); return; }
  try { await api(`/items/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  catch (error) { if (error.status !== 404) { toast(`${item.name} could not be removed: ${error.message}`); removing.delete(id); S.store = { ...S.store, wardrobe: [...S.store.wardrobe, item] }; render(); refresh().catch(showError); return; } }
  removing.delete(id);
  if (!removing.size) refresh(true).catch(showError); // looks counts and outfits catch up quietly
}


// Erasing a saved look hides it (a soft delete on the server), so its clash entries stay.
// Optimistic like removeItem: the sheet closes and the card goes at once; a failure puts it back.
async function eraseOutfit(id) {
  const outfit = (S.store.outfits || []).find((row) => row.id === id); if (!outfit || erasing.has(id)) return;
  const name = outfit.name || 'Untitled look';
  const worn = (store, step) => store.wardrobe.map((item) => (outfit.pieces || []).includes(item.id) ? { ...item, count: Math.max(0, (item.count || 0) + step) } : item);
  erasing.add(id); S.eraseOutfit = '';
  S.store = { ...withoutRemoving(S.store), wardrobe: worn(S.store, -1) };
  closeSheet(); toast(`Erased ${name}.`);
  if (isDemo) { erasing.delete(id); return; }
  try { await api(`/outfits/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  catch (error) {
    if (error.status !== 404) {
      erasing.delete(id); toast(`${name} could not be erased: ${error.message}`);
      S.store = { ...S.store, outfits: [...S.store.outfits, outfit].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)), wardrobe: worn(S.store, 1) };
      render(); refresh().catch(showError); return;
    }
  }
  erasing.delete(id);
  if (!erasing.size && !removing.size) refresh(true).catch(showError);
}

// The vote lands in three beats: the chosen card is stamped and lifts while the
// other falls back (CSS on [data-result]), sparks fly off the winner, then the
// next pair is dealt in. The request runs during the stamp, so it adds no wait.
async function castVote(direction) {
  // A second vote during the crown beat fast-forwards it, so the animation never holds the player up.
  if (S.voteBusy) { S.beat?.skip(); return; }
  if (S.tutorialPick || S.commentPick) return; // the last pick's comment (or Skip) comes first
  const pair = getMatchup(); if (!pair) { toast('No open matchups yet. Join a challenge in Explore.'); return; }
  S.voteBusy = true;
  const side = direction < 0 ? 'left' : 'right';
  const winner = direction < 0 ? pair.left : pair.right;
  const loser = direction < 0 ? pair.right : pair.left;
  const stage = root.querySelector('.duel-stage');
  root.querySelector(direction < 0 ? '.vote-no' : '.vote-yes')?.classList.add('is-firing');
  if (stage) { stage.dataset.result = side; stage.dataset.drag = side; }
  const origin = stage?.querySelector(side === 'left' ? '.duel-card-back' : '.duel-card-front')?.getBoundingClientRect();
  S.beat = crownBeat(stage, side);
  const stamp = S.beat.done;

  // The tutorial clash is judged here only: the pick lands, then the comment box.
  if (pair.tutorial) {
    await stamp;
    S.voteBusy = false; S.tutorialPick = { round: pair.round, winner }; S.lastPick = null;
    render(); root.querySelector('#tutorial-comment')?.focus({ preventScroll: true });
    return;
  }

  if (isDemo) {
    const voteId = `demo-vote-${Date.now()}`;
    const votes = (S.store.tasteMatch?.votes || 0) + (pair.practice ? 0 : 1);
    if (pair.practice) S.store = { ...S.store, practiceVotes: [...(S.store.practiceVotes || []), pair.pairKey] };
    else S.store = {
      ...S.store,
      votes: [...S.store.votes, pair.pairKey],
      tasteMatch: { ...S.store.tasteMatch, votes, unlocked: votes >= 20 },
      voteHistory: [{ id: voteId, winnerId: winner.id, winner: winner.name, loser: loser.name, winnerPieces: winner.pieces, loserPieces: loser.pieces, date: Date.now(), visibleUntil: Date.now() + 604800000, feedback: null }, ...S.store.voteHistory],
    };
    const prevAura = S.store.auraPoints; const prevLevel = S.store.level?.level;
    const prevRefs = new Set((S.store.recentRewards || []).map((reward) => reward.ref));
    S.store = demoGrant(S.store, 'vote', 2, voteId);
    S.store = demoGrant(S.store, 'starter', 10, 'starter:vote');
    if (votes === 20 && !pair.practice) S.store = demoGrant(S.store, 'taste', 25, 'taste');
    const note = S.store.auraPoints > prevAura ? celebrate(S.store.auraPoints - prevAura, prevLevel, prevRefs) : '';
    if (votes === 20 && !pair.practice && S.modal !== 'reward') S.modal = 'taste';
    await stamp;
    S.voteBusy = false; S.sessionPicks += 1; S.dealIn = true;
    notePick(voteId, winner, demoSplit(forecast(winner.elo, loser.elo), S.sessionPicks));
    render(); focusComment();
    if (S.store.auraPoints > prevAura) flyAura(origin, auraTarget());
    if (note) rewardToast(note);
    return;
  }
  let vote; let split;
  try { [{ vote, split }] = await Promise.all([api(pair.practice ? '/practice-votes' : '/votes', { method: 'POST', json: { left: pair.left.id, right: pair.right.id, winner: winner.id } }), stamp]); }
  catch (error) {
    S.voteBusy = false;
    S.beat?.undo();
    if (stage?.isConnected) { delete stage.dataset.result; stage.dataset.drag = 'none'; stage.style.removeProperty('--drag-x'); stage.style.removeProperty('--drag-n'); }
    toast(error.message); return;
  }
  S.voteBusy = false; S.sessionPicks += 1; S.dealIn = true;
  notePick(vote.id, winner, split);
  const before = S.store.auraPoints;
  // The pair is judged whatever happens next, so a failed or skipped reload can't offer it again.
  const judged = pair.practice ? 'practiceVotes' : 'votes';
  S.store = { ...S.store, [judged]: [...(S.store[judged] || []), pair.pairKey] };
  await refresh().catch(showError);
  if (root.querySelector('.duel-stage[data-result]')) render();
  focusComment();
  if (S.store.auraPoints > before) flyAura(origin, auraTarget());
}

// Drag toward the look you prefer: past 110px (or a quick flick) it counts as a vote.
root.addEventListener('pointerdown', (event) => {
  const stage = event.target.closest('.duel-stage');
  if (!stage || stage.classList.contains('waiting') || S.voteBusy || !event.target.closest('.duel-card') || event.target.closest('button')) return;
  S.touch = { x: event.clientX, y: event.clientY, time: performance.now(), stage, card: event.target.closest('.duel-card') };
  stage.setPointerCapture(event.pointerId); stage.classList.add('is-dragging');
});
root.addEventListener('pointermove', (event) => {
  if (!S.touch) return; const { stage } = S.touch; S.drag = event.clientX - S.touch.x;
  stage.style.setProperty('--drag-x', `${S.drag}px`);
  stage.style.setProperty('--drag-n', S.drag.toFixed(1));
  stage.style.setProperty('--drag-p', Math.min(1, Math.abs(S.drag) / 110).toFixed(3));
  stage.dataset.drag = Math.abs(S.drag) < 6 ? 'none' : S.drag > 0 ? 'right' : 'left';
});
const finishSwipe = (event) => {
  if (!S.touch) return; const { stage, card } = S.touch;
  const dx = event.clientX - S.touch.x; const duration = performance.now() - S.touch.time; const flick = Math.abs(dx) > 55 && duration < 190;
  S.touch = null; S.drag = 0; stage.classList.remove('is-dragging');
  if (Math.abs(dx) > 110 || flick) { castVote(dx < 0 ? -1 : 1); return; }
  if (Math.abs(dx) < 8 && doubleTap(card)) return;
  stage.dataset.drag = 'none'; stage.style.removeProperty('--drag-x'); stage.style.removeProperty('--drag-p');
};
// Two taps on the same card within 320ms pick it (works for mouse and touch alike, unlike dblclick on phones).
let lastTap = null;
function doubleTap(card) {
  if (!card) { lastTap = null; return false; }
  const now = performance.now();
  if (lastTap && lastTap.card === card && now - lastTap.time < 320) { lastTap = null; castVote(card.dataset.side === 'back' ? -1 : 1); return true; }
  lastTap = { card, time: now }; return false;
}
root.addEventListener('pointerup', finishSwipe); root.addEventListener('pointercancel', finishSwipe);

window.addEventListener('keydown', (event) => {
  if (S.view !== 'Battle' || S.modal || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target.matches('input,textarea,select')) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); castVote(-1); }
  if (event.key === 'ArrowRight') { event.preventDefault(); castVote(1); }
});

function renderQr() {
  const box = root.querySelector('#aura-qr'); if (!box || box.dataset.done) return; box.dataset.done = '1';
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (isLocal) { box.innerHTML = '<span class="qr-not-live">LINK<br>AFTER<br>DEPLOY</span>'; return; }
  QRCode.toDataURL(location.origin, { margin: 0, width: 96, color: { dark: '#171211', light: '#f8eee9' } }).then((src) => { if (box.isConnected) box.innerHTML = `<img alt="QR code to open AURA Fit &amp; Clash" src="${src}">`; }).catch(() => { });
}

function rewardToast(message) {
  const region = root.querySelector('#toast-region'); if (!region) return;
  region.innerHTML = `<div class="toast reward-toast" role="status">${sparkle()}<span>${e(message)}</span><i class="toast-timer" aria-hidden="true"></i></div>`;
  setTimeout(() => { if (region.isConnected) region.innerHTML = ''; }, 3000);
}

// A toast fired as a sheet closes can lose its region to the closing render, so afterRender puts it back.
let liveToast = null;
function toast(message) {
  const region = root.querySelector('#toast-region'); if (!region) return;
  const shown = { html: `<div class="toast" role="status">${I('Check', 17)}${e(message)}<i class="toast-timer" aria-hidden="true"></i></div>` };
  liveToast = shown; region.innerHTML = shown.html;
  setTimeout(() => { if (liveToast !== shown) return; liveToast = null; const now = root.querySelector('#toast-region'); if (now) now.innerHTML = ''; }, 3000);
}
function keepToast() {
  const region = root.querySelector('#toast-region');
  if (liveToast && region && !region.childNodes.length) region.innerHTML = liveToast.html;
}
async function shareChallenge(id) {
  const url = new URL(SHOW_LANDING ? '/about?c=' + encodeURIComponent(id) : '/', location.origin).href;
  const title = (S.store.challenges || []).find((challenge) => challenge.id === id)?.title || 'A duel on AURA';
  if (navigator.share) {
    try { await navigator.share({ title, url }); return; } catch (error) { if (error?.name === 'AbortError') return; } // refused (e.g. desktop): copy instead
  }
  try { await navigator.clipboard.writeText(url); toast('Link copied. Send it to a friend.'); } catch { toast(`Share this link: ${url}`); }
}
function showError(error) { sessionLost(error).then((lost) => { if (!lost) toast(error?.message || 'Something went wrong.'); }); }


// Eased tween from `from` to `to`; calls paint(value) each frame. Reduced
// motion jumps straight to the end value.
function tween(from, to, duration, paint) {
  if (reduced() || from === to) { paint(to); return; }
  const start = performance.now();
  const step = (now) => {
    const progress = Math.max(0, Math.min(1, (now - start) / duration));
    paint(from + (to - from) * (1 - Math.pow(1 - progress, 4)));
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// The sidebar streak: a four-point star that opens Today's fit. It sleeps at 0, dims its centre while today
// is still to post, glows once today is kept, and turns gold on milestone days.
const STAR_PATH = 'M50 2C53.5 40 64 54 98 60C64 66 53.5 80 50 118C46.5 80 36 66 2 60C36 54 46.5 40 50 2Z';
const starMilestone = (n) => n === 7 || n === 30 || (n >= 100 && n % 100 === 0);
function streakStar(streak, today) {
  const state = !streak ? 'sleep' : today ? 'kept' : 'waiting';
  const label = { sleep: 'Start a streak: post today’s fit', waiting: `${streak} day streak. Post today’s fit to keep it`, kept: `${streak} day streak. Today’s fit posted` }[state];
  return `<button type="button" class="streak-orbit is-${state}${streak && starMilestone(streak) ? ' is-milestone' : ''}" data-modal="daily-fit" aria-label="${label}"><span class="streak-star" aria-hidden="true"><svg viewBox="0 0 100 120"><defs><radialGradient id="streak-fill" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#2c1a1e"/><stop offset="1" stop-color="#130c0d"/></radialGradient></defs><path class="star-body" d="${STAR_PATH}"/><path class="star-inner" d="${STAR_PATH}" transform="translate(50 60) scale(.84) translate(-50 -60)"/><path class="star-shine" d="${STAR_PATH}" pathLength="100"/></svg><strong data-count="${streak}">${streak}</strong><i class="twinkle t1">${sparkle()}</i><i class="twinkle t2">${sparkle()}</i></span><small aria-hidden="true">Day Streak</small></button>`;
}

// One short play of the star (shine twice round the outline, each sparkle twinkles twice, the glow swells once),
// then it rests. Runs on first paint, on hover or focus, and with a settling pop when the streak goes up.
let starPlaying = false;
function playStar({ pop = false } = {}) {
  const orbit = root.querySelector('.streak-orbit');
  if (!orbit || starPlaying || reduced()) return;
  const svg = orbit.querySelector('svg');
  const rest = getComputedStyle(svg).filter;
  const glow = rest === 'none' ? '' : `${rest} `;
  const anims = [
    orbit.querySelector('.star-shine').animate([{ strokeDashoffset: 0, opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .85 }, { strokeDashoffset: -100, opacity: 0 }], { duration: 1800, iterations: 2, easing: 'cubic-bezier(.45, 0, .55, 1)' }),
    svg.animate([{ filter: rest }, { filter: `${glow}brightness(1.5)`, offset: .45 }, { filter: rest }], { duration: 1600, easing: 'ease-in-out' }),
    ...[...orbit.querySelectorAll('.twinkle')].map((spark, index) => {
      const still = getComputedStyle(spark).opacity;
      return spark.animate([{ transform: 'scale(1) rotate(0deg)', opacity: still }, { transform: 'scale(.4) rotate(36deg)', opacity: .2, offset: .4 }, { transform: 'scale(1) rotate(90deg)', opacity: 1, offset: .8 }, { transform: 'scale(1) rotate(90deg)', opacity: still }], { duration: 1200, iterations: 2, delay: index * 600, easing: 'ease-in-out' });
    }),
  ];
  // no overshoot: only the crown overshoots (DESIGN.md)
  if (pop) anims.push(orbit.querySelector('.streak-star').animate([{ transform: 'scale(.94)', filter: 'brightness(1.5)' }, { transform: 'scale(1)', filter: 'brightness(1)' }], { duration: 600, easing: 'cubic-bezier(.22, 1, .36, 1)' }));
  starPlaying = true;
  Promise.all(anims.map((anim) => anim.finished.catch(() => {}))).then(() => { starPlaying = false; });
}
const starHover = (event) => { const orbit = event.target.closest?.('.streak-orbit'); if (orbit && !orbit.contains(event.relatedTarget)) playStar(); };
document.addEventListener('pointerover', starHover);
document.addEventListener('focusin', starHover);

// The sidebar AURA ring fills whenever the value changes; totals count up on first paint.
function animateDashboard() {
  const streak = Number(S.store.streak || 0);
  if (root.querySelector('.streak-orbit')) {
    if (S.streakShown == null) playStar();
    else if (streak > S.streakShown) playStar({ pop: true });
    S.streakShown = streak;
  }
  const ring = root.querySelector('.meter-ring');
  const aura = Number(ring?.dataset.aura || 0);
  const level = Number(ring?.dataset.level || 1);
  if (ring && (S.auraShown !== aura || S.levelShown !== level)) {
    // after a level-up the ring empties and refills from zero
    const from = S.levelShown != null && level > S.levelShown ? 0 : S.auraShown ?? 0;
    S.auraShown = aura; S.levelShown = level;
    if (from !== aura && S.countersShown) ring.classList.add('is-rising');
    tween(from, aura, 1100, (value) => ring.style.setProperty('--aura-pct', value.toFixed(1)));
  }
  if (S.countersShown) return;
  S.countersShown = true;
  root.querySelectorAll('[data-count]').forEach((el) => {
    const target = Number(el.dataset.count || 0);
    tween(0, target, 1000, (value) => { el.textContent = String(Math.round(value)); });
  });
}

document.addEventListener('click', (event) => {
  if (!S.mobileOpen) return;
  if (event.target.closest('.sidebar') || event.target.closest('[data-action="mobile-nav"]')) return;
  S.mobileOpen = false;
  render();
});

window.addEventListener('keydown', (event) => {
  if (S.modal) trapTab(event, root.querySelector('[role="dialog"]'));
  if (event.key !== 'Escape' || S.modal === 'welcome') return; // the welcome has no way out but in
  if (S.modal) closeSheet();
  else if (S.mobileOpen) { S.mobileOpen = false; render(); root.querySelector('[data-action="mobile-nav"]')?.focus(); }
});

// Press and hold a profile stat card to read what it means; a mouse gets it on hover (profile.css).
let hintTimer = 0;
root.addEventListener('pointerdown', (event) => {
  const card = event.target.closest?.('.stat-card[data-hint]');
  if (!card || event.pointerType === 'mouse') return;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => card.classList.add('is-hinting'), 350);
});
const endHint = () => {
  clearTimeout(hintTimer);
  root.querySelectorAll('.stat-card.is-hinting').forEach((card) => setTimeout(() => card.classList.remove('is-hinting'), 1500));
};
root.addEventListener('pointerup', endHint);
root.addEventListener('pointercancel', endHint);
root.addEventListener('contextmenu', (event) => { if (event.target.closest?.('.stat-card[data-hint]')) event.preventDefault(); });

pointerEffects(root);
touchTilt(root);

boot().catch((error) => { root.innerHTML = `<div class="auth-loading"><span class="loading-mark">AURA</span><span>${e(error.message || 'Could not open AURA.')}</span></div>`; });
