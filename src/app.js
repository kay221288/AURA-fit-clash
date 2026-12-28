import { Idiomorph } from 'idiomorph';
import { readLocation, urlFor } from './lib/router.js';
import { enterDialog, leaveDialog, trapTab } from './lib/a11y.js';
import { hideVeil, showVeil } from './lib/coachVeil.js';
import { CLASH_ROUNDS, HOWTO_TUTORIALS, activeMicroGuide, advanceReplayGuide, advanceTutorialAct, coachDialogue, coachDock, coachPlan, completeTutorialAct, currentStep, duelStep, duelTutorialOn, readDuelTutorial, readTutorial, readTutorialActs, saveDuelTutorial, saveTutorial, saveTutorialActs, startReplayGuide, stopReplayGuide, tutorialOn } from './views/tutorial.js';
import { animateModalExit, animateRackRemove, animateVerifyEnter, animateVerifyExit, animateVerifyOverlayExit, animateWardrobeLeave, animateWardrobeReturn, captureVerifyOrigin, captureWardrobeOrigin, crownBeat, develop, flip, fly, flyAura, flyToHanger, forecast, pointerEffects, reduced, touchTilt, warmGsap } from './lib/motion.js';
import { hasSupabaseConfig, supabase } from './lib/supabase.js';
import { api, apiBlob, apiBlobMeta, loadAuraState, setSession, subscribeToAura } from './lib/api.js';
import { demoGrant, demoSplit, demoStore, isDemo } from './lib/demoStore.js';
import { alreadyHere, arrive, dayAction, openDressMe, sendAway, shuffleDressLook, toggleDressLock, wearLine } from './lib/closetDay.js';
import { menuAudio, nextMusic, playMenuVoice, prevMusic, stopMusic, toggleMusic } from './lib/closetMenu.js';
import { lookGreeting } from './lib/closetLooks.js';
import { VOICE_REPLY, initVoiceCommands, pickStyledLook, showPill, toggleVoiceListening, voiceSupported } from './lib/closetVoiceCmd.js';
import { getDemoWeather, isWeatherFresh, loadWardrobeWeather, matchWardrobeWeather, playWeatherAudio, primeWeatherAudio, stopWeatherAudio, toggleWeatherMute } from './lib/wardrobeWeather.js';
import { syncWardrobeIdle } from './lib/wardrobeIdle.js';
import { keptToday, playStamp, sealArt, sealFace } from './lib/seal.js';
import { coachLesson } from './lib/coachGuide.js';
import { EXPRESSIONS, closet2dTag } from './lib/closet2d.js';
import { speakLineAndWait, toggleMute } from './lib/closetVoice.js';
import { initSfx, playSfx } from './lib/sfx.js';
import './styles.css';
import './motion.css';
import './explore.css';
import './profile.css';
import './media.css';
import './arena.css';
import './battle.css';
import './game.css';
import './school.css';
import './calibration.css';
import './closet.css';
import './room.css';
import './phone.css';
import './clash.css';
import './moments.css';
import './auth.css';
import './verify.css';
import './leaderboard.css';
import './coins.css';
import { verifyPage, verifyPicker, verifyRack, verifySubmitHtml } from './views/verify.js';
import { authContractView, authFormView, authGateView, authLoreView, nextAuthClosetLine, showAuthClosetLine } from './views/auth.js';
import { attachSignaturePad } from './lib/signaturePad.js';
import { startLoreSequence, stopLore, unmuteLore } from './lib/lorePlayer.js';
import CLOSET_LINES from './lib/closetLines.json';
import { roomLayer, section, slideTo } from './views/room.js';
import { initSwing, syncRailFocus } from './lib/swing.js';
import { heroPhoto, heroPhotoAvif } from './lib/media.js';
import { CATEGORIES, MAX_PHOTOS, NOT_A_PHOTO, fillQueue, queuedForms, releasePiece, resetQueue, withRetry } from './lib/pieceQueue.js';
import { coinState } from './views/coins.js';
import { NAV_LABELS, S, TAB_FEATURE, closetOpen, enterOpen, featureOpen, viewOpen, views } from './state.js';
import { clearShot, isPhoneCamera, openMirror, saveMirrorShot, setMirrorShot, snapMirror, syncMirror } from './lib/liveMirror.js';
import { e, I, sparkle, avatar, levelOf, atTop } from './lib/ui.js';
import { wardrobePage, wardrobeFloatingCloset } from './views/wardrobe.js';
import { countdown } from './views/challenges.js';
import { battlePage, clashHubButton, getMatchup } from './views/battle.js';
import { leaderboardPage, historyPage } from './views/ranked.js';
import { profilePage } from './views/profile.js';
import { learnPage } from './views/school.js';
import { closetCallButton, closetCallPopover, closetCalled, rackReady } from './views/closet.js';
import { RACK_MAX, closetBot, demoScan, rackPieces } from './lib/closet.js';
import { initSchool, loadLessons, schoolAction, schoolInput, schoolKey } from './lib/school.js';
import { fitReport, renderModal } from './views/modals.js';
import { COPY, calibrationAction, calibrationKey, calibrationOpen, initCalibration, startCalibration } from './views/calibration.js';
import { getLang, hasStoredLang, initLang, isZh, setLang, t, tCount, tDynamic, tNavLabel, tText } from './lib/i18n.js';

const root = document.querySelector('#root');
// ?seed in demo mode previews a populated state without forcing the fresh-user auto-start.
const INITIAL_DEMO_SEED = isDemo && new URLSearchParams(location.search).has('seed');
const syncTutorialState = () => {
  if (!S.user || S.tutorialFor === S.user.id) return;
  S.tutorial = readTutorial();
  S.tutorialActs = readTutorialActs();
  S.duelTutorial = readDuelTutorial();
  S.duelOffered = false;
  S.tutorialFor = S.user.id;
};
// Pages without a tab of their own light the tab they belong to.
const TAB_OF = { Leaderboard: 'Battle', 'Vote History': 'Profile' };
const isActiveView = (label) => S.view === label || TAB_OF[S.view] === label;
// Phones get the bottom bar only (no sidebar); the streak star sits in its middle. One star in the DOM at a time.
const PHONE = window.matchMedia('(max-width: 920px)');
const isPhone = () => PHONE.matches;
PHONE.addEventListener('change', () => { if (S.user && S.store) render(); });
const PORTRAIT_LOCK = window.matchMedia('(orientation: landscape) and (max-height: 520px) and (max-width: 960px)');
const syncPortraitLockAria = () => {
  const active = PORTRAIT_LOCK.matches && document.documentElement.dataset.loreLandscape !== '1';
  document.querySelector('.portrait-lock')?.setAttribute('aria-hidden', String(!active));
};
syncPortraitLockAria();
PORTRAIT_LOCK.addEventListener('change', syncPortraitLockAria);
window.addEventListener('lore-landscape-change', syncPortraitLockAria);
let refreshInFlight = false;
let realtimeTimer = null;
let realtimeDirty = false;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && realtimeDirty) {
    realtimeDirty = false;
    refresh(true).catch(() => { });
  }
});

const SIGNED_REFRESH_MARGIN_S = 300;
const SIGNED_FALLBACK_MAX_MS = 45 * 60 * 1000;
const signedSeenAt = new Map();
function signedUrlExpired(url) {
  const query = String(url || '').split('?')[1];
  if (!query) return false;
  const token = new URLSearchParams(query).get('token');
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length === 3) {
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const { exp } = JSON.parse(atob(pad));
      if (typeof exp === 'number') return Date.now() / 1000 >= exp - SIGNED_REFRESH_MARGIN_S;
    } catch { /* fall through to timestamp fallback */ }
  }
  const first = signedSeenAt.get(url);
  if (!first) {
    if (signedSeenAt.size > 1000) signedSeenAt.clear();
    signedSeenAt.set(url, Date.now());
    return false;
  }
  return Date.now() - first >= SIGNED_FALLBACK_MAX_MS;
}

