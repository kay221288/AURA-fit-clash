import QRCode from 'qrcode';
import { hasSupabaseConfig, supabase } from './lib/supabase.js';
import { loadAuraState, subscribeToAura, uploadImage } from './lib/auraApi.js';
import { demoStore, isDemo } from './lib/demoStore.js';
import './styles.css';
import './motion.css';
import './media.css';
import { heroPhoto } from './lib/media.js';
import { S, VIEWS } from './state.js';
import { e, I, sparkle, avatar } from './lib/ui.js';
import { homePage } from './views/home.js';
import { wardrobePage } from './views/wardrobe.js';
import { builderPage } from './views/builder.js';
import { challengesPage } from './views/challenges.js';
import { battlePage, getMatchup } from './views/battle.js';
import { leaderboardPage, historyPage } from './views/ranked.js';
import { profilePage } from './views/profile.js';
import { renderModal } from './views/modals.js';

const root = document.querySelector('#root');
const isActiveView = (label) => S.view === label || (label === 'Explore' && S.view === 'Challenges');
let refreshInFlight = false;
let lastSettleAt = 0;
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

async function refresh(isBackground = false) {
  if (isDemo || !S.user || !supabase || refreshInFlight) return;
  if (isBackground && (S.modal || document.activeElement?.matches('input, textarea, select'))) return;

  refreshInFlight = true;
  try {
    const shouldSettle = !isBackground || Date.now() - lastSettleAt > 60000;
    if (shouldSettle) {
      lastSettleAt = Date.now();
      const { error: settleError } = await supabase.rpc('aura_settle_due_challenges');
      if (settleError) console.warn('Challenge settlement:', settleError.message);
    }

    const rawData = await loadAuraState(S.user);
    const sameUser = S.store?.userId === rawData.userId;
    const data = stabilizeImages(rawData, S.store);
    const nextStore = {
      ...data,
      skippedPairs: sameUser ? S.store.skippedPairs || [] : [],
    };

    const prevSnapshot = S.store ? JSON.stringify(S.store) : '';
    const prevAura = S.store?.auraPoints;
    S.store = nextStore;
    if (prevAura != null && data.auraPoints > prevAura) {
      toast(`Challenge won. +${data.auraPoints - prevAura} AURA.`);
    }

    if (
      S.store.tasteMatch?.unlocked &&
      S.store.tasteMatch.votes >= 20 &&
      S.store.tasteMatch.votes !== S.voteCountSeen &&
      S.store.tasteMatch.votes % 20 === 0
    ) {
      S.voteCountSeen = S.store.tasteMatch.votes;
      S.modal = 'taste';
    }

    if (!isBackground || JSON.stringify(S.store) !== prevSnapshot) {
      render();
    }
  } finally {
    refreshInFlight = false;
  }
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

async function boot() {
  if (isDemo) { S.user = { id: 'demo-user', created_at: '2025-01-05T00:00:00.000Z' }; S.store = demoStore(); render(); return; }
  if (!hasSupabaseConfig) { renderAuth(); return; }
  const { data: { session } } = await supabase.auth.getSession();
  S.user = session?.user || null;
  supabase.auth.onAuthStateChange((_event, nextSession) => {
    S.user = nextSession?.user || null;
    if (S.user) { S.view = 'Home'; refresh().then(subscribe).catch(showError); }
    else { S.store = null; S.view = 'Home'; renderAuth(); }
  });
  if (S.user) { await refresh(); subscribe(); } else renderAuth();
}

function render() {
  if (!S.user || !S.store) { renderAuth(); return; }
  const firstPaint = !S.countersShown;
  const viewChanged = S.lastView !== S.view;
  S.lastView = S.view;
  const animateView = viewChanged && !S.query;
  root.innerHTML = `<div class="app-shell">
    <a class="skip-link" href="#main-content">Skip to content</a>
    ${sidebar(firstPaint)}
    <main class="main-area" id="main-content"><header class="topbar">
      <button class="mobile-menu" data-action="mobile-nav" aria-label="Open menu">${I('Menu', 22)}</button>
      <span class="mobile-brand">AURA <i>Fit &amp; Clash</i></span><div class="topbar-spacer"></div>
      <label class="search-box">${I('Search', 17)}<input id="theme-search" placeholder="Search outfits, styles…" aria-label="Search challenge themes" value="${e(S.query)}"><kbd>⌘ K</kbd></label>
      <button class="spark-button" aria-label="Daily inspiration" data-action="decorative-spark">${sparkle()}</button>
      <button class="avatar-button" data-action="profile" aria-label="Open profile">${avatar(S.store.avatarPath, S.store.name)}</button>
    </header><div class="content-wrap ${animateView ? 'view-enter' : ''}">${renderPage()}</div>${mobileTabs()}</main>
    ${S.modal ? renderModal() : ''}<div id="toast-region" aria-live="polite"></div>
  </div>`;
  bind();
  animateDashboard();
  if (S.view === 'Home') renderQr();
}

function sidebar(firstPaint = false) {
  const nav = VIEWS.map((label) => `<button class="nav-item ${isActiveView(label) ? 'active' : ''}" data-view="${label}" aria-current="${isActiveView(label) ? 'page' : 'false'}">${I(label, 23)}<span>${label}</span></button>`).join('');
  return `<aside class="sidebar ${S.mobileOpen ? 'is-open' : ''} ${firstPaint ? 'is-first' : ''}"><button class="brand-mark" data-view="Home"><span>AURA:</span><em>Fit &amp; Clash</em></button><div class="streak-orbit"><span class="orbit-spark">✦</span><strong data-count="${S.store.streak || 0}">${S.store.streak || 0}</strong><small>Day Streak</small></div><nav class="side-nav" aria-label="Main navigation">${nav}</nav><div class="aura-meter-side"><span class="meter-label">AURA</span><div class="meter-ring" data-aura="${S.store.aura || 0}" style="--aura-pct:${S.countersShown ? S.store.aura || 0 : 0}"><span data-count="${S.store.aura || 0}">${S.countersShown ? S.store.aura || 0 : 0}</span></div><small>/ 100</small><div class="meter-wave" aria-hidden="true">${'<i></i>'.repeat(11)}</div><p>STYLE IS AN ATTITUDE.</p></div><div class="sidebar-bottom"><button data-action="sign-out">${I('Profile', 17)} Sign out</button></div></aside>`;
}

function mobileTabs() {
  return `<nav class="mobile-tabbar" aria-label="Main navigation">${VIEWS.map((label) => `<button class="${isActiveView(label) ? 'active' : ''}" data-view="${label}" aria-current="${isActiveView(label) ? 'page' : 'false'}">${I(label, 21)}<span>${label}</span></button>`).join('')}</nav>`;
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
  if (!hasSupabaseConfig && !isDemo) {
    root.innerHTML = `<main class="auth-shell"><section class="auth-screen setup-screen"><div class="auth-card"><span class="eyebrow">WELCOME TO AURA</span><h2>Connect Supabase to start.</h2><p>Copy <code>.env.example</code> to <code>.env.local</code>, add your project URL and publishable key, then restart the dev server.</p><div class="auth-demo-note">Previewing the interface only? Run with <code>VITE_DEMO=1</code>.</div></div></section></main>`;
    return;
  }
  root.innerHTML = `<main class="auth-shell"><section class="auth-screen"><div class="auth-art"><div class="auth-portrait-placeholder" aria-hidden="true"><img class="auth-photo editorial" src="${heroPhoto}" alt="" width="1000" height="1400"><span>✦</span></div><div class="auth-art-copy"><span class="eyebrow">YOUR STYLE, YOUR STORY</span><h1>Discover.<br><em>Style.</em> Battle.</h1><p>A DIGITAL WARDROBE<br>AND FASHION COMMUNITY</p></div></div><div class="auth-card"><span class="eyebrow">WELCOME TO AURA</span><h2>Your style starts here.</h2><p>Sign in to build your wardrobe, enter a challenge, and vote with the community.</p><div class="auth-tabs"><button class="active" data-auth-mode="signup">Create account</button><button data-auth-mode="login">Sign in</button></div><form id="auth-form" class="form-stack">${S.authMode !== 'login' ? `<label>Your name<input name="display_name" required autocomplete="name" placeholder="How should we call you?"></label>` : ''}<label>Email<input name="email" type="email" required autocomplete="email" placeholder="you@example.com"></label><label>Password<input name="password" type="password" required minlength="8" autocomplete="${S.authMode === 'login' ? 'current-password' : 'new-password'}" placeholder="At least 8 characters"></label><div class="auth-error" id="auth-error" hidden></div><button class="button primary auth-submit" type="submit">${S.authMode === 'login' ? 'Sign in to AURA' : 'Create my AURA account'} ${I('Arrow', 15)}</button></form><div class="auth-demo-note">Your wardrobe and vote history stay connected to your account on every device.</div></div></section></main>`;
  root.querySelectorAll('[data-auth-mode]').forEach((button) => button.addEventListener('click', () => { S.authMode = button.dataset.authMode; renderAuth(); }));
  root.querySelector('#auth-form')?.addEventListener('submit', authSubmit);
}

async function authSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget); const button = event.currentTarget.querySelector('button[type=submit]');
  button.disabled = true; button.textContent = 'One moment…';
  try {
    const email = String(form.get('email')); const password = String(form.get('password'));
    const result = S.authMode === 'login'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { data: { display_name: String(form.get('display_name') || '').trim() } } });
    if (result.error) throw result.error;
    if (S.authMode === 'signup' && !result.data.session) {
      const error = root.querySelector('#auth-error'); error.hidden = false; error.textContent = 'Check your email to verify your account, then sign in.'; button.disabled = false; button.innerHTML = 'Create my AURA account';
    }
  } catch (error) { const box = root.querySelector('#auth-error'); box.hidden = false; box.textContent = error.message || 'Could not sign in.'; button.disabled = false; button.innerHTML = `${S.authMode === 'login' ? 'Sign in to AURA' : 'Create my AURA account'} ${I('Arrow', 15)}`; }
}