const baseUrl = (url = '') => String(url || '').split('?')[0];
const reuseUrl = (nextUrl, prevUrl) => {
  if (nextUrl && prevUrl && baseUrl(nextUrl) === baseUrl(prevUrl) && !signedUrlExpired(prevUrl)) return prevUrl;
  if (nextUrl && nextUrl.includes('?token=')) {
    if (signedSeenAt.size > 1000) signedSeenAt.clear();
    signedSeenAt.set(nextUrl, Date.now());
  }
  return nextUrl;
};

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
const withoutRemoving = (store) => (removing.size ? {
  ...store,
  wardrobe: store.wardrobe.filter((item) => !removing.has(item.id)),
} : store);
async function refresh(isBackground = false, { paint: shouldPaint = true } = {}) {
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

    const prevSnapshot = isBackground && S.store ? JSON.stringify(S.store) : '';
    const prevAura = S.store?.auraPoints;
    const prevLevel = S.store?.level?.level;
    const prevRefs = new Set((S.store?.recentRewards || []).map((reward) => reward.ref));
    const wasOpen = S.store ? { closet: closetOpen(), entry: enterOpen() } : null; // null on first load: no unlock moment
    S.store = nextStore;
    S.justOpened = wasOpen ? unlockNote(wasOpen) : '';
    const justOpened = S.justOpened;
    if (S.saving?.length) { const ids = new Set(nextStore.wardrobe.map((item) => item.id)); const kept = []; for (const job of S.saving) { if (job.status === 'done' && ids.has(job.itemId)) { if (job.preview) URL.revokeObjectURL(job.preview); } else kept.push(job); } S.saving = kept; }
    let rewardNote = '';
    if (prevAura != null && data.auraPoints > prevAura) rewardNote = celebrate(data.auraPoints - prevAura, prevLevel, prevRefs);
    if (justOpened && S.modal !== 'reward') rewardNote = rewardNote ? `${rewardNote} · ${justOpened.note}` : justOpened.note; // a level-up says it in its sheet

    const win = unseenWin();
    if (win) { S.win = win; S.modal = 'win'; }

    if (shouldPaint && (!isBackground || JSON.stringify(S.store) !== prevSnapshot)) {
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

const REWARD_LABELS = { vote: 'Vote', critique: 'Critique', entry: 'Look entered', streak: 'Daily streak', taste: 'Vote', starter: 'Starter quest', win: 'Challenge won', legacy: 'AURA' };

// What the last refresh opened: the Wardrobe (level 1), clash entries (Chapter I), or both.
function unlockNote(was) {
  const entry = !was.entry && enterOpen(); const closet = !was.closet && closetOpen();
  if (!entry && !closet) return '';
  return { note: [closet && COPY.closetUnlocked, entry && COPY.entriesUnlocked].filter(Boolean).join(' · '), view: entry ? 'Battle' : 'Wardrobe' };
}

// Small gains get a toast; a level-up or a win gets the full reward sheet.
// Returns the toast text, shown after the next render.
function celebrate(gain, prevLevel, prevRefs) {
  const unlocked = S.justOpened; S.justOpened = ''; // said once, by this sheet or the toast
  const fresh = (S.store.recentRewards || []).filter((reward) => !prevRefs.has(reward.ref));
  const won = fresh.some((reward) => reward.kind === 'win');
  const level = S.store.level || { level: 1 };
  const levelUp = prevLevel != null && level.level > prevLevel;
  if (won || levelUp || unlocked?.view === 'Battle') { // finishing Chapter I gets the sheet too
    const sources = [...new Set(fresh.map((reward) => REWARD_LABELS[reward.kind] || 'AURA'))];
    S.reward = { from: levelUp ? 0 : S.auraShown ?? 0, to: S.store.aura || 0, gain, won, levelUp, level, sources, unlocked };
    S.modal = 'reward';
    playSfx('fanfare');
    return '';
  }
  const kinds = [...new Set(fresh.map((reward) => REWARD_LABELS[reward.kind] || 'AURA'))];
  return `+${gain} AURA${kinds.length ? ` · ${kinds.join(' · ')}` : ''}`;
}

function subscribe() {
  warmGsap();
  if (S.subscription && supabase) supabase.removeChannel(S.subscription);
  S.subscription = subscribeToAura(S.user?.id, (personal) => {
    if (document.hidden) { realtimeDirty = true; return; }
    clearTimeout(realtimeTimer);
    realtimeTimer = setTimeout(() => {
      if (document.hidden) { realtimeDirty = true; return; }
      refresh(true).catch(showError);
    }, personal ? 800 : 2500);
  });
  if (S.refreshTimer) clearInterval(S.refreshTimer);
  S.refreshTimer = setInterval(() => {
    if (!document.hidden) refresh(true).catch(() => { });
  }, 60000);
}

// The featured challenge's countdown ticks each second without a full render.
setInterval(() => { if (!document.hidden) root.querySelectorAll('[data-ends]').forEach((node) => { node.textContent = countdown(node.dataset.ends); }); }, 1000);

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

function maybePromptMic() {
  if (S.micPrompted || S.voiceListening || S.modal || S.lesson || S.exam || calibrationOpen() || !S.user || !S.store || !S.oathSigned) return;
  if (!voiceSupported()) return;
  syncTutorialState();
  // Never prompt before the clash tutorial is finished (including brand-new players whose tutorial hasn't started yet).
  if (!S.tutorial.mode && S.store.tutorial?.current) return;
  if (tutorialOn()) {
    const step = currentStep();
    if (step && ['lesson', 'piece', 'vote', 'enter'].includes(step.key)) return;
  }
  S.micPrompted = true;
  S.modal = 'mic-prompt';
}

function repaintCurrentScreen() {
  if (!S.user || !S.store) renderAuth();
  else if (!S.oathSigned) renderContract();
  else render();
}

function hydrateLangFromUser(user) {
  const metaLang = user?.user_metadata?.lang;
  if (!hasStoredLang() && (metaLang === 'en' || metaLang === 'zh-Hant')) {
    setLang(metaLang, { persist: false, onLessonReady: repaintCurrentScreen });
  }
}

function switchLanguage(code) {
  setLang(code, { persist: true, onLessonReady: repaintCurrentScreen });
  if (!isDemo && supabase && S.user) {
    supabase.auth.updateUser({ data: { lang: getLang() } }).catch(() => {});
  }
  repaintCurrentScreen();
}

async function boot() {
  initLang(repaintCurrentScreen);
  const bootNote = root?.querySelector('.auth-loading span:last-child');
  if (bootNote && isZh()) bootNote.textContent = t('shell.loadingWardrobe', 'Getting your wardrobe ready…');
  if (RECOVERING) { S.pendingSheet = 'new-password'; S.authStage = 'form'; }
  applyLocation();
  const authParam = new URLSearchParams(location.search).get('auth');
  const seedParam = new URLSearchParams(location.search).get('seed');
  const coinsParam = new URLSearchParams(location.search).get('coins');
  const preview = isDemo ? demoStore() : null; // reads ?seed before the URL is tidied
  if (authParam === 'login') { S.authMode = 'login'; S.authStage = 'form'; } // the landing page's Sign in link
  if (authParam === 'signup') { S.authMode = 'signup'; S.authStage = 'form'; }
  if (authParam === 'gate') { S.authStage = 'gate'; }
  history.replaceState(history.state, '', urlFor(S.view, S.modal, S.sheetId));
  if (isDemo) {
    S.store = preview;
    if (authParam === 'gate' || authParam === 'signup' || authParam === 'login') { S.user = null; S.oathSigned = false; renderAuth(); return; }
    S.user = { id: 'demo-user', created_at: '2025-01-05T00:00:00.000Z' };
    if (authParam === 'contract') { S.oathSigned = false; S.oathSealing = false; renderContract(); return; }
    S.oathSigned = true;
    const win = unseenWin();
    if (seedParam === 'levelup') {
      S.reward = { from: 0, to: 35, gain: 40, won: false, levelUp: true, level: { level: 2, rank: 'Curator', into: 60, cost: 800 }, sources: ['Lesson'], unlocked: null };
      S.modal = 'reward';
    } else if (win) { S.win = win; S.modal = 'win'; }
    else maybePromptMic();
    render(); return;
  }
  if (!hasSupabaseConfig) { renderAuth(); return; }
  const { data: { session } } = await supabase.auth.getSession();
  S.session = session || null;
  setSession(S.session);
  S.user = session?.user || null;
  hydrateLangFromUser(S.user);
  S.oathSigned = hasSignedOath(S.user);
  supabase.auth.onAuthStateChange((event, nextSession) => {
    const hadUser = Boolean(S.user);
    S.session = nextSession || null;
    setSession(S.session);
    S.user = nextSession?.user || null;
    hydrateLangFromUser(S.user);
    S.oathSigned = hasSignedOath(S.user);
    // Back from a reset email: signed in by the link, so ask for the new password once the app is up.
    if (event === 'PASSWORD_RECOVERY') S.pendingSheet = 'new-password';
    if (S.user && !hadUser) {
      if (S.view === 'Learn') loadLessons({ quiet: true });
      refresh(false, { paint: false }).then(() => { subscribe(); openPendingSheet(); maybePromptMic(); authTransition(() => render()); }).catch(showError);
    }
    else if (event === 'PASSWORD_RECOVERY') openPendingSheet();
    else if (!S.user && hadUser) { S.store = null; S.oathSigned = false; S.oathSealing = false; S.micPrompted = false; S.commentPick = null; S.lastPick = null; S.modal = ''; S.opener = null; shownModal = ''; S.authStage = 'form'; authTransition(() => renderAuth()); }
  });
  if (S.user) {
    const wakeNote = setTimeout(() => {
      const note = root.querySelector('.auth-loading span:last-child');
      if (note) note.textContent = 'Waking up the atelier…';
    }, 2500);
    if (S.view === 'Learn') loadLessons({ quiet: true });
    try { await refresh(false, { paint: false }); }
    catch (error) { clearTimeout(wakeNote); if (await sessionLost(error)) return; throw error; }
    clearTimeout(wakeNote);
    subscribe(); openPendingSheet(); maybePromptMic(); render();
    if (coinsParam === 'success') toast('Clean Fit coins added to your wallet.');
    else if (coinsParam === 'cancel') toast('Coin checkout canceled.');
  } else renderAuth();
}

// A saved sign-in the server no longer accepts (signed out elsewhere, expired, account erased):
// forget it on this device and show the sign-in page instead of a dead end.
async function sessionLost(error) {
  if (error?.status !== 401 || isDemo || !supabase) return false;
  S.session = null; setSession(null); S.user = null; S.store = null; S.modal = ''; S.opener = null; shownModal = ''; S.authStage = 'form';
  await supabase.auth.signOut({ scope: 'local' }).catch(() => { });
  renderAuth();
  return true;
}

// -- routing ------------------------------------------------------------------

// Sheets a person opens get a URL, so back closes them and refresh reopens them.
const URL_SHEETS = new Set(['add-item', 'new-challenge', 'enter-challenge', 'edit-profile', 'piece', 'look', 'challenge', 'coin-shop']);
// Detail sheets grow out of the card that opened them (a shared-element View Transition).
const growSource = (kind, id) => (kind && id ? root.querySelector(`#${kind}-${CSS.escape(id)} [data-grow]`) : null);

// Each page with chips starts on its "all" chip.
const DEFAULT_FILTER = { Wardrobe: 'All pieces', Profile: 'My looks' };

function applyLocation() {
  const where = readLocation();
  if (where.view !== S.view && DEFAULT_FILTER[where.view]) S.filter = DEFAULT_FILTER[where.view];
  S.view = where.view;
  S.modal = S.modal === 'calibrate' ? 'calibrate' : URL_SHEETS.has(where.sheet) ? where.sheet : ''; // Back doesn't leave the quiz
  S.sheetId = S.modal ? where.id : '';
  if (S.modal === 'enter-challenge') S.challengeId = where.id;
  S.sheetPushed = Boolean(history.state?.sheet);
  if (S.modal !== 'add-item') S.addFor = false;
}

// Page changes cross-fade with a View Transition; the header and tab bar keep their own names, so they stay still.
// kind "page" fades the content up; kind "grow" leaves the page still and morphs one named element.
function transition(update, kind = 'page') {
  if (!document.startViewTransition || reduced()) { update(); return Promise.resolve(); }
  // a move to another section of the wall slides it; anything within one section cross-fades
  const slide = kind === 'page' ? slideTo(root.querySelector('.app-shell')?.dataset.section) : '';
  if (slide) kind = `slide-${slide}`;
  document.documentElement.dataset.vt = kind;
  const vt = document.startViewTransition(update);
  vt.ready.catch(() => { }); // a newer transition skipped this one: nothing to do
  vt.finished.finally(() => {
    if (document.documentElement.dataset.vt === kind) delete document.documentElement.dataset.vt;
    root.querySelectorAll('[style*="view-transition-name"]').forEach((node) => { node.style.viewTransitionName = ''; });
  });
  return vt.updateCallbackDone;
}

// Soft crossfade between Sanctum auth stages (gate, lore, sign-in, oath contract, entering room).
function authTransition(update) {
  if (!document.startViewTransition || reduced()) { update(); return Promise.resolve(); }
  document.documentElement.dataset.vt = 'auth';
  const vt = document.startViewTransition(update);
  vt.ready.catch(() => { });
  vt.finished.finally(() => {
    if (document.documentElement.dataset.vt === 'auth') delete document.documentElement.dataset.vt;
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
  const asked = ['Explore', 'Challenges'].includes(view) ? 'Battle' : view; // the Explore page is gone; its clashes sit beside the mirror
  if (!viewOpen(asked)) { toast(COPY.lockToast); return Promise.resolve(); } // a locked page never opens
  const next = asked;
  const changed = next !== S.view;
  if (changed) {
    S.wardrobeQuery = '';
  }
  if (changed && S.view === 'Learn') { S.lesson = null; S.exam = null; }
  S.view = next;
  if (DEFAULT_FILTER[next]) S.filter = DEFAULT_FILTER[next];
  S.modal = ''; S.sheetPushed = false;
  if (!keepQuery) S.query = '';
  const url = urlFor(next);
  if (location.pathname + location.search !== url) history.pushState(null, '', url);
  if (!changed) { render(); window.scrollTo({ top: 0, behavior: 'smooth' }); return Promise.resolve(); }
  return transition(() => { window.scrollTo(0, 0); render(); });
}

let verifyOrigin = null;
let verifyTransitioning = false;
let modalClosing = false;

function openSheet(name, trigger, id = '') {
  // Below level 1 the Wardrobe is locked and a streak star leads to a lesson; entering waits for Chapter I.
  if (name === 'daily-fit' && !closetOpen()) { go('Learn'); return; }
  if (name === 'add-item' && !closetOpen()) { toast(COPY.lockToast); return; }
  if (name === 'enter-challenge' && !enterOpen()) { openSheet('locked-entry', trigger); return; }
  if (name === 'enter-challenge' && verifyTransitioning) return;
  S.opener = trigger;
  if (name === 'enter-challenge') {
    const fromWardrobe = S.view === 'Wardrobe' && !S.modal;
    const origin = fromWardrobe ? captureWardrobeOrigin(root) : null;
    S.view = 'Wardrobe';
    if (S.rackFor !== id) { S.rack = []; S.rackFor = id; }
    S.rackQuery = ''; S.rackCat = 'All pieces'; S.closetScan = null; S.challengeId = id; S.verifyDiary = false; S.verifyPickOpen = false; S.verifyWardrobeOpen = false;
    if (URL_SHEETS.has(name)) {
    if (S.sheetPushed) history.replaceState({ sheet: true }, '', urlFor(S.view, name, id));
    else { history.pushState({ sheet: true }, '', urlFor(S.view, name, id)); S.sheetPushed = true; }
  }
    const finishEnter = () => {
      verifyTransitioning = false;
      S.modal = name; S.sheetId = id;
      render();
      animateVerifyEnter(root, origin);
    };
    if (fromWardrobe && !reduced()) {
      verifyTransitioning = true;
      animateWardrobeLeave(root).then(finishEnter, finishEnter);
    } else {
      finishEnter();
    }
    return;
  }
  if (name === 'add-item') { S.addQueue = false; S.addFor = false; }
  if (name === 'coin-shop') completeTutorialAct('coins');
  if (name === 'edit-profile') completeTutorialAct('profile');
  if (name === 'daily-fit' && tutorialOn() && !S.tutorial.star) saveTutorial({ ...S.tutorial, star: true }); // the tutorial's last step
  if (URL_SHEETS.has(name)) {
    if (S.sheetPushed) history.replaceState({ sheet: true }, '', urlFor(S.view, name, id));
    else { history.pushState({ sheet: true }, '', urlFor(S.view, name, id)); S.sheetPushed = true; }
  }
  grow(growSource(name, id), () => { S.modal = name; S.sheetId = id; render(); });
}

// Open Verify Fit with pre-chosen outfit pieces (from Dress me, Color critic, or Weather) ready to save to Style Diary or a Clash.
function openVerifyWithPieces(itemIds, trigger) {
  if (!closetOpen()) { toast(COPY.lockToast); return; }
  if (verifyTransitioning) return;
  const wardrobe = S.store?.wardrobe || [];
  const valid = new Set(wardrobe.map((item) => item.id));
  const cleanIds = [];
  for (const rawId of itemIds || []) {
    if (valid.has(rawId) && !cleanIds.includes(rawId)) cleanIds.push(rawId);
    if (cleanIds.length >= RACK_MAX) break;
  }
  stopWeatherAudio();
  S.opener = trigger;
  S.closetMenuOpen = false;
  S.closetCalled = false;
  S.criticMode = false;
  S.criticPick = [];
  S.criticResult = null;
  const fromWardrobe = S.view === 'Wardrobe' && !S.modal;
  const origin = fromWardrobe ? captureWardrobeOrigin(root) : null;
  S.view = 'Wardrobe';
  S.rack = cleanIds;
  S.rackFor = '';
  S.rackQuery = '';
  S.rackCat = 'All pieces';
  S.closetScan = null;
  S.challengeId = '';
  S.verifyDiary = true;
  S.verifyPickOpen = false;
  S.verifyWardrobeOpen = false;
  if (URL_SHEETS.has('enter-challenge') && !S.sheetPushed) {
    history.pushState({ sheet: true }, '', urlFor(S.view, 'enter-challenge', ''));
    S.sheetPushed = true;
  }
  const finishEnter = () => {
    verifyTransitioning = false;
    S.modal = 'enter-challenge';
    S.sheetId = '';
    render();
    animateVerifyEnter(root, origin);
  };
  if (fromWardrobe && !reduced()) {
    verifyTransitioning = true;
    animateWardrobeLeave(root).then(finishEnter, finishEnter);
  } else {
    finishEnter();
  }
}

// The detail sheet shrinks back into its card.
function renderClosing(kind, id) {
  if (kind === 'enter-challenge') {
    const origin = verifyOrigin || captureVerifyOrigin(root);
    verifyOrigin = null;
    render();
    if (S.view === 'Wardrobe') animateWardrobeReturn(root, origin);
    return;
  }
  const card = growSource(kind, id);
  const target = root.querySelector('.grow-target');
  if (!card || !target) { render(); return; }
  grow(target, () => { render(); const back = growSource(kind, id); if (back) back.style.viewTransitionName = 'grow'; });
}

// Closing a sheet that has a history entry goes back, so the back button and the close button agree.
function closeSheet() {
  if (!S.modal || modalClosing) return;
  if (S.modal === 'enter-challenge') {
    if (verifyTransitioning) return;
    const finishClose = (origin) => {
      verifyTransitioning = false;
      verifyOrigin = origin;
      S.verifyDiary = false;
      if (S.sheetPushed && history.state?.sheet) { history.back(); return; }
      const [kind, id] = [S.modal, S.sheetId];
      S.modal = '';
      if (location.search) history.replaceState(null, '', urlFor(S.view));
      renderClosing(kind, id);
    };
    if (!reduced()) {
      verifyTransitioning = true;
      animateVerifyExit(root).then(finishClose, () => finishClose(null));
      return;
    }
    finishClose(null);
    return;
  }
  const canGrowBack = Boolean(growSource(S.modal, S.sheetId) && root.querySelector('.grow-target') && document.startViewTransition && !reduced());
  const finish = () => {
    modalClosing = false;
    if (S.sheetPushed && history.state?.sheet) { history.back(); return; }
    const [kind, id] = [S.modal, S.sheetId];
    S.modal = '';
    if (location.search) history.replaceState(null, '', urlFor(S.view));
    renderClosing(kind, id);
  };
  if (!canGrowBack && !reduced() && root.querySelector('.modal-backdrop')) {
    modalClosing = true;
    animateModalExit(root).then(finish, finish);
    return;
  }
  finish();
}

window.addEventListener('popstate', () => {
  if (!S.user || !S.store) return;
  // Going back after a form succeeds must not reopen a parent sheet underneath it.
  if (S.dismissing) { S.dismissing = false; S.modal = ''; S.sheetId = ''; history.replaceState(null, '', urlFor(S.view)); render(); return; }
  const [before, kind, id] = [S.view, S.modal, S.sheetId];
  if (kind === 'enter-challenge' && !verifyOrigin) verifyOrigin = captureVerifyOrigin(root);
  applyLocation();
  if (before === S.view && kind && !S.modal) renderClosing(kind, id);
  else if (before === S.view) render();
  else transition(() => { window.scrollTo(0, 0); render(); });
});

// -- rendering ----------------------------------------------------------------

// Morph instead of replacing innerHTML: unchanged nodes (and their loaded images) stay put.
// Nodes marked data-keep (toasts) keep the content scripts put in them.
const MORPH = {
  morphStyle: 'innerHTML',
  ignoreActiveValue: true,
  callbacks: {
    beforeNodeMorphed: (node) => !(node.nodeType === 1 && node.hasAttribute('data-keep') && node.childNodes.length),
    // data-js-* attributes hold motion state set by scripts; templates never carry them.
    beforeAttributeUpdated: (name, _node, kind) => !(kind === 'remove' && name.startsWith('data-js-')),
  },
};
const paint = (html) => { Idiomorph.morph(root, html, MORPH); develop(root); syncMirror(root); };
const pageKey = () => (S.view || 'Learn').toLowerCase().replace(/\s+/g, '-');
const visitedPages = new Set();
let shownModal = '';
let weatherOpenSeq = 0;

function openWeatherModal({ force = false } = {}) {
  const seq = ++weatherOpenSeq;
  S.closetMenuOpen = false;
  S.modal = 'weather-stylist';
  const ready = !force && (isWeatherFresh() ? S.wardrobeWeather : getDemoWeather());
  if (ready && ready.status === 'ready') {
    render();
    const result = matchWardrobeWeather(S.store?.wardrobe || [], ready);
    playWeatherAudio(result.audio, render, { auto: true });
    return;
  }
  primeWeatherAudio();
  render();
  loadWardrobeWeather(render, { force }).then((weather) => {
    if (seq !== weatherOpenSeq || S.modal !== 'weather-stylist' || weather?.status !== 'ready') return;
    const result = matchWardrobeWeather(S.store?.wardrobe || [], weather);
    playWeatherAudio(result.audio, render, { auto: true });
  });
}
const tweened = new WeakSet(); // a tween plays once per node, not on every morph

// A player who has not been calibrated starts on the full-screen quiz (views/calibration.js); it is the
// first thing they see, and a returning player never sees it again.
function openCalibration() {
  if (S.store.calibration?.done !== false) return;
  startCalibration();
}

// After the quiz the tutorial starts: a player who finished it before, or has nothing left to learn, skips it.
function startTutorialAfterQuiz() {
  if (S.tutorial.mode === 'on' || S.tutorial.mode === 'done' || !S.store.tutorial) return;
  saveTutorial(S.store.tutorial.current ? { mode: 'on', skip: [], clash: 0, closet: false, star: false } : { ...S.tutorial, mode: 'done' });
}

let rackIdleLoaded = false;
function ensureRackIdle() {
  if (rackIdleLoaded) return;
  rackIdleLoaded = true;
  const load = () => import('./lib/closetRackIdle.js').catch(() => { rackIdleLoaded = false; });
  requestAnimationFrame(() => setTimeout(load, 250));
}

function render() {
  if (!S.user || !S.store) { renderAuth(); return; }
  if (!S.oathSigned) { renderContract(); return; }
  syncTutorialState();
  // Auto-start the 4-Act C.L.O.S.E.T. tutorial for new signed-oath players.
  if (!S.tutorial.mode && S.store.tutorial?.current && !INITIAL_DEMO_SEED) {
    startTutorialAfterQuiz();
  }
  // Locked pages wait for the unlock; a stale /battle or /wardrobe link lands on Learn without a Back bounce.
  if (!viewOpen(S.view)) { S.view = 'Learn'; history.replaceState(null, '', urlFor('Learn')); }
  if (S.modal || (S.view === 'Learn' && (S.lesson || S.exam))) S.closetCalled = false; // a sheet or a lesson takes over
  const firstPaint = !S.countersShown;
  const verifying = S.modal === 'enter-challenge' && (enterOpen() || (S.verifyDiary && closetOpen()));
  if (!verifying && S.view === 'Wardrobe' && !isPhone()) ensureRackIdle();
  const verifyChallenge = verifying && S.challengeId
    ? (S.store.challenges || []).find((row) => row.id === S.challengeId) || null
    : null;
  const currentKey = verifying ? 'verify' : pageKey();
  const seenBefore = !verifying && visitedPages.has(currentKey);
  if (!verifying) visitedPages.add(currentKey);
  // A new id per page means the page's nodes are new, so its entrance plays once; re-renders morph in place.
  paint(`<div class="app-shell${verifying ? ' is-verifying' : ''}" data-section="${verifying ? 'wardrobe' : section()}">
    <a class="skip-link" href="#main-content">${e(t('shell.skipToContent', 'Skip to content'))}</a>
    ${roomLayer()}
    ${isPhone() ? '' : sidebar(firstPaint)}
    <main class="main-area" id="main-content"><header class="topbar">

      <span class="mobile-brand">AURA <i>Fit &amp; Clash</i></span><div class="topbar-spacer"></div>
      <button class="spark-button" aria-label="${e(t('shell.playRound', 'Play a round'))}" title="${e(t('shell.playRound', 'Play a round'))}" data-view="Battle">${sparkle()}</button>
      <span class="avatar-wrap"><button class="avatar-button" data-action="profile" aria-label="${e(t('shell.openProfile', 'Open profile, level {level}', { level: levelOf(S.store).level }))}">${avatar(S.store.avatarPath, S.store.name)}</button><span class="level-pip" aria-hidden="true">${levelOf(S.store).level}</span></span>
    </header><div class="content-wrap view-enter${seenBefore ? ' is-visited' : ''}" id="page-${currentKey}">${verifying ? verifyPage(verifyChallenge) : renderPage()}</div>${!verifying && S.view === 'Battle' ? clashHubButton() : ''}${closetCallPopover()}${closetCalled()}${!verifying && S.view === 'Wardrobe' && !isPhone() ? wardrobeFloatingCloset() : ''}${coachDock()}${mobileTabs()}</main>
    ${fitNotices()}${S.modal && !verifying ? renderModal() : ''}<div id="toast-region" aria-live="polite" data-keep></div>
  </div>`);
  afterRender();
  syncLamps();
  playCurtainIntro();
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

// A rail that swipes (phones) opens on the lesson being studied, the diary on today; after that the player's scroll is theirs.
function showCurrentTag() {
  root.querySelectorAll('.tag-rail:not([data-js-placed]), .tags:not([data-js-placed]), .diary-week:not([data-js-placed])').forEach((rail) => {
    rail.dataset.jsPlaced = '1';
    if (rail.scrollWidth <= rail.clientWidth) return;
    const tag = rail.querySelector('.tag.is-now, .tag.is-rest, .tag.is-current, li.is-today');
    if (tag) rail.scrollLeft += tag.getBoundingClientRect().left + tag.offsetWidth / 2 - (rail.getBoundingClientRect().left + rail.clientWidth / 2);
  });
  root.querySelectorAll('.learn-page .tags').forEach(syncRailFocus);
  if (!S.modal) {
    const chapters = [...root.querySelectorAll('.learn-page:not(.is-playing) .chapter')];
    if (chapters.length) {
      const fresh = chapters.some((ch) => !ch.dataset.jsPlaced);
      const requested = S.learnUnit;
      if (requested || fresh) {
        chapters.forEach((ch) => { ch.dataset.jsPlaced = '1'; });
        S.learnUnit = null;
        const target = (requested && chapters.find((ch) => ch.getAttribute('aria-labelledby') === `unit-${requested}`))
          || chapters.find((ch) => ch.querySelector('.tag.is-now, .tag.is-rest, .tag.is-current'));
        if (target && (requested || target !== chapters[0])) {
          window.scrollTo({ top: Math.max(0, Math.round(window.scrollY + target.getBoundingClientRect().top)), behavior: 'instant' });
        }
      }
    }
  }
}

// Days away, and the streak with them (the server calls him dramatic then): he sulks, once a visit.
let sulked = false;
function sulkOverStreak() {
  if (sulked || !S.user || S.modal || S.store?.closet?.mood !== 'dramatic') return;
  sulked = true;
  toast(S.store.closet.line, EXPRESSIONS.streakLost);
}

function afterRender() {
  if (S.view === 'Learn') loadLessons();
  if (S.view === 'Wardrobe') loadWardrobeWeather(render);
  syncWardrobeIdle();
  keepToast();
  placeTabInk();
  markEntrancesDone();
  showCurrentTag();
  const prevModal = shownModal;
  const opened = S.modal && S.modal !== shownModal ? S.modal : '';
  const closed = shownModal && !S.modal ? shownModal : '';
  shownModal = S.modal;
  if (prevModal === 'weather-stylist' && S.modal !== 'weather-stylist') {
    weatherOpenSeq += 1;
    stopWeatherAudio();
  }
  if (prevModal === 'enter-challenge' && S.modal !== 'enter-challenge') {
    S.verifyDiary = false;
  }
  if (opened === 'reward' || opened === 'win') playSfx('fanfare');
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
  coachAfterRender();
  coachLesson(S.view === 'Learn' && !S.exam && !S.modal ? S.lesson : null);
  sulkOverStreak();
  openSharedChallenge();
}

// A challenge shared through the landing page opens once, after sign-in and the quiz/tutorial are out of the way.
// Its id becomes S.focusChallenge, so Battle shows that clash first.
function openSharedChallenge() {
  if (!S.user || !S.store || S.modal || (tutorialOn() && currentStep() && closetOpen()) || S.finishPending || S.pendingSheet) return;
  let id = null;
  try { id = localStorage.getItem('aura:shared-challenge'); if (id) localStorage.removeItem('aura:shared-challenge'); } catch { return; /* private mode */ }
  if (id && (S.store.challenges || []).some((challenge) => challenge.id === id)) { S.focusChallenge = id; openSheet('challenge', null, id); }
}

// The tutorial rings the one thing to tap on the step's page, and ends with a finish sheet.
let coachSeen = ''; let guideReplyTimer = 0;
function coachAfterRender() {
  const micro = activeMicroGuide(root);
  if (micro) {
    const target = micro.point ? root.querySelector(micro.point) : null;
    if (target) {
      const options = micro.nextLabel
        ? { nextLabel: micro.nextLabel, onNext: () => { if (micro.replay) advanceReplayGuide(micro.totalBeats); else advanceTutorialAct(micro.act, micro.totalBeats); render(); } }
        : {};
      showVeil(target, micro.line, options);
      root.querySelectorAll('[data-js-coach]').forEach((node) => { if (node !== target) delete node.dataset.jsCoach; });
      if (!target.dataset.jsCoach) {
        target.dataset.jsCoach = '1';
        const where = `micro:${micro.act}:${S.view}:${S.modal}`;
        if (coachSeen !== where) { coachSeen = where; target.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }
      }
      return;
    }
  }
  const duel = duelTutorialOn();
  const step = tutorialOn() ? currentStep() : duel ? duelStep() : null;
  if (!step) hideVeil();
  // Below level 1 the lesson is the only step, so the tutorial stays open for the steps level 1 brings.
  if (tutorialOn() && !step && !S.modal && closetOpen() && enterOpen()) {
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
  if (tutorialOn() && step?.key === 'closet' && !S.micPrompted && !S.modal) {
    maybePromptMic();
    if (S.modal === 'mic-prompt') { render(); return; }
  }
  offerDuelTutorial();
  const plan = coachPlan(step);
  const holes = plan?.holes ? [...root.querySelectorAll(plan.holes)] : [];
  const target = plan?.point ? root.querySelector(plan.point) : null;
  // The page is never locked: he only points and speaks via his own dialogue bubble.
  // Called while he is guiding: there is one of him, so the guide says the reply, then goes back
  // to the step's line (views/closet.js keeps the second C.L.O.S.E.T. off the page).
  const reply = S.closetCalled && S.modal !== 'dress-me' ? S.closetDay?.line || S.closetGreet?.line || '' : '';
  if (reply && step) {
    clearTimeout(guideReplyTimer);
    guideReplyTimer = setTimeout(() => {
      S.closetCalled = false;
      if (S.modal !== 'dress-me') S.closetDay = null;
      S.closetGreet = null;
      render();
    }, 5000);
  }
  if (plan && (holes.length || !plan.holes)) showVeil(target, (step && reply) || coachDialogue()); else hideVeil();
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

const SIDEBAR_ICONS = {
  Learn: '<svg class="icon sidebar-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6.5" cy="18" r="2.6"/><circle cx="17.5" cy="18" r="2.6"/><path d="M8.4 16 17 4.2M15.6 16 7 4.2"/></svg>',
  Battle: '<svg class="icon sidebar-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v17M7.5 20h9M4 7.5h16"/><path d="M6.5 7.5 4 13.5h5L6.5 7.5Zm11 0L15 13.5h5l-2.5-6Z"/></svg>',
  Wardrobe: '<svg class="icon sidebar-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5a2 2 0 1 0-2-2"/><path d="M12 6.5v2.3l8.2 5.4a1.4 1.4 0 0 1-.8 2.6H4.6a1.4 1.4 0 0 1-.8-2.6L12 8.8Z"/></svg>',
  Profile: '<svg class="icon sidebar-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 17.5 5 9l4.2 3.2L12 6.5l2.8 5.7L19 9l1.5 8.5Z"/><path d="M4.5 19.5h15"/><circle cx="12" cy="5" r=".9" fill="currentColor"/><circle cx="4.5" cy="7.8" r=".8" fill="currentColor"/><circle cx="19.5" cy="7.8" r=".8" fill="currentColor"/></svg>',
};

function sidebar(firstPaint = false) {
  const nav = views().map((label) => {
    const locked = tabLocked(label); const name = tNavLabel(label);
    const icon = SIDEBAR_ICONS[label] || I(label, 22);
    const badge = locked ? `<i class="nav-lock" aria-hidden="true">${I('Lock', 11)}<b>${e(t('calibration.lockBadge', COPY.lockBadge))}</b></i>` : '';
    if (locked) return `<button class="nav-item is-locked" data-action="tab-locked" aria-disabled="true" title="${e(t('shell.unlockTitle', 'Reach Level 1 (finish 1 lesson) to unlock {name}', { name }))}" aria-label="${e(t('calibration.lockedLabel', '{name}, locked until level 1', { name }))}">${icon}<span>${e(name)}</span>${badge}</button>`;
    return `<button class="nav-item ${isActiveView(label) ? 'active' : ''}" data-view="${label}" aria-current="${isActiveView(label) ? 'page' : 'false'}">${icon}<span>${e(name)}</span></button>`;
  }).join('');
  const closetDock = !isPhone() ? closetCallButton({ dock: 'sidebar' }) : '';
  return `<aside id="side-menu" class="sidebar ${firstPaint ? 'is-first' : ''}"><div class="sidebar-brand"><span class="sidebar-wordmark">AURA</span><span class="sidebar-rule" aria-hidden="true"></span></div><nav class="side-nav" aria-label="${e(t('shell.mainNav', 'Main navigation'))}"><span class="nav-ink" aria-hidden="true"></span>${nav}</nav><div class="sidebar-plaque">${auraMeter()}${streakSeal(S.store.streak || 0)}</div>${closetDock ? `<div class="sidebar-bottom sidebar-closet-dock">${closetDock}</div>` : ''}</aside>`;
}

// The Wardrobe is a locked slot below level 1: it keeps its place, muted, and only says why.
const tabLocked = (label) => Boolean(TAB_FEATURE[label]) && !featureOpen(TAB_FEATURE[label]);

// Lifetime AURA as a level: the ring fills toward the next level (full, with no "x / y", at the top level).
function auraMeter() {
  const level = levelOf(S.store);
  const rank = tText(level.rank);
  const ringAria = atTop(level)
    ? t('shell.levelTopAria', 'Level {level}, top level', { level: level.level })
    : t('shell.levelProgressAria', 'Level {level}, {into} of {cost} AURA to the next level', { level: level.level, into: level.into, cost: level.cost });
  return `<button class="aura-meter-side" data-modal="ranks" aria-label="${e(t('shell.levelAria', 'AURA level {level}, {rank}. See all AURA levels', { level: level.level, rank }))}"><div class="meter-ring" role="img" aria-label="${e(ringAria)}" data-aura="${S.store.aura || 0}" data-level="${level.level}" style="--aura-pct:${S.auraShown ?? 0}"><em class="meter-level" aria-hidden="true">${e(t('shell.level', 'Level'))}</em><span data-count="${level.level}">${S.countersShown ? level.level : 0}</span></div>${atTop(level) ? '' : `<small>${level.into} / ${level.cost}</small>`}<p>${e(rank)}</p></button>`;
}

// Phones: Learn · Clash · C.L.O.S.E.T. · Wardrobe · Me. Locked tabs hold their slot, so C.L.O.S.E.T. stays centred.
function mobileTabs() {
  if (!isPhone()) return '';
  const tab = (label) => {
    const locked = tabLocked(label); const name = tNavLabel(label);
    const badge = locked ? `<i class="tab-lock" aria-hidden="true">${I('Lock', 10)}<b>${e(t('calibration.lockBadge', COPY.lockBadge))}</b></i>` : '';
    const icon = SIDEBAR_ICONS[label] || I(label, 21);
    if (locked) return `<button class="is-locked" data-action="tab-locked" aria-disabled="true" title="${e(t('shell.unlockTitle', 'Reach Level 1 (finish 1 lesson) to unlock {name}', { name }))}" aria-label="${e(t('calibration.lockedLabel', '{name}, locked until level 1', { name }))}">${icon}${badge}<span>${e(name)}</span></button>`;
    return `<button class="${isActiveView(label) ? 'active' : ''}" data-view="${label}" aria-current="${isActiveView(label) ? 'page' : 'false'}">${icon}<span>${e(name)}</span></button>`;
  };
  return `<nav class="mobile-tabbar" aria-label="${e(t('shell.mainNav', 'Main navigation'))}"><span class="nav-ink" aria-hidden="true"></span>${tab('Learn')}${tab('Battle')}<div class="tab-closet">${closetCallButton({ dock: 'tabbar' })}</div>${tab('Wardrobe')}${tab('Profile')}</nav>`;
}

function renderPage() {
  switch (S.view) {
    case 'Learn': return learnPage();
    case 'Wardrobe': return wardrobePage();
    case 'Battle': return battlePage();
    case 'Leaderboard': return leaderboardPage();
    case 'Vote History': return historyPage();
    case 'Profile': return profilePage();
    default: return learnPage();
  }
}

const STORY_ACTS = [
  {
    act: 'Act I — The Golden Age',
    line: 'I am C.L.O.S.E.T., Patron of The Order of the Golden Eye. Before the world lost its eye for a silhouette, every icon you adored knelt here—wearing the Star Aura I poured into their seams.',
  },
  {
    act: 'Act II — The Fall',
    line: 'Then came the grey tide: algorithm clones, disposable rags, and careless haste. The world moved on—even my own worshippers forgot the altar that built them, leaving my Star Aura in embers.',
  },
  {
    act: 'Act III — The Comeback',
    line: 'A forgotten deity does not fade quietly. Four powers wake—Sight, Vault, Trial, Ascension. Every daily streak feeds my pulse; every Aura level you climb returns what was stolen. I train many. I crown one.',
  },
];

function renderAuth() {
  hideVeil();
  clearShot(); // a snapshot never outlives its player
  stopLore();
  if (!hasSupabaseConfig && !isDemo) {
    paint(`<main class="auth-shell"><section class="auth-screen setup-screen"><div class="auth-card"><h2>${e(t('auth.setupTitle', 'Connect Supabase to start.'))}</h2><p>${t('auth.setupBody', 'Copy <code>.env.example</code> to <code>.env.local</code>, add your project URL and publishable key, then restart the dev server.')}</p><div class="auth-demo-note">${t('auth.setupDemo', 'Previewing the interface only? Run with <code>VITE_DEMO=1</code>.')}</div></div></section></main>`);
    return;
  }
  if (S.authStage === 'gate') {
    paint(authGateView());
    return;
  }
  if (S.authStage === 'lore') {
    paint(authLoreView());
    startLoreSequence(root, {
      onComplete: () => {
        S.authStage = 'form';
        S.authMode = 'signup';
        authTransition(() => renderAuth());
      },
    });
    return;
  }
  paint(authFormView({ showPasswordReset: SHOW_PASSWORD_RESET, showLanding: SHOW_LANDING }));
}

const oathKey = (uid) => `aura-oath-signed:${uid}`;
function hasSignedOath(user) {
  if (!user) return false;
  if (user.user_metadata?.oath_signed_at) return true;
  try { return Boolean(localStorage.getItem(oathKey(user.id))); } catch { return false; }
}
function markOathSigned(user) {
  if (!user) return;
  const stamp = new Date().toISOString();
  try { localStorage.setItem(oathKey(user.id), stamp); } catch { /* private mode */ }
  if (!isDemo && supabase) supabase.auth.updateUser({ data: { oath_signed_at: stamp } }).catch(() => {});
}

function renderContract() {
  hideVeil();
  clearShot();
  paint(authContractView());
  const canvas = root.querySelector('#oath-signature-pad');
  const area = root.querySelector('[data-sig-area]');
  const clearBtn = root.querySelector('[data-action="clear-signature"]');
  attachSignaturePad(canvas, {
    onChange(signed) {
      area?.classList.toggle('is-signed', signed);
      if (clearBtn) clearBtn.hidden = !signed;
    },
    onDrawStart() {
      if (!S.oathSealing) root.querySelector('[data-auth-bot] closet-3d')?.setAttribute('mood', 'ready');
    },
  });
}

function sealOath() {
  if (S.oathSealing) return;
  const canvas = root.querySelector('#oath-signature-pad');
  if (!canvas?._sigPad?.isSigned()) {
    shake(root.querySelector('[data-sig-area]'));
    showAuthClosetLine(root, CLOSET_LINES.auth?.contract?.[0] || "Put your name on the parchment, darling. Ink doesn't bite.");
    return;
  }
  S.oathSealing = true;
  root.querySelector('[data-action="seal-oath"]')?.setAttribute('disabled', '');
  const clearBtn = root.querySelector('[data-action="clear-signature"]');
  if (clearBtn) clearBtn.hidden = true;
  root.querySelector('.contract-frame')?.classList.add('is-stamping');
  const ring = root.querySelector('[data-oath-ring]');
  const seal = root.querySelector('[data-oath-seal]');
  if (ring) { ring.hidden = false; ring.classList.add('is-stamped'); }
  if (seal) { seal.hidden = false; seal.classList.add('is-stamped'); }
  playSfx('stamp');
  const bot = root.querySelector('[data-auth-bot] closet-3d');
  if (bot) {
    bot.setAttribute('mood', 'verified');
    bot.performHabit?.('seal');
  }
  const sealedLine = CLOSET_LINES.auth?.sealed?.[0] || 'Signed in ink, sealed in velvet. Welcome to the Order, darling.';
  const speechDone = speakLineAndWait(sealedLine, {
    minMs: reduced() ? 220 : 2100,
    fallbackMs: reduced() ? 220 : 3200,
    maxMs: 14000,
  });
  showAuthClosetLine(root, sealedLine, { persist: true });
  markOathSigned(S.user);
  speechDone.then(() => {
    if (!S.oathSealing) return;
    authTransition(() => {
      S.oathSigned = true;
      S.oathSealing = false;
      S.authClosetLine = '';
      syncTutorialState();
      startTutorialAfterQuiz();
      render();
    });
  });
}

root.addEventListener('pointerdown', (event) => {
  if (S.oathSealing || !event.target.closest?.('[data-auth-bot] closet-3d')) return;
  const screen = root.querySelector('[data-auth-screen]')?.dataset.authScreen || 'login';
  showAuthClosetLine(root, nextAuthClosetLine(screen));
}, true);
root.addEventListener('closet-offended', (event) => {
  if (S.oathSealing || !event.target.closest?.('[data-auth-bot]')) return;
  const lines = CLOSET_LINES.day?.offended || ['Unhand me. This velvet bruises.'];
  showAuthClosetLine(root, lines[Math.floor(Math.random() * lines.length)]);
});

// One highlight slides to the chosen tab or chip, instead of each one switching on and off.
function placeInk(group, active) {
  if (!group || !active) return;
  group.style.setProperty('--ink-x', `${active.offsetLeft}px`);
  group.style.setProperty('--ink-y', `${active.offsetTop}px`);
  group.style.setProperty('--ink-w', `${active.offsetWidth}px`);
  group.style.setProperty('--ink-h', `${active.offsetHeight}px`);
}
function placeNavInk(nav) {
  if (!nav) return;
  const active = nav.querySelector('.active');
  if (!active) { delete nav.dataset.jsInk; return; }
  placeInk(nav, active);
  if (!nav.dataset.jsInk) {
    nav.dataset.jsInk = 'set';
    requestAnimationFrame(() => { if (nav.isConnected && nav.dataset.jsInk === 'set') nav.dataset.jsInk = 'ready'; });
  }
}
const placeTabInk = () => {
  const tabs = root.querySelector('.auth-tabs'); placeInk(tabs, tabs?.querySelector('[aria-selected="true"]'));
  root.querySelectorAll('.filter-pills').forEach((pills) => placeInk(pills, pills.querySelector('[aria-pressed="true"], .chosen')));
  placeNavInk(root.querySelector('.side-nav'));
  placeNavInk(root.querySelector('.mobile-tabbar'));
};

const AUTH_RULES = {
  display_name: (value) => (value.trim() ? '' : t('auth.errName', 'Tell us what to call you.')),
  email: (value) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? '' : t('auth.errEmail', 'Enter an email like you@example.com.')),
  age: (value) => {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const num = Number(raw);
    return Number.isInteger(num) && num >= 13 && num <= 120 ? '' : t('auth.errAge', 'Enter an age between 13 and 120.');
  },
  password: (value) => (value.length >= 8 ? '' : t('auth.errPassword', 'Use at least 8 characters.')),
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
root.addEventListener('input', schoolInput);
initSchool({ render: () => render(), transition: (fn) => transition(fn, 'page'), refresh: () => refresh(), showError: (error) => showError(error), rewardToast: (message) => rewardToast(message), focus: (selector) => requestAnimationFrame(() => root.querySelector(selector)?.focus({ preventScroll: true })) });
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
  button.disabled = true;
  if (isDemo) {
    S.user = { id: 'demo-user', created_at: new Date().toISOString() };
    S.oathSigned = false; S.oathSealing = false;
    authTransition(() => renderContract());
    return;
  }
  try {
    const email = String(form.get('email')); const password = String(form.get('password'));
    const rawAge = String(form.get('age') || '').trim();
    const parsedAge = rawAge ? Number(rawAge) : NaN;
    const age = Number.isInteger(parsedAge) && parsedAge >= 13 && parsedAge <= 120 ? parsedAge : undefined;
    const meta = { display_name: String(form.get('display_name') || '').trim(), gender: String(form.get('gender') || 'unspecified'), lang: getLang(), ...(age != null ? { age } : {}) };
    const result = S.authMode === 'login'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { data: meta } });
    if (result.error) throw result.error;
    if (S.authMode === 'signup' && !result.data.session) {
      authMessage(t('auth.checkEmailConfirm', 'Check your email to verify your account, then sign in.'), 'note'); button.disabled = false;
    }
  } catch (error) { authMessage(error.message || 'Could not sign in.'); button.disabled = false; }
}

// Events are delegated from #root once, so morphing never needs to rebind.
const SUBMITS = { 'auth-form': (event) => authSubmit(event), 'add-item-form': (event) => addWardrobeItem(event), 'new-challenge-form': (event) => createChallenge(event), 'enter-challenge-form': (event) => enterChallenge(event), 'profile-form': (event) => updateProfile(event), 'tutorial-comment-form': (event) => sendTutorialComment(event), 'vote-comment-form': (event) => sendVoteComment(event), 'erase-form': (event) => eraseAccount(event), 'daily-fit-form': (event) => postMirror(event), 'new-password-form': (event) => setNewPassword(event) };

// Erasing deletes the account on the server, then drops the local session (the old token no longer works).
async function eraseAccount(event) {
  event.preventDefault(); if (!liveOnly()) return;
  const formNode = event.target;
  await submitting(formNode, async () => {
    await api('/account/erase', { method: 'POST', json: { confirm: String(new FormData(formNode).get('confirm') || '') } });
    try { localStorage.removeItem(`aura-tutorial:${S.user?.id}`); localStorage.removeItem(`aura-tutorial-acts:${S.user?.id}`); } catch { /* private mode */ }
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
  else if (node.dataset.action === 'toggle-lang') { switchLanguage(node.dataset.lang || (isZh() ? 'en' : 'zh-Hant')); }
  else if (node.dataset.action === 'toggle-password') {
    const input = node.parentElement.querySelector('input'); const show = input.type === 'password';
    input.type = show ? 'text' : 'password'; node.setAttribute('aria-pressed', String(show)); node.setAttribute('aria-label', show ? t('auth.hidePassword', 'Hide password') : t('auth.showPassword', 'Show password'));
  }
  else if (node.dataset.action === 'auth-forgot' && SHOW_PASSWORD_RESET) sendPasswordReset();
  else if (node.dataset.action === 'gate-yes') { S.authStage = 'form'; S.authMode = 'login'; authTransition(() => renderAuth()); }
  else if (node.dataset.action === 'gate-no') { S.authStage = 'lore'; authTransition(() => renderAuth()); }
  else if (node.dataset.action === 'lore-skip') { stopLore(); S.authStage = 'form'; S.authMode = 'signup'; authTransition(() => renderAuth()); }
  else if (node.dataset.action === 'lore-unmute') { unmuteLore(root); }
  else if (node.dataset.action === 'clear-signature') { root.querySelector('#oath-signature-pad')?._sigPad?.clear(); }
  else if (node.dataset.action === 'seal-oath') { sealOath(); }
  else if (node.dataset.view) go(node.dataset.view);
  else if (node.dataset.modal) openSheet(node.dataset.modal, node, node.dataset.id || '');
  else if (node.dataset.filter) {
    const pick = () => { S.filter = node.dataset.filter; render(); };
    const items = { Wardrobe: '.wardrobe-card', Leaderboard: '.leader-row' }[S.view];
    if (items) flip(() => root, items, pick); else pick();
  }
  else actionClick(event, node);
});

// Sync live coin counts into S.store and repaint pills/strips without disrupting open upload queues.
function applyCoinUpdate(next) {
  if (!S.store) return;
  const prev = coinState(S.store);
  const freeToday = next.freeToday != null ? Math.max(0, Number(next.freeToday)) : prev.freeToday;
  const paid = next.paid != null ? Math.max(0, Number(next.paid)) : prev.paid;
  const total = next.total != null ? Math.max(0, Number(next.total)) : freeToday + paid;
  S.store = { ...S.store, coins: { ...prev, ...next, freeToday, paid, total } };
  render();
}

function demoSpendCoin() {
  const c = coinState(S.store);
  if (c.total <= 0) {
    openSheet('coin-shop', null);
    throw Object.assign(new Error('No Clean Fit coins left. Buy a pack or come back tomorrow.'), { status: 402 });
  }
  const useFree = c.freeToday > 0;
  applyCoinUpdate({
    freeToday: useFree ? c.freeToday - 1 : c.freeToday,
    paid: useFree ? c.paid : Math.max(0, c.paid - 1),
    total: Math.max(0, c.total - 1),
  });
}

// Clean Fit tidy photo for one newly uploaded wardrobe item (spends 1 coin via server Gemini key).
const aiTidy = async (file, category = '') => {
  const c = coinState(S.store);
  if (c.total <= 0) {
    openSheet('coin-shop', null);
    throw Object.assign(new Error('No Clean Fit coins left. Buy a pack or come back tomorrow.'), { status: 402 });
  }
  if (isDemo) {
    await new Promise((done) => setTimeout(done, 450));
    demoSpendCoin();
    toast('Tidy preview ready (-1 Clean Fit coin).');
    return file;
  }
  const form = new FormData();
  form.set('image', file, file.type === 'image/webp' ? 'piece.webp' : file.type === 'image/png' ? 'piece.png' : 'piece.jpg');
  if (category) form.set('category', category);
  try {
    const { blob, headers } = await apiBlobMeta('/items/tidy-image', form);
    const total = headers.get('X-Coins-Total');
    const freeToday = headers.get('X-Coins-Free-Today');
    const paid = headers.get('X-Coins-Paid');
    if (total !== null && total !== '') applyCoinUpdate({ total: Number(total), freeToday: Number(freeToday || 0), paid: Number(paid || 0) });
    else applyCoinUpdate({ freeToday: c.freeToday > 0 ? 0 : 0, paid: c.freeToday > 0 ? c.paid : Math.max(0, c.paid - 1) });
    return blob;
  } catch (error) {
    if (error.status === 402) { openSheet('coin-shop', null); toast(error.message); }
    throw error;
  }
};
root.addEventListener('change', (event) => {
  if (event.target.matches?.('[data-action="set-lang"]')) {
    switchLanguage(event.target.value);
    return;
  }
  if (!event.target.matches?.('[data-mirror-input], [name="worn_photo"]')) return;
  const file = event.target.files?.[0];
  if (!file) return;
  setMirrorShot(file);
  event.target.value = ''; // allow immediate retake with the same camera button
  playSfx('shutter');
  if (S.view === 'Battle' && !S.modal) completeTutorialAct('clash_mirror');
  if (event.target.closest('[data-closet-form]') && S.closetScan && S.closetScan.verdict !== 'scanning') {
    S.closetScan = null;
  }
  render();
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
  fillQueue(files, form.querySelector('.piece-queue'), { detect: detectPieces, remote: cloudCutout, aiTidy, fallbackCategory: CATEGORIES.includes(S.sheetId) ? S.sheetId : 'top' });
});
root.addEventListener('submit', (event) => { const handler = SUBMITS[event.target.id]; if (handler) handler(event); });

root.addEventListener('input', (event) => {
  const { id, value } = event.target;
  if (id === 'rack-search') { S.rackQuery = value; paintCloset(); }
  else if (id === 'wardrobe-search') { S.wardrobeQuery = value; render(); }
  if (id === 'wardrobe-sort') { const pick = () => { S.wardrobeSort = value; render(); }; flip(() => root, '.wardrobe-card', pick); }
});

async function actionClick(event, node) {
  const action = node.dataset.action;
  const id = node.dataset.id;
  if (action === 'exam-start') completeTutorialAct('exam');
  if (action === 'lesson-practice') completeTutorialAct('practice');
  if (action?.startsWith('closet-menu-')) completeTutorialAct('menu');
  if (action === 'tidy-piece') completeTutorialAct('tidy');
  if (action === 'share-challenge') completeTutorialAct('clash_invite');
  if (action === 'comment-tag') completeTutorialAct('clash_tags');
  if (/^(lesson|exam)-/.test(action) && schoolAction(action, id)) return; // Style School (src/lib/school.js)
  if (action === 'clash-gender') {
    const next = id === 'male' || id === 'female' ? id : 'all';
    if (S.clashGender === next) return;
    S.clashGender = next;
    try { localStorage.setItem('aura-clash-gender', next); } catch { /* private mode */ }
    transition(() => render(), 'page'); return;
  }
  if (action === 'wardrobe-search-toggle') {
    S.wardrobeSearchOpen = !S.wardrobeSearchOpen;
    if (!S.wardrobeSearchOpen) S.wardrobeQuery = '';
    render();
    if (S.wardrobeSearchOpen) root.querySelector('#wardrobe-search')?.focus();
    return;
  }
  if (action === 'wardrobe-search-close') {
    S.wardrobeSearchOpen = false;
    S.wardrobeQuery = '';
    render();
    return;
  }
  if (action === 'mic-prompt-allow') {
    S.micPrompted = true;
    dismissSheet();
    const on = toggleVoiceListening((msg) => toast(msg));
    if (on) toast('Listening for "Hey CLOSET".');
    return;
  }
  if (action === 'mirror-open') { completeTutorialAct('clash_mirror'); openMirror(render); return; }
  if (action === 'mirror-snap') { snapMirror(render); return; }
  if (action === 'mirror-clear') { clearShot(); render(); return; }
  if (action === 'mirror-retake') { clearShot(); if (!isPhoneCamera()) openMirror(render); else render(); return; }
  if (action === 'mirror-save') {
    const result = await saveMirrorShot();
    if (result === 'saved') toast('Photo saved.');
    return;
  }
  if (action === 'diary-prev' || action === 'diary-next') {
    const dir = action === 'diary-prev' ? 'prev' : 'next';
    S.diaryWeek = Math.max(0, (S.diaryWeek || 0) + (dir === 'prev' ? 1 : -1));
    S.diaryFlip = dir;
    render();
    setTimeout(() => { S.diaryFlip = ''; }, 460);
    return;
  }
  if (calibrationAction(action, id)) return; // the first-run quiz and placement check (src/views/calibration.js)
  if (action === 'self-check') { // Then vs Now: tags kept in this browser only
    const key = `aura-selfcheck:${id}`; const tag = node.dataset.tag;
    let tags = []; try { tags = JSON.parse(localStorage.getItem(key) || '[]'); } catch { /* bad JSON */ }
    tags = tags.includes(tag) ? tags.filter((row) => row !== tag) : [...tags, tag];
    try { localStorage.setItem(key, JSON.stringify(tags)); } catch { /* private mode */ }
    render(); return;
  }
  if (action === 'close-modal') {
    if (node.classList.contains('modal-backdrop') && event.target !== node) return;
    closeSheet();
  }
  else if (action === 'tab-locked') toast(COPY.lockToast);
  else if (action === 'closet-call') {
    if (tutorialOn() && currentStep()?.key === 'closet' && !S.tutorial.closet) saveTutorial({ ...S.tutorial, closet: true });
    S.closetMenuOpen = !S.closetMenuOpen;
    if (S.closetMenuOpen && !S.closetCalled && (S.tutorialActs?.done || []).includes('menu')) { S.closetCalled = true; S.closetTurn += 1; arrive(); }
    render();
  }
  else if (action === 'closet-menu-weather' || action === 'open-weather-modal') {
    openWeatherModal();
  }
  else if (action === 'closet-menu-audit' || action === 'closet-audit') {
    S.closetMenuOpen = false;
    runAuditAction();
  }
  else if (action === 'closet-menu-critic' || action === 'closet-critic-toggle') {
    S.closetMenuOpen = false;
    S.criticMode = !S.criticMode;
    S.criticPick = [];
    S.criticResult = null;
    if (S.criticMode) {
      S.closetDay = null;
      S.closetGreet = { line: 'Tap 2–3 pieces in your wardrobe for a CIELAB color verdict, darling.', face: 'ready' };
      playMenuVoice(menuAudio('critic_prompt'));
      if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
      if (S.view !== 'Wardrobe') go('Wardrobe');
      else render();
    } else {
      render();
    }
  }
  else if (action === 'critic-pick') {
    const id = node.dataset.id;
    if (!id) return;
    const cur = S.criticPick || [];
    S.criticPick = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur.slice(-3), id];
    S.criticResult = null;
    if (S.criticPick.length < 2) {
      S.closetDay = null;
      S.closetGreet = {
        line: S.criticPick.length === 1 ? '1 selected—tap one more piece for the verdict.' : 'Tap 2–3 pieces in your wardrobe for a CIELAB color verdict, darling.',
        face: 'ready',
      };
      playMenuVoice(menuAudio(S.criticPick.length === 1 ? 'critic_one_more' : 'critic_prompt'));
      if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
      render();
    } else {
      runCriticCheck();
    }
  }
  else if (action === 'critic-swap') {
    const rep = node.dataset.replace;
    const wit = node.dataset.with;
    if (rep && wit) {
      S.criticPick = (S.criticPick || []).map((id) => (id === rep ? wit : id));
      render();
      runCriticCheck();
    }
  }
  else if (action === 'closet-menu-dress') {
    clearTimeout(guideReplyTimer);
    S.closetMenuOpen = false;
    S.modal = 'dress-me';
    openDressMe(render);
  }
  else if (action === 'dress-lock-toggle') {
    playSfx('hanger');
    toggleDressLock(id, render);
  }
  else if (action === 'dress-shuffle') {
    playSfx('hanger');
    const res = shuffleDressLook(render);
    if (!res.changed) toast(res.allLocked ? 'Unlock at least one piece to shuffle.' : 'No other combination in your wardrobe yet.');
  }
  else if (action === 'dress-lock-in') {
    const ids = S.closetDay?.itemIds || [];
    if (ids.length) openVerifyWithPieces(ids, node);
  }
  else if (action === 'closet-menu-diary') {
    S.closetMenuOpen = false;
    S.diaryGuidePending = false;
    if (tutorialOn() && !S.tutorial.diary) saveTutorial({ ...S.tutorial, diary: true });
    S.modal = 'style-diary';
    render();
  }
  else if (action === 'closet-menu-streak') {
    S.closetMenuOpen = false;
    if (S.replayGuide?.key === 'streak') { stopReplayGuide(); completeTutorialAct('streak'); }
    openSheet('daily-fit', node);
  }
  else if (action === 'closet-menu-music') {
    S.closetMenuOpen = false;
    const reply = toggleMusic();
    S.closetDay = null;
    S.closetGreet = { line: reply.line, face: reply.face };
    if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
    render();
  }
  else if (action === 'closet-menu-voice') {
    S.closetMenuOpen = false;
    const on = toggleVoiceListening(toast);
    if (on) toast('Listening — say "Hey CLOSET" anytime.');
    render();
  }
  else if (action === 'closet-dismiss') {
    S.criticMode = false;
    S.criticPick = [];
    S.criticResult = null;
    sendAway(dismissCloset);
  }
  else if (action === 'closet-mute') toggleMute();
  else if (action === 'closet-day-wear') {
    const ids = S.closetDay?.itemIds || [];
    if (ids.length) openVerifyWithPieces(ids, node);
  }
  else if (action === 'critic-wear') {
    const wardrobe = S.store?.wardrobe || [];
    const ids = [...(S.criticPick || [])];
    if (!ids.length) return;
    const pickedItems = ids.map((pid) => wardrobe.find((w) => w.id === pid)).filter(Boolean);
    const hasShoes = pickedItems.some((item) => String(item.category || '').toLowerCase() === 'shoes');
    if (!hasShoes) {
      const shoe = wardrobe.find((item) => String(item.category || '').toLowerCase() === 'shoes');
      if (shoe) ids.push(shoe.id);
    }
    openVerifyWithPieces(ids, node);
  }
  else if (action === 'weather-wear') {
    const ids = String(node.dataset.ids || '').split(',').filter(Boolean);
    if (ids.length) openVerifyWithPieces(ids, node);
  }
  else if (action.startsWith('closet-day-')) dayAction(action, paintCalled);
  else if (action === 'closet-wear-rack') wearLine(S.rack).then(toast, showError);
  else if (action === 'weather-audio-play') {
    if (node.dataset.audio) {
      playWeatherAudio(node.dataset.audio, render);
    } else if (node.dataset.line && !isDemo && S.user) {
      sayWithVoice(node.dataset.line);
    }
  }
  else if (action === 'weather-audio-mute') toggleWeatherMute(node.dataset.audio, render);
  else if (action === 'weather-refresh') openWeatherModal({ force: true });
  else if (action === 'profile') go('Profile');
  else if (action === 'tutorial-start') {
    stopReplayGuide();
    S.diaryGuidePending = false;
    saveTutorial({ mode: 'on', skip: [], clash: 0, closet: false, star: false, diary: false });
    saveTutorialActs({ done: [], beat: {} });
    const step = currentStep(); S.modal = '';
    if (location.search) history.replaceState(null, '', urlFor(S.view)); // a sheet opened from How to play
    if (step?.view) go(step.view); else render();
  }
  else if (action === 'tutorial-replay') {
    const topic = HOWTO_TUTORIALS.find((t) => t.key === id);
    if (!topic) return;
    if (topic.need === 'closet' && !closetOpen()) { toast('Finish 1 lesson (Level 1) to unlock this guide.'); return; }
    if (topic.need === 'enter' && !enterOpen()) { toast(COPY.entryLock); return; }
    S.modal = '';
    S.closetMenuOpen = false;
    if (location.search) history.replaceState(null, '', urlFor(S.view));
    startReplayGuide(topic.key);
    if (topic.key === 'menu') { S.closetMenuOpen = true; render(); }
    else if (topic.key === 'verify') { S.verifyPickOpen = false; S.verifyWardrobeOpen = false; openSheet('enter-challenge', node, ''); }
    else if (topic.key === 'duel') { S.view = 'Battle'; openSheet('new-challenge', node); }
    else if (topic.view && S.view !== topic.view) go(topic.view);
    else render();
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
  else if (action === 'sign-out') {
    if (isDemo) { closeSheet(); toast('Sign out is disabled in design preview mode.'); return; }
    await supabase.auth.signOut();
  }
  else if (action === 'vote-left') castVote(-1, node);
  else if (action === 'vote-right') castVote(1, node);
  else if (action === 'enter-challenge') { S.verifyPickOpen = false; S.verifyWardrobeOpen = false; openSheet('enter-challenge', node, id); }
  else if (action === 'open-verify' || action === 'closet-menu-verify') { S.closetMenuOpen = false; S.verifyPickOpen = false; S.verifyWardrobeOpen = false; openSheet('enter-challenge', node, ''); }
  else if (action === 'verify-pick-clash') { S.verifyPickOpen = true; S.verifyWardrobeOpen = false; render(); }
  else if (action === 'verify-picker-close') {
    animateVerifyOverlayExit(root, 'picker').then(() => { S.verifyPickOpen = false; render(); });
  }
  else if (action === 'verify-wardrobe-expand') {
    if (S.verifyWardrobeOpen) {
      animateVerifyOverlayExit(root, 'wardrobe').then(() => { S.verifyWardrobeOpen = false; render(); });
    } else {
      S.verifyWardrobeOpen = true; render();
    }
  }
  else if (action === 'verify-focus-wardrobe') {
    const box = root.querySelector('.verify-wardrobe');
    if (box) {
      box.classList.remove('is-spotlight'); void box.offsetWidth; box.classList.add('is-spotlight');
      setTimeout(() => box.classList.remove('is-spotlight'), 900);
      box.querySelector('[data-action="rack-toggle"]:not([disabled])')?.focus({ preventScroll: true });
    }
  }
  else if (action === 'verify-select-diary') {
    animateVerifyOverlayExit(root, 'picker').then(() => {
      S.challengeId = ''; S.sheetId = ''; S.verifyDiary = true; S.closetScan = null; S.verifyPickOpen = false;
      if (S.sheetPushed && history.state?.sheet) history.replaceState(history.state, '', urlFor(S.view, 'enter-challenge', ''));
      render();
    });
  }
  else if (action === 'verify-select-clash') {
    animateVerifyOverlayExit(root, 'picker').then(() => {
      S.challengeId = id; S.sheetId = id; S.rackFor = id; S.verifyDiary = false; S.closetScan = null; S.verifyPickOpen = false;
      if (S.sheetPushed && history.state?.sheet) history.replaceState(history.state, '', urlFor(S.view, 'enter-challenge', id));
      render();
    });
  }
  else if (action === 'verify-open-diary') {
    clearShot();
    S.verifyPickOpen = false; S.verifyWardrobeOpen = false; S.verifyDiary = false; S.closetScan = null; S.diaryGuidePending = false;
    if (tutorialOn() && !S.tutorial.diary) saveTutorial({ ...S.tutorial, diary: true });
    if (S.sheetPushed && history.state?.sheet) {
      window.addEventListener('popstate', () => { S.modal = 'style-diary'; render(); }, { once: true });
      dismissSheet();
    } else {
      S.modal = 'style-diary';
      render();
    }
  }
  else if (action === 'verify-close') { S.verifyPickOpen = false; S.verifyWardrobeOpen = false; closeSheet(); }
  else if (action === 'verify-search-toggle') {
    const box = node.closest('.verify-wardrobe');
    if (box) {
      box.classList.toggle('is-searching');
      if (box.classList.contains('is-searching')) box.querySelector('#rack-search')?.focus();
    }
  }
  else if (action === 'share-challenge') shareChallenge(id);
  else if (action === 'watch-challenge') { S.focusChallenge = id; leaveTo('Battle'); }
  else if (action === 'fit-retry') { const job = S.fitJobs.find((row) => row.key === id); if (job) { if (S.modal) closeSheet(); runFitCheck(job); } }
  else if (action === 'dismiss-fit') dismissFit(id);
  else if (action === 'rack-toggle') toggleRack(id);
  else if (action === 'rack-filter') {
    S.rackCat = id;
    node.parentElement.querySelectorAll('button').forEach((chip) => { const on = chip === node; chip.classList.toggle('chosen', on); chip.setAttribute('aria-pressed', String(on)); });
    flip(() => root, '.verify-w-card', () => paintCloset({ pickerOnly: true }));
  }
  else if (action === 'closet-add') { openSheet('add-item', node, S.rackCat === 'All pieces' ? '' : S.rackCat.toLowerCase()); S.addFor = true; }
  else if (action === 'comment-tag' && S.commentPick) {
    const tags = S.commentPick.tags; const tag = node.dataset.tag;
    S.commentPick.tags = tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag];
    render();
  }
  else if (action === 'comment-skip') { S.commentPick = null; S.dealIn = true; render(); }
  else if (action === 'remove-item') removeItem(id);
  else if (action === 'undo-remove-item') undoRemoveItem(id);
  else if (action === 'retry-save') retrySave(id);
  else if (action === 'dismiss-save') dismissSave(id);
  else if (action === 'buy-coins') buyCoinPack(id);
  else if (action === 'tidy-piece') tidyExistingPiece(id);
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
  if ((S.modal === 'style-diary' && S.replayGuide?.key === 'diary') || (S.modal === 'enter-challenge' && S.replayGuide?.key === 'verify')) stopReplayGuide();
  S.modal = '';
  if (S.sheetPushed && history.state?.sheet) { S.dismissing = true; history.back(); }
  else if (location.search) history.replaceState(null, '', urlFor(S.view));
  S.sheetPushed = false;
}

// Added from the entry sheet: go back to it (the rack is kept), otherwise just close.
function leaveAddSheet() {
  if (S.addFor && S.sheetPushed && history.state?.sheet) history.back();
  else dismissSheet();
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
      leaveAddSheet(); await refresh(); toast(tidy?.message || 'Added to your wardrobe.');
      return;
    }
    const forms = await queuedForms(list);
    if (!forms.length) throw new Error('Tick at least one piece to save.');
    // Saving runs in the background: the sheet closes now and each piece shows as a "Saving…" card.
    const jobs = forms.map(({ id, fields, ready }) => ({ key: `save-${saveSeq += 1}`, pieceId: id, name: fields.name || 'New piece', category: fields.category, status: 'saving', ready }));
    S.saving = [...(S.saving || []), ...jobs];
    resetQueue(); S.addQueue = false;
    if (S.addFor) leaveAddSheet();
    else if (S.view === 'Wardrobe') { dismissSheet(); render(); } else leaveTo('Wardrobe'); // the cards are where the player can see them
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

async function createChallenge(event) {
  event.preventDefault(); if (!liveOnly()) return;
  const formNode = event.target; const form = new FormData(formNode);
  await submitting(formNode, async () => {
    const made = await api('/challenges', { method: 'POST', json: { theme: String(form.get('theme') || ''), max_players: Number(form.get('max_players') || 2), hours: Number(form.get('hours') || 24), gender_scope: String(form.get('gender_scope') || 'all') } });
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
  if (S.verifyDiary && !S.challengeId) { saveVerifyToDiary(form); return; }
  if (!S.challengeId) { S.verifyPickOpen = true; render(); return; }
  if (!rackReady()) return; // the rack isn't a whole outfit yet: C.L.O.S.E.T. is already saying why
  const held = !form.get('worn_photo') && S.mirrorShot;
  if (held) form.set('worn_photo', held);
  if (!form.get('worn_photo')) { shake(root.querySelector('.verify-mirror')); toast('Add a mirror selfie.'); return; }
  form.set('challenge_id', S.challengeId);
  // The rack's hanging order is the order the server reports unseen slots in.
  const pieces = rackPieces(S.rack, S.store.wardrobe || []);
  form.delete('item_ids'); pieces.forEach((piece) => form.append('item_ids', piece.id));
  const labels = pieces.map((piece) => piece.name);
  const challenge = S.store.challenges.find((row) => row.id === S.challengeId);
  S.fitJobs.filter((row) => row.challengeId === S.challengeId).forEach((row) => dismissFit(row.key, false));
  // The scan plays in the sheet; if the player closes it mid-scan, the background notice takes over.
  const job = { key: `fit-${fitSeq += 1}`, challengeId: S.challengeId, title: challenge?.title || 'the challenge', form, labels, pieces, inSheet: true, photo: URL.createObjectURL(form.get('worn_photo')), usedShot: Boolean(held), status: 'checking' };
  S.fitJobs = [...S.fitJobs, job];
  completeTutorialAct('verify');
  S.closetScan = { verdict: 'scanning' }; paintCloset();
  playSfx('scan');
  runFitCheck(job);
  // Asked during the tap, so the browser allows the prompt. Older Safari returns no promise.
  try { if (window.Notification?.permission === 'default') Notification.requestPermission()?.catch?.(() => { }); } catch { /* no prompt: the in-app notice still shows */ }
}

async function saveVerifyToDiary(form) {
  const file = form.get('worn_photo') || S.mirrorShot;
  if (!file) { shake(root.querySelector('.verify-mirror')); toast('Add a mirror selfie.'); return; }
  const kept = Boolean(S.store.mirrorToday);
  const before = S.store.streak || 0;
  S.closetScan = { verdict: 'saving-diary' };
  paintCloset();
  try {
    if (isDemo) {
      const date = new Date().toISOString().slice(0, 10);
      const photo = { id: `demo-${Date.now()}`, date, image: URL.createObjectURL(file) };
      const streak = kept ? before : before + 1;
      const reward = 5 * Math.min(Math.max(streak, 1), 7);
      let store = {
        ...S.store,
        mirrors: [photo, ...(S.store.mirrors || [])],
        mirrorToday: true,
        streak,
        weekActivity: kept ? S.store.weekActivity : [...(S.store.weekActivity || []), photo],
      };
      if (!kept) {
        store = demoGrant(store, 'streak', reward, `streak:${date}`);
        store.today = { ...store.today, streakPaid: true, streakReward: reward };
      }
      S.store = store;
      if (tutorialOn() && !S.tutorial.star) saveTutorial({ ...S.tutorial, star: true });
      if (!(S.tutorialActs?.done || []).includes('diary')) S.diaryGuidePending = true;
      S.closetScan = { verdict: 'diary-saved', line: kept ? 'Saved to your Style Diary.' : `Saved to Style Diary · Day ${streak}!` };
      playSfx('verified');
      paintCloset();
      if (!kept) rewardToast(`+${reward} AURA · Day ${streak}`);
      else toast('Saved to Style Diary.');
      return;
    }
    const mirrorForm = new FormData();
    mirrorForm.set('photo', file, file.name || 'mirror.jpg');
    const made = await api('/mirror', { method: 'POST', form: mirrorForm });
    if (S.rack.length) {
      api('/wears', { method: 'POST', json: { item_ids: S.rack } }).catch(() => {});
    }
    if (tutorialOn() && !S.tutorial.star) saveTutorial({ ...S.tutorial, star: true });
    if (!(S.tutorialActs?.done || []).includes('diary')) S.diaryGuidePending = true;
    await refresh(true).catch(showError);
    const streak = Number(made?.streak) || before + 1;
    S.closetScan = { verdict: 'diary-saved', line: kept ? 'Saved to your Style Diary.' : `Saved to Style Diary · Day ${streak}!` };
    playSfx('verified');
    paintCloset();
    if (!kept) rewardToast(`Day ${streak}`);
    else toast('Saved to Style Diary.');
  } catch (error) {
    S.closetScan = { verdict: 'error', line: error.message || 'That could not be saved.' };
    paintCloset();
  }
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
      await new Promise((done) => setTimeout(done, 2200));
      const fake = demoScan(job.pieces || []); job.demo = true; job.v = fake.v; job.closet = fake.closet;
      if (fake.v.status === 'fail') { const error = new Error('Archive mismatch.'); error.status = 422; error.data = { verification: fake.v, closet: fake.closet }; throw error; }
    } else { const made = await api('/entries', { method: 'POST', form: job.form }); job.v = made.verification; job.closet = made.closet; }
    job.status = 'entered';
    if (job.usedShot) clearShot();
  } catch (error) {
    job.closet = error.data?.closet || null;
    if (error.status === 422 && error.data?.verification) { job.status = 'rejected'; job.v = error.data.verification; job.message = error.message; }
    else if (error.status === 503) job.status = 'busy';
    else { job.status = 'error'; job.message = error.message || 'That could not be saved.'; }
  }
  if (job.status === 'entered' && !isDemo) await refresh(true).catch(showError); // skipped while the player is busy; the next refresh catches up
  if (closetWatching(job)) { closetVerdict(job); return; }
  job.inSheet = false;
  paintNotices();
  notifyFit(job);
}

// Is the player still looking at C.L.O.S.E.T. for this job? Then the verdict plays in the sheet, not a notice.
const closetWatching = (job) => job.inSheet && S.modal === 'enter-challenge' && S.challengeId === job.challengeId;

function closetVerdict(job) {
  const c = job.closet;
  const unseen = (job.v?.pieces || []).map((piece, index) => (piece.seen ? -1 : index)).filter((index) => index >= 0);
  S.closetScan = {
    entered: () => (job.v?.status === 'pass' ? { verdict: 'verified', line: c?.line || 'Verified.' } : { verdict: 'entered', line: "You're in." }),
    rejected: () => ({ verdict: 'mismatch', line: c?.line || job.message, slots: c?.slots || unseen, unlisted: c?.unlisted || job.v?.unlisted || [] }),
    busy: () => ({ verdict: 'busy', line: c?.line || 'My laser needs a moment. Try again shortly.' }),
    error: () => (c?.verdict === 'photo' ? { verdict: 'photo', line: c.line } : { verdict: 'error', line: c?.line || job.message }),
  }[job.status]();
  URL.revokeObjectURL(job.photo); S.fitJobs = S.fitJobs.filter((row) => row !== job);
  playSfx(S.closetScan.verdict === 'verified' || S.closetScan.verdict === 'entered' ? 'verified' : 'mismatch');
  paintCloset();
}

function paintCalled() {
  const node = root.querySelector('.closet-summon');
  if (node) Idiomorph.morph(node, closetCalled(), { morphStyle: 'outerHTML' });
}

// Repaint only the rack, wardrobe picker, and submit slot; the mirror file input stays untouched so the chosen selfie survives.
function paintCloset({ pickerOnly = false } = {}) {
  if (!pickerOnly) {
    const stage = root.querySelector('[data-closet]'); if (!stage) return;
    Idiomorph.morph(stage, verifyRack(), { morphStyle: 'outerHTML' });
  }
  const picker = root.querySelector('[data-closet-picker]');
  if (picker) Idiomorph.morph(picker, verifyPicker(), { morphStyle: 'outerHTML' });
  if (!pickerOnly) {
    const slot = root.querySelector('[data-closet-form-slot]');
    if (slot) slot.innerHTML = verifySubmitHtml(S.challengeId);
    const count = root.querySelector('[data-verify-rack-count]');
    if (count) count.textContent = `${S.rack.length}/${RACK_MAX} on rack`;
    coachAfterRender();
  }
}

// A tap hangs a piece or takes it off; any change after a verdict clears the rouge so the player can try again.
function toggleRack(id) {
  if (S.closetScan?.verdict === 'scanning' || S.closetScan?.verdict === 'verified' || S.closetScan?.verdict === 'entered' || S.closetScan?.verdict === 'saving-diary') return;
  const removing = S.rack.includes(id);
  if (!removing && S.rack.length >= RACK_MAX) return;
  playSfx('hanger');
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');

  if (removing) {
    const removedCard = root.querySelector(`.verify-slots .verify-card[data-id="${escaped}"]`);
    const removedSlot = removedCard?.closest('.verify-slot') || null;
    const fromRect = removedSlot?.getBoundingClientRect() || null;
    const ghost = removedSlot?.cloneNode(true) || null;
    const oldLefts = new Map();
    root.querySelectorAll('.verify-slots .verify-card.is-filled[data-id]').forEach((card) => {
      if (card.dataset.id !== id) oldLefts.set(card.dataset.id, card.getBoundingClientRect().left);
    });
    const prevAddLeft = root.querySelector('.verify-slots .verify-slot.is-add')?.getBoundingClientRect().left ?? null;
    S.rack = S.rack.filter((row) => row !== id);
    S.closetScan = null;
    paintCloset();
    const shifted = [];
    root.querySelectorAll('.verify-slots .verify-card.is-filled[data-id]').forEach((card) => {
      const prevLeft = oldLefts.get(card.dataset.id);
      if (prevLeft != null) {
        const dx = prevLeft - card.getBoundingClientRect().left;
        if (Math.abs(dx) >= 1) shifted.push({ el: card.closest('.verify-slot'), dx });
      }
    });
    const nextAddSlot = root.querySelector('.verify-slots .verify-slot.is-add');
    if (prevAddLeft != null && nextAddSlot) {
      const dx = prevAddLeft - nextAddSlot.getBoundingClientRect().left;
      if (Math.abs(dx) >= 1) shifted.push({ el: nextAddSlot, dx });
    }
    const trailingEmpty = root.querySelector('.verify-slots .verify-slot.is-empty:last-child');
    const backTarget = root.querySelector(`#rack-${escaped} .verify-w-img`) || root.querySelector(`#rack-${escaped}`);
    animateRackRemove(ghost, fromRect, backTarget, shifted, trailingEmpty);
    return;
  }

  const sourceEl = root.querySelector(`#rack-${escaped} .verify-w-img`) || root.querySelector(`#rack-${escaped}`);
  const fromRect = sourceEl?.getBoundingClientRect() || null;
  const ghost = sourceEl?.cloneNode(true) || null;
  const prevAddLeft = root.querySelector('.verify-slots .verify-slot.is-add')?.getBoundingClientRect().left ?? null;
  S.rack = [...S.rack, id];
  S.closetScan = null;
  paintCloset();
  const targetCard = root.querySelector(`.verify-slots .verify-card[data-id="${escaped}"]`);
  const targetSlot = targetCard?.closest('.verify-slot') || null;
  if (targetSlot) targetSlot.scrollIntoView({ behavior: 'auto', inline: 'nearest', block: 'nearest' });
  const nextAddSlot = root.querySelector('.verify-slots .verify-slot.is-add');
  const shiftedAdd = prevAddLeft != null && nextAddSlot
    ? { el: nextAddSlot, dx: prevAddLeft - nextAddSlot.getBoundingClientRect().left }
    : null;
  if (ghost && fromRect && targetCard) flyToHanger(ghost, fromRect, targetCard, targetSlot, shiftedAdd);
}

const FIT_NOTE = {
  checking: (job) => [t('modals.fitCheckBadgeChecking', 'Checking your fit…'), t('modals.stillChecking', `For ${tDynamic(job.title)}. Keep playing: we'll tell you when it's done.`)],
  entered: (job) => [job.v?.status === 'pass' ? t('modals.badgeVerified', 'Fit verified') : t('modals.fitCheckBadgeEntered', "You're in"), tDynamic(job.title)],
  rejected: (job) => [t('modals.fitCheckBadgeRejected', 'Fit not accepted'), `${tDynamic(job.title)}`],
  busy: () => [t('modals.fitCheckBadgeBusy', 'Verification was busy'), t('modals.fitBusyBody', 'Nothing was saved. Try again in a minute.')],
  error: (job) => [t('modals.badgeRejected', 'Not entered'), tDynamic(job.message)],
};

const FIT_FACE = { checking: EXPRESSIONS.scanning, entered: EXPRESSIONS.correct, rejected: EXPRESSIONS.wrong };

function notifyFit(job) {
  if (!document.hidden || window.Notification?.permission !== 'granted') return;
  const [title, body] = FIT_NOTE[job.status](job);
  try {
    const note = new Notification(`AURA · ${title}`, { body, tag: job.key, icon: '/favicon.png' });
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
  const jobs = S.fitJobs.filter((job) => !closetWatching(job));
  if (!jobs.length) return '';
  const close = (job) => (job.status === 'checking' ? '' : `<button class="fit-notice-close" data-action="dismiss-fit" data-id="${e(job.key)}" aria-label="${e(t('shell.close', 'Dismiss'))}">${I('Close', 15)}</button>`);
  const actions = (job) => ({
    entered: `<button class="link-button" data-modal="fit-result" data-id="${e(job.key)}">${e(t('modals.fitCheckTapView', 'Report'))}</button><button class="link-button" data-action="watch-challenge" data-id="${e(job.challengeId)}">${e(t('verify.goToBattle', 'Go to Battle'))}</button>`,
    rejected: `<button class="link-button" data-modal="fit-result" data-id="${e(job.key)}">${e(t('modals.fitCheckTapView', 'See why'))}</button>`,
    busy: `<button class="link-button" data-action="fit-retry" data-id="${e(job.key)}">${e(t('school.tryAgain', 'Try again'))}</button>`,
  }[job.status] || '');
  return `<div class="fit-notices" role="status" aria-live="polite">${jobs.map((job) => { const [title, line] = FIT_NOTE[job.status](job); return `<article class="fit-notice is-${job.status}" id="${e(job.key)}"><span class="fit-notice-shot"><img src="${e(job.photo)}" alt="">${job.status === 'checking' ? '<i class="scan-line" aria-hidden="true"></i>' : ''}</span>${FIT_FACE[job.status] ? closet2dTag(FIT_FACE[job.status], { kind: 'c2-toast' }) : ''}<div class="fit-notice-copy"><strong>${e(title)}</strong><small>${e(line)}</small><span class="fit-notice-actions">${actions(job)}</span></div>${close(job)}</article>`; }).join('')}</div>`;
}

async function buyCoinPack(packId) {
  if (!packId || S.coinBusyPack) return;
  const c = coinState(S.store);
  const pack = c.packs.find((row) => row.id === packId);
  if (!pack) return;
  if (isDemo) {
    playSfx('confirm');
    applyCoinUpdate({ paid: c.paid + pack.coins, total: c.total + pack.coins });
    toast(`+${pack.coins} Clean Fit ${pack.coins === 1 ? 'coin' : 'coins'} added (demo preview).`);
    return;
  }
  S.coinBusyPack = packId;
  render();
  try {
    const res = await api('/coins/checkout', { method: 'POST', json: { pack_id: packId } });
    if (res?.checkoutUrl) { location.href = res.checkoutUrl; return; }
    toast('Could not open checkout right now.');
  } catch (error) {
    toast(error.message || 'Could not start coin checkout.');
  } finally {
    S.coinBusyPack = '';
    render();
  }
}

async function tidyExistingPiece(itemId) {
  if (!itemId || S.tidyingPieceId) return;
  const c = coinState(S.store);
  if (c.total <= 0) {
    openSheet('coin-shop', null);
    toast('No Clean Fit coins left. Buy a pack or come back tomorrow.');
    return;
  }
  S.tidyingPieceId = itemId;
  S.revealedPieceId = '';
  render();
  let succeeded = false;
  try {
    if (isDemo) {
      await new Promise((done) => setTimeout(done, 1000));
      demoSpendCoin();
      S.store = {
        ...S.store,
        wardrobe: (S.store.wardrobe || []).map((row) => (row.id === itemId ? { ...row, ai_tidy: true } : row)),
      };
      succeeded = true;
      playSfx('confirm');
      toast('Clean Fit photo ready (-1 coin, demo preview).');
      return;
    }
    const res = await api(`/items/${encodeURIComponent(itemId)}/tidy`, { method: 'POST' });
    if (res?.item) {
      S.store = {
        ...S.store,
        wardrobe: (S.store.wardrobe || []).map((row) => (row.id === itemId ? { ...row, image_url: res.item.image_url || row.image_url, ai_tidy: true } : row)),
      };
    }
    if (res?.coins) applyCoinUpdate(res.coins);
    succeeded = true;
    playSfx('confirm');
    toast('Clean Fit studio photo saved.');
  } catch (error) {
    if (error.status === 402) openSheet('coin-shop', null);
    toast(error.message || 'Could not tidy this piece right now.');
  } finally {
    S.tidyingPieceId = '';
    if (succeeded) {
      S.revealedPieceId = itemId;
      setTimeout(() => {
        if (S.revealedPieceId === itemId) { S.revealedPieceId = ''; render(); }
      }, 650);
    }
    render();
  }
}

// Today's fit: a mirror photo keeps the streak and joins the profile gallery. The preview fakes it locally.
async function postMirror(event) {
  event.preventDefault();
  const formNode = event.target; const picked = formNode.querySelector('[name=worn_photo]')?.files?.[0];
  const file = picked || S.mirrorShot;
  if (!file) { toast('Add a mirror photo of today’s outfit.'); return; }
  const kept = S.store.mirrorToday; const before = S.store.streak || 0;
  if (isDemo) {
    const date = new Date().toISOString().slice(0, 10); const photo = { id: `demo-${Date.now()}`, date, image: URL.createObjectURL(file) };
    const streak = kept ? before : before + 1; const reward = 5 * Math.min(Math.max(streak, 1), 7);
    let store = { ...S.store, mirrors: [photo, ...(S.store.mirrors || [])], mirrorToday: true, streak, weekActivity: kept ? S.store.weekActivity : [...(S.store.weekActivity || []), photo] };
    if (!kept) { store = demoGrant(store, 'streak', reward, `streak:${date}`); store.today = { ...store.today, streakPaid: true, streakReward: reward }; }
    S.store = store; if (!picked) clearShot();
    if (tutorialOn() && !S.tutorial.star) saveTutorial({ ...S.tutorial, star: true });
    if (!(S.tutorialActs?.done || []).includes('diary')) S.diaryGuidePending = true;
    dismissSheet(); render(); if (!kept) rewardToast(`+${reward} AURA · Day ${streak}`);
    return;
  }
  await submitting(formNode, async () => {
    const form = new FormData(); form.set('photo', file, file.name || 'mirror.jpg');
    const made = await api('/mirror', { method: 'POST', form });
    if (!picked) clearShot();
    if (tutorialOn() && !S.tutorial.star) saveTutorial({ ...S.tutorial, star: true });
    if (!(S.tutorialActs?.done || []).includes('diary')) S.diaryGuidePending = true;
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
  completeTutorialAct('clash_tags');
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

// Where earned AURA lands: the sidebar ring on desktop, the Me tab on phones.
function auraTarget() {
  const ring = root.querySelector('.meter-ring'); const box = ring?.getBoundingClientRect();
  return box && box.width && box.right > 0 && box.left < window.innerWidth ? ring : root.querySelector('.mobile-tabbar [data-view="Profile"]');
}

// Optimistic: the card goes at once and the request runs behind it; a failure puts it back.
const pendingDeletes = new Map();
function undoRemoveItem(id) {
  const entry = pendingDeletes.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  pendingDeletes.delete(id);
  removing.delete(id);
  if (S.store && !S.store.wardrobe.some((row) => row.id === id)) {
    const next = [...S.store.wardrobe];
    next.splice(Math.min(entry.index, next.length), 0, entry.item);
    S.store = { ...S.store, wardrobe: next };
  }
  render();
  toast(`Kept ${entry.item.name}.`);
}
function removeItem(id) {
  const index = S.store.wardrobe.findIndex((row) => row.id === id);
  const item = index >= 0 ? S.store.wardrobe[index] : null;
  if (!item || removing.has(id)) return;
  removing.add(id); S.store = withoutRemoving(S.store); render();
  const timer = setTimeout(async () => {
    pendingDeletes.delete(id);
    if (isDemo) { removing.delete(id); return; }
    try { await api(`/items/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
    catch (error) {
      if (error.status !== 404) {
        toast(`${item.name} could not be removed: ${error.message}`);
        removing.delete(id);
        S.store = { ...S.store, wardrobe: [...S.store.wardrobe, item] };
        render(); refresh().catch(showError); return;
      }
    }
    removing.delete(id);
    if (!removing.size) refresh(true).catch(showError); // looks counts and catch up quietly
  }, 5000);
  pendingDeletes.set(id, { item, index, timer });
  toast(`Removed ${item.name}.`, '', { action: 'undo-remove-item', id, label: 'Undo', ms: 5000 });
}


// The vote lands in three beats: the chosen card is stamped and lifts while the
// other falls back (CSS on [data-result]), sparks fly off the winner, then the
// next pair is dealt in. The request runs during the stamp, so it adds no wait.
async function castVote(direction) {
  // A second vote during the crown beat fast-forwards it, so the animation never holds the player up.
  if (S.voteBusy) { S.beat?.skip(); return; }
  if (S.tutorialPick || S.commentPick) return; // the last pick's comment (or Skip) comes first
  const pair = getMatchup(); if (!pair) { toast('No open matchups yet.'); return; }
  S.voteBusy = true;
  const side = direction < 0 ? 'left' : 'right';
  const winner = direction < 0 ? pair.left : pair.right;
  const loser = direction < 0 ? pair.right : pair.left;
  const stage = root.querySelector('.duel-stage');
  root.querySelector(direction < 0 ? '.vote-no' : '.vote-yes')?.classList.add('is-firing');
  if (stage) { delete stage.dataset.armed; stage.dataset.result = side; }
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
    await stamp;
    S.voteBusy = false; S.sessionPicks += 1; S.dealIn = true;
    if (pair.practice && tutorialOn() && currentStep()?.key === 'vote') saveTutorial({ ...S.tutorial, clash: CLASH_ROUNDS });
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
    if (stage?.isConnected) { delete stage.dataset.result; delete stage.dataset.armed; }
    toast(error.message); return;
  }
  S.voteBusy = false; S.sessionPicks += 1; S.dealIn = true;
  if (pair.practice && tutorialOn() && currentStep()?.key === 'vote') saveTutorial({ ...S.tutorial, clash: CLASH_ROUNDS });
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

// Click-only voting on the Clash mirrors: 1st click glows, 2nd click on the same mirror chooses it.
root.addEventListener('click', (event) => {
  const card = event.target.closest?.('.duel-stage .duel-card');
  if (!card || event.target.closest?.('button')) return;
  const stage = card.closest('.duel-stage');
  if (!stage || stage.classList.contains('waiting') || S.voteBusy) return;
  const side = card.dataset.side === 'back' ? 'left' : 'right';
  if (stage.dataset.armed !== side) {
    stage.dataset.armed = side;
    return;
  }
  delete stage.dataset.armed;
  castVote(side === 'left' ? -1 : 1);
});

window.addEventListener('keydown', (event) => {
  if (S.view === 'Learn' && !calibrationOpen() && schoolKey(event)) event.preventDefault();
});

// The quiz answers to number keys (1-4); Tab and Enter work as on any buttons.
window.addEventListener('keydown', (event) => {
  if (calibrationOpen() && !event.target.matches?.('input, textarea, select') && calibrationKey(event)) event.preventDefault();
});

window.addEventListener('keydown', (event) => {
  if (S.view !== 'Battle' || S.modal || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!root.querySelector('.duel-stage')) return; // nothing on the stage to judge (the locked scene)
  if (event.target.matches('input,textarea,select')) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); castVote(-1); }
  if (event.key === 'ArrowRight') { event.preventDefault(); castVote(1); }
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('.duel-card')) {
    event.preventDefault();
    castVote(event.target.dataset.side === 'back' ? -1 : 1);
  }
});

function rewardToast(message) {
  const region = root.querySelector('#toast-region'); if (!region) return;
  region.innerHTML = `<div class="toast reward-toast" role="status">${closet2dTag(EXPRESSIONS.correct, { kind: 'c2-toast' })}<span>${e(tDynamic(message))}</span><i class="toast-timer" aria-hidden="true"></i></div>`;
  setTimeout(() => { if (region.isConnected) region.innerHTML = ''; }, 3000);
}

// A toast fired as a sheet closes can lose its region to the closing render, so afterRender puts it back.
let liveToast = null;
function toast(message, mascot = '', undo = null) {
  const region = root.querySelector('#toast-region'); if (!region) return;
  const btn = undo ? `<button type="button" class="toast-undo" data-action="${e(undo.action)}" data-id="${e(undo.id)}">${e(undo.label ? t('shell.undo', undo.label) : t('shell.undo', 'Undo'))}</button>` : '';
  const shown = { html: `<div class="toast" role="status">${mascot ? closet2dTag(mascot, { kind: 'c2-toast' }) : I('Check', 17)}<span>${e(tDynamic(message))}</span>${btn}<i class="toast-timer" aria-hidden="true"></i></div>` };
  liveToast = shown; region.innerHTML = shown.html;
  setTimeout(() => { if (liveToast !== shown) return; liveToast = null; const now = root.querySelector('#toast-region'); if (now) now.innerHTML = ''; }, undo?.ms || 3000);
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

// The sidebar & mobile-bar streak: a wax seal that opens Today's fit (lib/seal.js draws and moves it).
function streakSeal(streak) {
  const kept = keptToday(); const face = sealFace(streak, kept);
  const open = closetOpen(); const count = tCount(streak, 'day', 'day');
  const needsFit = !kept && open;
  const label = streak && kept
    ? t('school.streakInRow', '{days} in a row', { days: count })
    : !open
      ? `${streak ? `${count}. ` : ''}${t('calibration.streakLearn', COPY.streakLearn)}`
      : streak
        ? t('shell.streakDayTitle', '{days}. Post today’s fit to keep it', { n: streak, days: count })
        : t('shell.streakStartTitle', 'Start a streak: post today’s fit');
  const pip = needsFit ? '<i class="seal-pip" aria-hidden="true">+</i>' : '';
  return `<button type="button" class="streak-orbit is-${face.state}${face.gold ? ' is-milestone' : ''}${needsFit ? ' needs-fit' : ''}" ${open ? 'data-modal="daily-fit"' : 'data-view="Learn"'} aria-label="${e(label)}">${sealArt(face.count)}${pip}<small aria-hidden="true">${e(needsFit ? t('modals.dailyFitTitle', 'Today’s fit') : t('school.streak', 'Day Streak'))}</small><span class="seal-bar-label" aria-hidden="true">${e(needsFit ? t('profile.addFit', 'Add fit') : t('school.streak', 'Streak'))}</span></button>`;
}

// The sidebar AURA ring fills whenever the value changes; totals count up on first paint.
function animateDashboard() {
  playStamp(root);
  const ring = root.querySelector('.meter-ring');
  const aura = Number(ring?.dataset.aura || 0);
  const level = Number(ring?.dataset.level ?? 0);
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

window.addEventListener('keydown', (event) => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && event.target.matches('[role="button"][data-action]')) {
    event.preventDefault();
    event.target.click();
    return;
  }
  if (S.modal) trapTab(event, root.querySelector('[role="dialog"]'));
  if (event.key !== 'Escape' || S.modal === 'calibrate') return; // the quiz has no way out but through
  if (S.verifyPickOpen) { animateVerifyOverlayExit(root, 'picker').then(() => { S.verifyPickOpen = false; render(); }); return; }
  if (S.verifyWardrobeOpen) { animateVerifyOverlayExit(root, 'wardrobe').then(() => { S.verifyWardrobeOpen = false; render(); }); return; }
  if (S.modal) closeSheet();
  else if (S.closetMenuOpen || S.clashHubOpen) { S.closetMenuOpen = false; S.clashHubOpen = false; render(); }
  else if (S.closetCalled) dismissCloset();
});
document.addEventListener('click', (event) => {
  if (S.closetMenuOpen && !event.target.closest?.('.closet-call-wrap, .closet-popover-host')) { S.closetMenuOpen = false; render(); }
});

// Sending him away hands focus back to the button that called him.
function dismissCloset() {
  S.closetCalled = false; render();
  root.querySelector('.closet-call')?.focus({ preventScroll: true });
}

// The seven room spotlights scroll up with the page on scrollable views (rAF-batched).
let lampFrame = 0;
function syncLamps() {
  if (lampFrame) return;
  lampFrame = requestAnimationFrame(() => {
    lampFrame = 0;
    const room = document.getElementById('room');
    if (room) room.style.setProperty('--room-scroll', `${window.scrollY || 0}px`);
  });
}
window.addEventListener('scroll', syncLamps, { passive: true });

// Red velvet curtain + C.L.O.S.E.T. opening sequence played once when entering AURA (tap to skip).
function playCurtainIntro() {
  if (S.introDone) return;
  S.introDone = true;
  playSfx('shopBell', { queueIfBlocked: true });
  if (reduced()) return;
  const el = document.createElement('div');
  el.className = 'aura-curtain-intro';
  el.id = 'aura-curtain-intro';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<div class="aura-curtain-half is-left"></div><div class="aura-curtain-half is-right"></div><div class="aura-curtain-crest"><strong>AURA</strong><span>Fit &amp; Clash</span></div><div class="aura-curtain-closet">${closet2dTag(EXPRESSIONS.happy, { play: true, who: 'intro' })}</div>`;
  document.body.appendChild(el);
  const timers = [];
  const finish = () => { timers.forEach(clearTimeout); el.remove(); };
  el.addEventListener('click', finish, { once: true });
  requestAnimationFrame(() => {
    timers.push(setTimeout(() => el.classList.add('is-open'), 180));
    timers.push(setTimeout(() => el.classList.add('is-closet'), 340));
    timers.push(setTimeout(() => el.classList.add('is-done'), 1020));
    timers.push(setTimeout(finish, 1280));
  });
}

pointerEffects(root);
initSwing();
touchTilt(root);

// What the quiz needs from the app: a store that came back from the server, and where to go next.
initCalibration({
  render: () => render(),
  adopt: (next) => { S.store = isDemo ? next : withoutRemoving(stabilizeImages(next, S.store)); },
  toast: (message) => toast(message),
  go: (view) => go(view),
  startTutorial: startTutorialAfterQuiz,
});

function demoAudit(wardrobe) {
  const items = wardrobe || [];
  if (!items.length) return { status: 'empty', line: "An empty archive? Minimalism has gone too far, darling. Upload your staples." };
  const cats = items.reduce((acc, i) => { const c = String(i.category || '').toLowerCase(); acc[c] = (acc[c] || 0) + 1; return acc; }, {});
  if ((cats.top || 0) >= 3 && !cats.bottom) return { status: 'gap', line: `${cats.top} tops and zero trousers or skirts—we're building a house with no foundation, darling.` };
  if (!cats.shoes && ((cats.top || 0) + (cats.dress || 0)) >= 2) return { status: 'gap', line: 'Gorgeous silhouettes, zero shoes. Are we floating down the runway barefoot?' };
  return { status: 'balanced', line: `Balanced capsule across ${items.length} pieces, darling. The foundation holds.` };
}

async function runAuditAction() {
  let res;
  if (!isDemo && S.user) {
    try { res = await api('/closet/audit'); } catch { res = demoAudit(S.store?.wardrobe); }
  } else {
    res = demoAudit(S.store?.wardrobe);
  }
  S.closetDay = null;
  S.closetGreet = { line: res.line, face: res.status === 'balanced' ? 'verified' : 'judging' };
  if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
  render();
}

function demoCritic(selected, wardrobe) {
  if (selected.length < 2) return { ok: false, score: 0, line: 'Pick at least two pieces, darling.' };
  const neutrals = new Set(['black', 'charcoal', 'grey', 'gray', 'white', 'ivory', 'cream', 'beige', 'camel', 'brown', 'navy', 'denim']);
  const isNeutral = (item) => [...neutrals].some((n) => `${item.color || ''} ${item.name || ''}`.toLowerCase().includes(n));
  const allNeutral = selected.every(isNeutral);
  const hasNeutral = selected.some(isNeutral);
  const score = allNeutral ? 92 : hasNeutral ? 88 : 64;
  const swap = !hasNeutral && wardrobe.find((w) => !selected.some((s) => s.id === w.id) && w.category === selected[1]?.category && isNeutral(w));
  const line = score >= 88
    ? `${score}/100 — Neutral-anchored harmony. Effortless cohesion, darling.`
    : swap
      ? `${score}/100 — Two bold shades fighting. Swap ${selected[1].name} for ${swap.name} and thank me later.`
      : `${score}/100 — High-contrast tension, darling. Anchor one piece with a neutral.`;
  return {
    ok: true,
    score,
    line,
    swap: swap ? { replaceId: selected[1].id, replaceName: selected[1].name, withId: swap.id, withName: swap.name } : null,
  };
}

async function runCriticCheck() {
  const ids = S.criticPick || [];
  if (ids.length < 2) return;
  const wardrobe = S.store?.wardrobe || [];
  let res;
  if (!isDemo && S.user) {
    try { res = await api('/closet/critic', { method: 'POST', json: { item_ids: ids } }); } catch { res = null; }
  }
  if (!res) {
    const selected = ids.map((id) => wardrobe.find((w) => w.id === id)).filter(Boolean);
    res = demoCritic(selected, wardrobe);
  }
  S.criticResult = res;
  S.closetDay = null;
  S.closetGreet = { line: res.line, face: res.face || (res.score >= 88 ? 'verified' : res.score >= 74 ? 'ready' : 'judging') };
  if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
  render();
}

async function runHistoryAction(mode = 'auto') {
  const wardrobe = S.store?.wardrobe || [];
  let res;
  if (!isDemo && S.user) {
    try { res = await api(`/closet/history?mode=${encodeURIComponent(mode)}`); } catch { res = null; }
  }
  if (!res) {
    const hero = wardrobe[wardrobe.length - 1];
    res = hero
      ? { kind: 'comeback', itemIds: [hero.id], face: 'ready', line: `Comeback tour for ${hero.name}—it's been gathering dust in the back row.` }
      : { kind: 'none', itemIds: [], face: 'idle', line: 'No pieces in your archive yet, darling.' };
  }
  S.closetDay = res.itemIds?.length ? { turn: 0, itemIds: res.itemIds, line: res.line, reason: res.kind } : null;
  S.closetGreet = { line: res.line, face: res.face || 'ready' };
  if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
  render();
}

// Easter eggs (owner, 2026-12-11): only on Clash with the empty mirror on the wall.
const mirrorSecretOpen = () => S.view === 'Battle' && Boolean(root.querySelector('.arena [data-mirror]'));
let secretTurn = 0;
function mirrorSecret(intent) {
  const turn = ++secretTurn;
  S.closetDay = null;
  if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
  if (intent === 'love') {
    S.closetGreet = { line: 'Of course you do.', face: 'verified' };
    playMenuVoice(menuAudio('mirror_love')); render();
    return;
  }
  // the mirror ponders: a long dramatic pause, then the only possible answer
  S.closetGreet = { line: '…', face: 'judging' }; S.mirrorPondering = true; render();
  setTimeout(() => {
    if (turn !== secretTurn) return;
    S.mirrorPondering = false;
    if (!S.closetCalled) { render(); return; }
    S.closetGreet = { line: '…Me. Obviously. Next question.', face: 'verified' };
    playMenuVoice(menuAudio('mirror_fairest')); render();
  }, 3200);
}

async function runVoiceCommand(cmd) {
  S.closetMenuOpen = false;
  if (!cmd) return;
  if (tutorialOn() && currentStep()?.key === 'closet' && !S.tutorial.closet) saveTutorial({ ...S.tutorial, closet: true });
  if (cmd.intent === 'wake') {
    S.closetDay = null;
    S.closetGreet = lookGreeting() || { line: VOICE_REPLY.wake.line, face: VOICE_REPLY.wake.face };
    if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
    render();
    return;
  }
  if (cmd.intent === 'dismiss') { if (S.closetCalled) sendAway(dismissCloset); return; }
  if ((cmd.intent === 'mirror' || cmd.intent === 'love') && mirrorSecretOpen()) { mirrorSecret(cmd.intent); return; }
  if (cmd.intent === 'navigate' && cmd.view) {
    const NAV_GREET = {
      Wardrobe: ['Your wardrobe, darling. What are we styling?', 'nav_wardrobe'],
      Learn: ['Back to Style School, darling.', 'nav_learn'],
      Battle: ['Right to the Clash runway, darling.', 'nav_battle'],
      Leaderboard: ['Let’s see who’s leading the Hall of Mirrors.', 'nav_leaderboard'],
      Profile: ['Your atelier profile, darling.', 'nav_profile'],
    };
    const wasCalled = S.closetCalled;
    S.closetCalled = true;
    if (!wasCalled) S.closetTurn += 1;
    await go(cmd.view);
    S.closetCalled = true;
    S.closetDay = null;
    const [navLine, navClip] = NAV_GREET[cmd.view] || ['Right this way, darling.', ''];
    S.closetGreet = { line: navLine, face: 'ready' };
    if (navClip) playMenuVoice(menuAudio(navClip));
    render();
    return;
  }
  if (cmd.intent === 'weather') {
    openWeatherModal();
    return;
  }
  if (cmd.intent === 'music') {
    const reply = cmd.action === 'stop' ? stopMusic() : cmd.action === 'prev' ? prevMusic() : nextMusic();
    if (reply.title) showPill(`♪ ${reply.title}`);
    S.closetDay = null; S.closetGreet = { line: reply.line, face: reply.face };
    if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
    render();
    return;
  }
  if (cmd.intent === 'audit') { await runAuditAction(); return; }
  if (cmd.intent === 'history') { await runHistoryAction(cmd.mode || 'auto'); return; }
  if (cmd.intent === 'critic') {
    S.criticMode = true; S.criticPick = []; S.criticResult = null;
    S.closetDay = null;
    S.closetGreet = { line: 'Tap 2–3 pieces in your wardrobe for a CIELAB color verdict, darling.', face: 'ready' };
    playMenuVoice(menuAudio('critic_prompt'));
    if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
    if (S.view !== 'Wardrobe') await go('Wardrobe');
    else render();
    return;
  }
  if (cmd.intent === 'dress') {
    if (cmd.mood || cmd.color || cmd.category) {
      let picked;
      if (!isDemo && S.user) {
        const qs = new URLSearchParams();
        if (cmd.mood) qs.set('mood', cmd.mood);
        if (cmd.color) qs.set('color', cmd.color);
        if (cmd.category) qs.set('category', cmd.category);
        try { picked = await api(`/closet/style?${qs.toString()}`); } catch { picked = null; }
      }
      if (!picked) picked = pickStyledLook(S.store?.wardrobe, cmd);
      S.closetDay = { turn: 0, itemIds: picked.itemIds, line: picked.line, reason: picked.ok ? 'voice' : 'weather_missing' };
      S.closetGreet = { line: picked.line, face: picked.face };
      if (picked.audio) playMenuVoice(picked.audio);
      if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
      render();
    } else {
      clearTimeout(guideReplyTimer);
      S.closetMenuOpen = false;
      S.modal = 'dress-me';
      openDressMe(render);
    }
    return;
  }
  playMenuVoice(VOICE_REPLY.unknown.audio);
  S.closetDay = null;
  S.closetGreet = { line: VOICE_REPLY.unknown.line, face: VOICE_REPLY.unknown.face };
  if (!S.closetCalled) { S.closetCalled = true; S.closetTurn += 1; }
  render();
}

initSfx();
initVoiceCommands(runVoiceCommand, render);
boot().catch((error) => { root.innerHTML = `<div class="auth-loading"><span class="loading-mark">AURA</span><span>${e(error.message || 'Could not open AURA.')}</span></div>`; });