function bind() {
  root.querySelectorAll('[data-view]').forEach((node) => node.addEventListener('click', () => { S.view = node.dataset.view === 'Explore' ? 'Challenges' : node.dataset.view; if (S.view === 'Wardrobe') S.filter = 'All pieces'; if (S.view === 'Leaderboard') S.filter = 'All themes'; S.mobileOpen = false; S.query = ''; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  root.querySelectorAll('[data-modal]').forEach((node) => node.addEventListener('click', () => { S.modal = node.dataset.modal; render(); }));
  root.querySelectorAll('[data-filter]').forEach((node) => node.addEventListener('click', () => { S.filter = node.dataset.filter; render(); }));
  root.querySelectorAll('[data-action]').forEach((node) => node.addEventListener('click', actionClick));
  root.querySelector('#theme-search')?.addEventListener('input', (event) => {
    S.query = event.target.value;
    if (S.searchTimer) clearTimeout(S.searchTimer);
    S.searchTimer = setTimeout(() => {
      S.view = 'Challenges';
      render();
      const input = root.querySelector('#theme-search');
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    }, 220);
  });
  root.querySelector('#add-item-form')?.addEventListener('submit', addWardrobeItem);
  root.querySelector('#new-challenge-form')?.addEventListener('submit', createChallenge);
  root.querySelector('#enter-challenge-form')?.addEventListener('submit', enterChallenge);
  root.querySelector('#profile-form')?.addEventListener('submit', updateProfile);
  root.querySelector('#outfit-name')?.addEventListener('input', (event) => { S.builder = S.builder || { name: '', items: [] }; S.builder.name = event.target.value; });
  root.querySelector('#critique-text')?.addEventListener('input', (event) => { if (S.activeCritique) S.activeCritique.body = event.target.value; });
  const strip = root.querySelector('.week-strip');
  if (strip) {
    const canScroll = strip.scrollWidth > strip.clientWidth + 1;
    root.querySelectorAll('[data-action="week-left"], [data-action="week-right"]').forEach((button) => { button.disabled = !canScroll; });
  }
  const hero = root.querySelector('.home-hero');
  if (hero && window.matchMedia('(hover: hover) and (pointer: fine)').matches && !prefersReducedMotion()) {
    hero.addEventListener('pointermove', (event) => {
      const box = hero.getBoundingClientRect();
      hero.style.setProperty('--px', ((event.clientX - box.left) / box.width - .5).toFixed(3));
      hero.style.setProperty('--py', ((event.clientY - box.top) / box.height - .5).toFixed(3));
    });
    hero.addEventListener('pointerleave', () => { hero.style.setProperty('--px', 0); hero.style.setProperty('--py', 0); });
  }
  if (S.view === 'Battle') bindSwipe();
}

async function actionClick(event) {

  const node = event.currentTarget;
  const action = node.dataset.action;
  const id = node.dataset.id;
  if (action === 'close-modal') {
    if (node.classList.contains('modal-backdrop') && event.target !== node) return;
    S.modal = '';
    render();
  }
  else if (action === 'mobile-nav') { S.mobileOpen = !S.mobileOpen; render(); }
  else if (action === 'profile') { S.view = 'Profile'; render(); }
  else if (action === 'sign-out') {
    if (isDemo) { toast('Sign out is disabled in design preview mode.'); return; }
    await supabase.auth.signOut();
  }
  else if (action === 'decorative-spark') { }
  else if (action === 'vote-left') castVote(-1, node);
  else if (action === 'vote-right') castVote(1, node);
  else if (action === 'toggle-piece') { S.builder = S.builder || { name: '', items: [] }; S.builder.items = S.builder.items.includes(id) ? S.builder.items.filter((item) => item !== id) : [...S.builder.items, id]; render(); }
  else if (action === 'save-outfit') saveOutfit();
  else if (action === 'enter-challenge') { S.challengeId = id; S.modal = 'enter-challenge'; render(); }
  else if (action === 'critique-tag') { const tag = node.dataset.tag; if (S.activeCritique) { S.activeCritique.tags = S.activeCritique.tags.includes(tag) ? S.activeCritique.tags.filter((x) => x !== tag) : [...S.activeCritique.tags, tag]; render(); } }
  else if (action === 'critique-skip') { S.activeCritique = null; render(); }
  else if (action === 'save-critique') saveCritique();
  else if (action === 'remove-item') removeItem(id);
  else if (action === 'week-left' || action === 'week-right') { const strip = root.querySelector('.week-strip'); if (!strip) return; const step = strip.querySelector('.week-card')?.getBoundingClientRect().width || 90; strip.scrollBy({ left: action === 'week-left' ? -(step + 9) * 2 : (step + 9) * 2, behavior: 'smooth' }); }
}

const liveOnly = () => { if (!isDemo) return true; toast('Connect Supabase to save changes in design preview.'); return false; };

async function addWardrobeItem(event) {
  if (!liveOnly()) return;
  event.preventDefault(); const form = new FormData(event.currentTarget); const button = event.currentTarget.querySelector('[type=submit]'); button.disabled = true;
  try {
    const imageFile = form.get('image'); const imagePath = imageFile?.size ? await uploadImage(imageFile, S.user.id, 'wardrobe') : null;
    const { error } = await supabase.rpc('aura_add_item', { p_name: String(form.get('name')).trim(), p_category: String(form.get('category')), p_color: String(form.get('color') || '').trim() || null, p_image_url: imagePath });
    if (error) throw error; S.modal = ''; await refresh(); toast('Added to your wardrobe.');
  } catch (error) { toast(error.message || 'This piece could not be saved.'); button.disabled = false; }
}

async function saveOutfit() {
  if (!liveOnly()) return;
  const name = root.querySelector('#outfit-name')?.value?.trim() || ''; const pieces = S.builder?.items || [];
  if (!pieces.length) { toast('Choose at least one piece from your wardrobe.'); return; }
  const { error } = await supabase.rpc('aura_save_outfit', { p_name: name || 'Untitled look', p_item_ids: pieces });
  if (error) { toast(error.message); return; } S.builder = { name: '', items: [] }; await refresh(); toast('Look saved from pieces you own.');
}

async function createChallenge(event) {
  if (!liveOnly()) return;
  event.preventDefault(); const form = new FormData(event.currentTarget);
  const { error } = await supabase.rpc('aura_create_challenge', { p_title: String(form.get('title')).trim(), p_theme: String(form.get('theme')).toLowerCase(), p_ends_at: new Date(Date.now() + 7 * 86400000).toISOString() });
  if (error) { toast(error.message); return; } S.modal = ''; await refresh(); toast('Your 1v1 challenge is open.');
}

async function enterChallenge(event) {
  if (!liveOnly()) return;
  event.preventDefault(); const form = new FormData(event.currentTarget); const outfitId = form.get('outfit_id');
  if (!outfitId && !form.getAll('item_ids').length) { toast('Choose at least one piece from your wardrobe.'); return; }
  const { error } = await supabase.rpc('aura_submit_challenge_entry', { p_clash_id: S.challengeId, p_outfit_id: outfitId || null, p_item_ids: outfitId ? null : form.getAll('item_ids'), p_outfit_name: String(form.get('outfit_name') || '').trim() || null });
  if (error) { toast(error.message); return; } S.modal = ''; await refresh(); toast('Your wardrobe look is in.');
}

async function updateProfile(event) {
  if (!liveOnly()) return;
  event.preventDefault(); const form = new FormData(event.currentTarget); const username = String(form.get('username')).trim(); const avatarFile = form.get('avatar');
  try {
    const avatarPath = avatarFile?.size ? await uploadImage(avatarFile, S.user.id, 'avatar') : null;
    const { error } = await supabase.rpc('aura_update_profile', { p_username: username, p_avatar_path: avatarPath }); if (error) throw error;
    S.modal = ''; await refresh(); toast('Profile saved.');
  } catch (error) { toast(error.message || 'Profile could not be saved.'); }
}

async function saveCritique() {
  if (!liveOnly()) return;
  if (!S.activeCritique) return; const body = root.querySelector('#critique-text')?.value?.trim() || null;
  const { error } = await supabase.rpc('aura_add_vote_critique', { p_vote_id: S.activeCritique.voteId, p_tags: S.activeCritique.tags, p_body: body });
  if (error) { toast(error.message); return; } S.activeCritique = null; await refresh(); toast('Critique saved.');
}

async function removeItem(id) {
  if (isDemo) { S.store = { ...S.store, wardrobe: S.store.wardrobe.filter((item) => item.id !== id) }; render(); toast('Wardrobe piece removed.'); return; }
  const { error } = await supabase.from('items').delete().eq('id', id).eq('user_id', S.user.id);
  if (error) { toast(error.message); return; } await refresh(); toast('Wardrobe piece removed.');
}

async function castVote(direction, anchor) {
  if (S.voteBusy) return; const pair = getMatchup(); if (!pair) { toast('No open matchups yet. Join a challenge in Explore.'); return; }
  const pressed = anchor || root.querySelector(direction < 0 ? '.vote-no' : '.vote-yes');
  const pressRect = pressed?.getBoundingClientRect();
  S.voteBusy = true;
  const winner = direction < 0 ? pair.left : pair.right;
  if (isDemo) {
    const voteId = `demo-vote-${Date.now()}`;
    S.store = {
      ...S.store,
      votes: [...S.store.votes, pair.pairKey],
      voteHistory: [{ id: voteId, winnerId: winner.id, winner: winner.name, loser: (direction < 0 ? pair.right : pair.left).name, winnerPieces: winner.pieces, date: Date.now(), visibleUntil: Date.now() + 604800000, feedback: null }, ...S.store.voteHistory],
    };
    S.activeCritique = { voteId, tags: [], body: '' };
    S.voteBusy = false;
    await new Promise((done) => setTimeout(done, 170));
    render();
    sparkBurst(pressRect);
    toast(`Voted for ${winner.name}.`);
    return;
  }
  const { data, error } = await supabase.rpc('aura_cast_vote', { p_left: pair.left.id, p_right: pair.right.id, p_winner: winner.id });
  S.voteBusy = false;
  if (error) { toast(error.message); return; }
  S.activeCritique = { voteId: data.id, tags: [], body: '' };
  sparkBurst(pressRect);
  await refresh();
}

function bindSwipe() {
  const stage = root.querySelector('.duel-stage'); if (!stage || stage.classList.contains('waiting')) return;
  stage.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('.duel-card')) return; S.touch = { x: event.clientX, y: event.clientY, time: performance.now() }; stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', (event) => {
    if (!S.touch) return; S.drag = event.clientX - S.touch.x; stage.style.setProperty('--drag-x', `${S.drag}px`); stage.dataset.drag = S.drag > 0 ? 'right' : 'left';
  });
  const finish = (event) => {
    if (!S.touch) return; const dx = event.clientX - S.touch.x; const duration = performance.now() - S.touch.time; const flick = Math.abs(dx) > 55 && duration < 190;
    if (Math.abs(dx) > 120 || flick) { stage.classList.add('swipe-out'); castVote(dx < 0 ? -1 : 1); } else { stage.classList.remove('swipe-out'); stage.dataset.drag = 'none'; }
    S.touch = null; S.drag = 0; setTimeout(() => { if (stage.isConnected) { stage.style.removeProperty('--drag-x'); stage.dataset.drag = 'none'; stage.classList.remove('swipe-out'); } }, 150);
  };
  stage.addEventListener('pointerup', finish); stage.addEventListener('pointercancel', finish);
}

window.addEventListener('keydown', (event) => {
  if (S.view !== 'Battle' || S.modal || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target.matches('input,textarea,select')) return;
  if (event.key === 'ArrowLeft') { event.preventDefault(); castVote(-1); }
  if (event.key === 'ArrowRight') { event.preventDefault(); castVote(1); }
});

function renderQr() {
  const box = root.querySelector('#aura-qr'); if (!box) return;
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (isLocal) { box.innerHTML = '<span class="qr-not-live">LINK<br>AFTER<br>DEPLOY</span>'; return; }
  QRCode.toDataURL(location.origin, { margin: 0, width: 96, color: { dark: '#171211', light: '#f8eee9' } }).then((src) => { if (box.isConnected) box.innerHTML = `<img alt="QR code to open AURA Fit &amp; Clash" src="${src}">`; }).catch(() => { });
}

function toast(message) {
  const region = root.querySelector('#toast-region'); if (!region) return; region.innerHTML = `<div class="toast" role="status">${I('Check', 17)}${e(message)}<i class="toast-timer" aria-hidden="true"></i></div>`; setTimeout(() => { if (region.isConnected) region.innerHTML = ''; }, 3200);
}
function showError(error) { toast(error?.message || 'Something went wrong.'); }

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// first paint: the meter fills and the totals count up once
function animateDashboard() {
  const ring = root.querySelector('.meter-ring');
  const numbers = [...root.querySelectorAll('[data-count]')];
  if (!ring && !numbers.length) return;
  if (S.countersShown) return;
  S.countersShown = true;
  const aura = Number(ring?.dataset.aura || 0);
  if (prefersReducedMotion()) {
    ring?.style.setProperty('--aura-pct', String(aura));
    numbers.forEach((el) => { el.textContent = String(Number(el.dataset.count || 0)); });
    return;
  }
  const duration = 1000;
  const start = performance.now();
  if (ring) ring.style.setProperty('--aura-pct', '0');
  numbers.forEach((el) => { el.textContent = '0'; });
  const step = (now) => {
    const progress = Math.max(0, Math.min(1, (now - start) / duration));
    const eased = 1 - Math.pow(1 - progress, 3);
    if (ring) ring.style.setProperty('--aura-pct', (aura * eased).toFixed(1));
    numbers.forEach((el) => { el.textContent = String(Math.round(Number(el.dataset.count || 0) * eased)); });
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// the vote lands as an ink stamp: a ring of sparks out of the pressed button
function sparkBurst(rect) {
  if (!rect || prefersReducedMotion()) return;
  const layer = document.createElement('div');
  layer.className = 'spark-layer';
  layer.setAttribute('aria-hidden', 'true');
  const tones = ['#fbe3e3', '#f5b9c3', '#c33a5a', '#fff4ee'];
  for (let index = 0; index < 12; index += 1) {
    const angle = (Math.PI * 2 * index) / 12 + Math.random() * .3;
    const distance = 54 + Math.random() * 52;
    const spark = document.createElement('span');
    spark.className = 'spark-particle';
    spark.textContent = index % 3 === 0 ? '✦' : '·';
    spark.style.setProperty('--x', `${rect.left + rect.width / 2}px`);
    spark.style.setProperty('--y', `${rect.top + rect.height / 2}px`);
    spark.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
    spark.style.setProperty('--dy', `${Math.sin(angle) * distance}px`);
    spark.style.setProperty('--size', `${8 + Math.random() * 10}px`);
    spark.style.setProperty('--scale', (0.5 + Math.random()).toFixed(2));
    spark.style.setProperty('--rot', `${Math.round(Math.random() * 220 - 110)}deg`);
    spark.style.setProperty('--tone', tones[index % tones.length]);
    spark.style.animationDelay = `${Math.random() * 60}ms`;
    layer.appendChild(spark);
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 1000);
}

document.addEventListener('click', (event) => {
  if (!S.mobileOpen) return;
  if (event.target.closest('.sidebar') || event.target.closest('[data-action="mobile-nav"]')) return;
  S.mobileOpen = false;
  render();
});

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (S.modal) { S.modal = ''; render(); }
  else if (S.mobileOpen) { S.mobileOpen = false; render(); }
});

boot().catch((error) => { root.innerHTML = `<div class="auth-loading"><span class="loading-mark">AURA</span><span>${e(error.message || 'Could not open AURA.')}</span></div>`; });
