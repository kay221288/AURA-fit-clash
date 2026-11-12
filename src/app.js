import QRCode from 'qrcode';
import { hasSupabaseConfig, supabase } from './lib/supabase.js';
import { loadAuraState, subscribeToAura, uploadImage } from './lib/auraApi.js';
import './styles.css';

const root = document.querySelector('#root');
const VIEWS = ['Home', 'Wardrobe', 'Battle', 'Explore', 'Profile'];
const iconPaths = {
  Home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V10Z"/>',
  Wardrobe: '<path d="m12 3 8 4-2 4-3-2v12H9V9L6 11 4 7l8-4Z"/><path d="M9 9c1 2 5 2 6 0"/>',
  Battle: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4ZM8 6H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4M12 13v5m-4 3h8m-7 0v-3h6v3"/>',
  Explore: '<circle cx="12" cy="12" r="9"/><path d="m15.6 8.4-2.4 5.1-4.8 2.1 2.2-5 5-2.2Z"/>',
  Profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.4-4 3.6-6 8-6s7.6 2 8 6H4Z"/>',
  Search: '<circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  Arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  Check: '<path d="m5 12 4 4L19 6"/>',
  Plus: '<path d="M12 5v14M5 12h14"/>',
  Close: '<path d="m6 6 12 12M18 6 6 18"/>',
  Trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4Zm0 2H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4m-4 3v4m-4 2h8m-7 0v-2h6v2"/>',
};

const S = {
  user: null,
  authMode: 'signup',
  view: 'Home',
  store: null,
  filter: 'All pieces',
  query: '',
  modal: '',
  touch: null,
  drag: 0,
  voteBusy: false,
  mobileOpen: false,
  searchTimer: null,
  subscription: null,
  refreshTimer: null,
  voteCountSeen: 0,
};
const e = (value = '') => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const I = (name, size = 20, extra = '') => `<svg class="icon ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || ''}</svg>`;
const sparkle = (className = '') => `<svg class="sparkle ${className}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0 14.6 9.4 24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6L12 0Z"/></svg>`;
const garmentSvg = (kind = 'top') => {
  const forms = {
    top: '<path d="m17 5 7-3 7 3 6 6-5 4-3-3v20H12V12l-3 3-5-4 6-6 7 4Z"/><path d="M17 5c0 4 2 6 7 6s7-2 7-6"/>',
    bottom: '<path d="M14 4h20l-2 28H12L9 10l5-6Z"/><path d="M14 4v5h20V4M15 14h18"/>',
    dress: '<path d="m18 4 6-2 6 2 3 8-4 3 7 16H10l7-16-4-3 5-8Z"/><path d="m18 4 6 7 6-7M15 15h18"/>',
    shoes: '<path d="M7 20c6 0 9-9 12-9 2 0 3 6 8 8l9 3c3 1 4 5 1 7H8c-5 0-7-3-6-6l1-2c1-1 2-1 4-1Z"/><path d="m17 17 3 2m3-1 3 2"/>',
    outerwear: '<path d="m17 4 7-2 7 2 7 7-4 5-4-3v19H11V13l-4 3-4-5 7-7 7 4Z"/><path d="m18 4 6 8 6-8-6 28-6-28Z"/>',
    accessory: '<path d="M8 13h32l-3 19H11L8 13Z"/><path d="M16 14V9a8 8 0 0 1 16 0v5"/>',
  };
  return `<svg class="garment" viewBox="0 0 48 38" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${forms[kind] || forms.top}</svg>`;
};
const iconKind = (category = '') => ({ top: 'top', bottom: 'bottom', dress: 'dress', shoes: 'shoes', outerwear: 'outerwear', accessory: 'accessory' })[category.toLowerCase()] || 'top';
const dateKey = (value) => new Date(value).toISOString().slice(0, 10);

function getMatchup() {
  const data = S.store;
  if (!data) return null;
  const entries = data.entries.filter((entry) => entry.user_id !== data.userId && (!entry.challenge_ends_at || new Date(entry.challenge_ends_at).getTime() > Date.now()));
  const pairs = [];
  for (let i = 0; i < entries.length; i += 1) for (let j = i + 1; j < entries.length; j += 1) {
    if (entries[i].challenge_id !== entries[j].challenge_id || entries[i].challenge_status !== 'voting') continue;
    const pairKey = [entries[i].id, entries[j].id].sort().join(':');
    if (data.votes.includes(pairKey) || (data.skippedPairs || []).includes(pairKey)) continue;
    pairs.push({ left: entries[i], right: entries[j], pairKey });
  }
  pairs.sort((a, b) => ((a.left.matches || 0) + (a.right.matches || 0)) - ((b.left.matches || 0) + (b.right.matches || 0))
    || Math.abs((a.left.elo || 1000) - (a.right.elo || 1000)) - Math.abs((b.left.elo || 1000) - (b.right.elo || 1000)));
  return pairs[0] || null;
}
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
  if (!S.user || !supabase || refreshInFlight) return;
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
    S.store = nextStore;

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
  if (S.subscription) supabase.removeChannel(S.subscription);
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
  root.innerHTML = `<div class="app-shell">
    ${sidebar()}
    <main class="main-area"><header class="topbar">
      <button class="mobile-menu" data-action="mobile-nav" aria-label="Open menu">${I('Wardrobe', 22)}</button>
      <span class="mobile-brand">AURA <i>Fit &amp; Clash</i></span><div class="topbar-spacer"></div>
      <label class="search-box">${I('Search', 17)}<input id="theme-search" placeholder="Search outfits, styles..." aria-label="Search challenge themes" value="${e(S.query)}"><kbd>⌘ K</kbd></label>
      <button class="spark-button" aria-label="Daily inspiration" data-action="decorative-spark">${sparkle()}</button>
      <button class="avatar-button" data-action="profile" aria-label="Open profile">${avatar(S.store.avatarPath, S.store.name)}</button>
    </header><div class="content-wrap">${renderPage()}</div>${mobileTabs()}</main>
    ${S.modal ? renderModal() : ''}<div id="toast-region" aria-live="polite"></div>
  </div>`;
  bind();
  if (S.view === 'Home') renderQr();
}

function sidebar() {
  const nav = VIEWS.map((label) => `<button class="nav-item ${S.view === label || (label === 'Explore' && S.view === 'Challenges') ? 'active' : ''}" data-view="${label}">${I(label, 23)}<span>${label}</span></button>`).join('');
  return `<aside class="sidebar ${S.mobileOpen ? 'is-open' : ''}"><button class="brand-mark" data-view="Home"><span>AURA:</span><em>Fit &amp; Clash</em></button><div class="streak-orbit"><span class="orbit-spark">✦</span><strong>${S.store.streak || 0}</strong><small>Day Streak</small></div><nav class="side-nav" aria-label="Main navigation">${nav}</nav><div class="aura-meter-side"><span class="meter-label">AURA</span><div class="meter-ring"><span>${S.store.aura || 0}</span></div><small>/ 100</small><div class="meter-wave" aria-hidden="true">${'<i></i>'.repeat(11)}</div><p>STYLE IS AN ATTITUDE.</p></div><div class="sidebar-bottom"><button data-action="sign-out">${I('Profile', 17)} Sign out</button></div></aside>`;
}

function mobileTabs() {
  return `<nav class="mobile-tabbar" aria-label="Main navigation">${VIEWS.map((label) => `<button class="${S.view === label || (label === 'Explore' && S.view === 'Challenges') ? 'active' : ''}" data-view="${label}">${I(label, 21)}<span>${label}</span></button>`).join('')}</nav>`;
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

function homePage() {
  const days = weekDays();
  const activity = new Map((S.store.weekActivity || []).map((day) => [day.date, day]));
  const used = S.store.wardrobe;
  return `<section class="home-hero">
    <div class="hero-copy"><div class="hero-mast"><span>AURA: <i>Fit &amp; Clash</i></span><i class="mast-line"></i></div><h1><span>Discover.</span><em>Style.</em><b>Battle.</b></h1><p class="hero-desc">YOUR DIGITAL WARDROBE<br>AND FASHION BATTLE APP</p><button class="button primary explore-now" data-view="Explore">EXPLORE NOW ${I('Arrow', 18)}</button><span class="hero-inline-star">✦</span></div>
    <div class="hero-collage" aria-hidden="true"><div class="paper-shard shard-one"></div><div class="paper-shard shard-two"></div><div class="hero-portrait-placeholder"><div class="placeholder-halo"></div><svg viewBox="0 0 440 520"><path class="silhouette-hair" d="M98 492c11-94 3-154 6-226 2-53 18-137 118-143 98-6 125 75 117 165-7 77 9 137 30 204H98Z"/><ellipse class="silhouette-face" cx="224" cy="139" rx="73" ry="92"/><path class="silhouette-neck" d="M181 210h85l24 74-65 67-65-67 21-74Z"/><path class="silhouette-coat" d="m180 232 45 117-104 28 17 133h191l17-133-104-28 44-117-40-22h-37l-29 22Z"/></svg><span class="placeholder-label">YOUR EDITORIAL<br>PHOTO GOES HERE</span></div><div class="hero-black-card"><span>BOLD<br>FASHION</span><i></i></div><div class="hero-swatch"></div><div class="hero-side-note"><span>✦</span><small>STYLE<br>IS AN ATTITUDE.</small></div><div class="hero-join"><span class="qr-pattern" id="aura-qr"><i>AURA</i></span><small>SCAN TO JOIN<br>AURA</small></div><div class="hero-large-star">✦</div></div>
  </section>
  <section class="streak-section"><div class="section-heading"><span class="section-spark">✦</span><h2>YOUR WEEKLY OUTFIT STREAK</h2><i class="section-rule"></i><span class="streak-count">${I('Trophy', 18)} ${S.store.streak || 0} Days</span></div><div class="streak-layout"><div class="week-carousel"><button class="carousel-arrow" data-action="week-left" aria-label="Previous week">‹</button><div class="week-strip">${days.map((day) => { const hit = activity.get(day.iso); return `<div class="week-card ${day.today ? 'today' : ''} ${hit ? 'completed' : ''}"><div class="week-photo ${hit?.image ? 'has-photo' : ''}" ${hit?.image ? `style="background-image:linear-gradient(0deg,#140f0e66,transparent 60%),url('${e(hit.image)}')"` : ''}><span class="day-label">${day.label}</span>${hit ? `<b class="day-check">${I('Check', 14)}</b>` : ''}<div class="mini-look">${garmentSvg(day.index % 2 ? 'outerwear' : 'dress')}</div></div></div>`; }).join('')}</div><button class="carousel-arrow" data-action="week-right" aria-label="Next week">›</button></div><button class="battle-promo" data-view="Battle"><span class="promo-copy"><small>THE COMMUNITY VOTE</small><strong>FASHION<br>BATTLE</strong><em>Which look wins?</em><span class="promo-cta">JOIN NOW ${I('Arrow', 15)}</span></span><div class="promo-look promo-look-a">${garmentSvg('outerwear')}</div><div class="promo-look promo-look-b">${garmentSvg('dress')}</div><span class="promo-versus">VS</span></button></div></section>
  <section class="wardrobe-preview"><div class="section-heading"><h2>WARDROBE</h2><i class="section-rule"></i><button class="text-link" data-view="Wardrobe">VIEW ALL ${I('Arrow', 14)}</button></div><div class="wardrobe-row">${used.slice(0, 8).map((item) => wardrobeTile(item)).join('')}<button class="add-tile" data-view="Wardrobe">${I('Plus', 27)}<span>Add item</span></button></div></section>
  <div class="home-greeting"><span>✦</span> ${S.store.name ? `Welcome back, ${e(S.store.name)}.` : 'Your next great look is waiting.'}<button data-view="Profile">YOUR WEEK IN STYLE ${I('Arrow', 14)}</button></div>`;
}

function weekDays() {
  const now = new Date(); const today = (now.getUTCDay() + 6) % 7; const monday = new Date(now); monday.setUTCDate(now.getUTCDate() - today);
  return Array.from({ length: 7 }, (_, index) => { const date = new Date(monday); date.setUTCDate(monday.getUTCDate() + index); return { label: date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), iso: dateKey(date), today: index === today, index }; });
}

function wardrobeTile(item) {
  return `<article class="wardrobe-tile" title="${e(item.name)}"><div class="garment-stage ${e(item.icon)}">${item.image_url ? `<img class="item-photo" src="${e(item.image_url)}" alt="${e(item.name)}">` : garmentSvg(iconKind(item.category))}</div><span class="item-count">${item.count || 0}</span><small>${e(item.name)}</small></article>`;
}

function wardrobePage() {
  const selected = S.filter === 'All pieces' ? S.store.wardrobe : S.store.wardrobe.filter((item) => item.category === S.filter);
  return `<div class="page wardrobe-page"><div class="page-header"><div><span class="eyebrow">YOUR PERSONAL ARCHIVE</span><h1>My Wardrobe</h1><p>Everything you own, ready to style.</p></div><div class="page-actions"><button class="button outline" data-view="Outfit Builder">Build a look</button><button class="button primary" data-modal="add-item">${I('Plus', 16)} Add a piece</button></div></div><div class="wardrobe-toolbar"><div class="filter-pills">${['All pieces', 'Top', 'Bottom', 'Dress', 'Shoes', 'Outerwear', 'Accessory'].map((name) => `<button class="${S.filter === name ? 'chosen' : ''}" data-filter="${e(name)}">${e(name)}</button>`).join('')}</div><span>${S.store.wardrobe.length} pieces</span></div><div class="wardrobe-grid">${selected.map((item) => `<article class="wardrobe-card"><div class="wardrobe-visual ${e(item.icon)}">${item.image_url ? `<img class="wardrobe-photo" src="${e(item.image_url)}" alt="${e(item.name)}">` : garmentSvg(iconKind(item.category))}<span class="category-chip">${e(item.category)}</span><button class="dots-button" data-action="remove-item" data-id="${e(item.id)}" aria-label="Remove ${e(item.name)}">${I('Close', 18)}</button></div><div class="wardrobe-card-info"><div><strong>${e(item.name)}</strong><small>${e(item.color || 'Everyday favorite')}</small></div><span class="owned-count">${item.count || 0} looks</span></div></article>`).join('')}${selected.length ? '' : `<div class="empty-state">${sparkle()}<strong>Your wardrobe starts here.</strong><span>Add a few pieces, then build a look from what you own.</span><button class="button primary" data-modal="add-item">Add your first piece ${I('Arrow', 15)}</button></div>`}</div><div class="wardrobe-footer"><button class="button primary" data-view="Outfit Builder">Continue to Outfit Builder ${I('Arrow', 15)}</button></div></div>`;
}

function builderPage() {
  const outfit = S.builder || { name: '', items: [] };
  const picked = S.store.wardrobe.filter((item) => outfit.items.includes(item.id));
  return `<div class="page"><div class="page-header"><div><span class="eyebrow">BUILT FROM YOUR CLOSET</span><h1>Outfit Builder</h1><p>Every look starts with pieces you already own.</p></div><button class="button primary" data-action="save-outfit">Save look ${I('Arrow', 16)}</button></div><div class="builder-layout"><section class="builder-canvas"><div class="canvas-top"><span>YOUR LOOK</span><span>${picked.length} pieces selected</span></div><input class="look-name-input" id="outfit-name" maxlength="60" value="${e(outfit.name || '')}" placeholder="Name your look" aria-label="Look name"><div class="look-composition">${picked.length ? picked.map((item) => `<div class="selected-piece ${e(item.icon)}">${item.image_url ? `<img src="${e(item.image_url)}" alt="">` : garmentSvg(iconKind(item.category))}<small>${e(item.name)}</small><button data-action="toggle-piece" data-id="${e(item.id)}" aria-label="Remove ${e(item.name)}">${I('Close', 14)}</button></div>`).join('') : `<div class="empty-composition">${sparkle()}<strong>Build your next favorite</strong><span>Pick pieces from the wardrobe below.</span></div>`}</div><div class="owned-only">${I('Check', 17)} Your wardrobe only · ownership is checked when you save</div></section><section class="builder-pieces"><div class="subsection-head"><h2>Choose your pieces</h2><span>${S.store.wardrobe.length} items</span></div><div class="piece-picker">${S.store.wardrobe.map((item) => `<button class="picker-piece ${outfit.items.includes(item.id) ? 'picked' : ''}" data-action="toggle-piece" data-id="${e(item.id)}"><div class="picker-visual ${e(item.icon)}">${item.image_url ? `<img src="${e(item.image_url)}" alt="">` : garmentSvg(iconKind(item.category))}<span>${outfit.items.includes(item.id) ? I('Check', 15) : I('Plus', 15)}</span></div><strong>${e(item.name)}</strong><small>${e(item.category)}</small></button>`).join('')}</div></section></div></div>`;
}

function challengesPage() {
  const query = S.query.trim().toLowerCase();
  const list = S.store.challenges.filter((challenge) => challenge.status !== 'settled' && (!query || `${challenge.title} ${challenge.theme}`.toLowerCase().includes(query)));
  return `<div class="page"><div class="page-header"><div><span class="eyebrow">THE STYLE ARENA</span><h1>Challenge Lobby</h1><p>Find your next theme, or start a one-on-one duel.</p></div><button class="button primary" data-modal="new-challenge">${I('Plus', 16)} Create a duel</button></div><div class="challenge-feature"><div><span class="eyebrow">THIS WEEK’S EDIT</span><h2>Style that feels like you.</h2><p>Enter a community challenge with an outfit made only from pieces in your own wardrobe.</p><button class="button light" data-view="Outfit Builder">Build an outfit ${I('Arrow', 15)}</button></div><span class="feature-art" aria-hidden="true">✦</span></div><div class="subsection-head lobby-title"><h2>Open challenges</h2><span>${list.length} to explore</span></div><div class="challenge-list">${list.map((challenge) => { const entered = S.store.entries.some((entry) => entry.challenge_id === challenge.id && entry.user_id === S.store.userId); const full = challenge.entry_count >= challenge.max_entries; const disabled = entered || full || challenge.status !== 'open'; const label = entered ? 'Your look is in' : full || challenge.status === 'voting' ? 'Battle is live' : 'Enter a look'; return `<article class="challenge-card"><div class="challenge-symbol">${sparkle()}</div><div class="challenge-detail"><span class="eyebrow">${e(challenge.theme)} · ${challenge.type === 'duel' ? '1V1 DUEL' : 'COMMUNITY CHALLENGE'}</span><h3>${e(challenge.title)}</h3><div class="challenge-meta"><span>${I('Trophy', 15)} ${e(challenge.prize)}</span><span>${I('Profile', 15)} ${e(challenge.entries)}</span><span>${I('Arrow', 15)} ${e(challenge.time)}</span></div></div><button class="button outline" data-action="enter-challenge" data-id="${e(challenge.id)}" ${disabled ? 'disabled' : ''}>${label} ${I('Arrow', 15)}</button></article>`; }).join('') || `<div class="empty-state">${sparkle()}<strong>No open challenges match yet.</strong><span>Create a duel to get the community started.</span><button class="button primary" data-modal="new-challenge">Create a duel ${I('Arrow', 15)}</button></div>`}</div>${settledSection()}
  </div>`;
}

function outfitBoard(entry, side) {
  const pieces = (entry.pieces || []).slice(0, 4);
  const place = pieces.length ? pieces.map((piece) => `<span class="board-piece">${piece.image_url ? `<img src="${e(piece.image_url)}" alt="">` : garmentSvg(iconKind(piece.category))}<small>${e(piece.name)}</small></span>`).join('') : `<span class="board-neutral">${garmentSvg('outerwear')}<small>Look details</small></span>`;
  return `<article class="duel-card duel-card-${side}" data-side="${side}" aria-label="${e(entry.name)} outfit"><div class="duel-image"><span class="look-number">${e(entry.number)}</span><span class="tag-chip">${e(entry.theme)}</span><div class="fit-board">${place}</div><div class="fit-board-label">AURA LOOK</div></div><div class="duel-card-foot"><span class="voter-avatar">${e((entry.name || '?')[0].toUpperCase())}</span><div><strong>${e(entry.name)}</strong><small>${e(entry.outfit)}</small></div><span class="elo-tag">${entry.matches >= 5 ? entry.elo : '—'}</span></div></article>`;
}

function battlePage() {
  const pair = getMatchup();
  const left = pair?.left || { id: '', name: 'Look one', number: '#—', outfit: 'Waiting for entries', theme: 'Community', pieces: [] };
  const right = pair?.right || { id: '', name: 'Look two', number: '#—', outfit: 'Waiting for entries', theme: 'Community', pieces: [] };
  const live = Boolean(pair);
  const crit = S.activeCritique;
  const top = [...S.store.entries].sort((a, b) => b.elo - a.elo).slice(0, 3);
  const taste = S.store.tasteMatch || { unlocked: false, votes: 0, match_percent: null };
  const next = Math.max(0, 20 - (taste.votes || 0));
  return `<div class="page battle-page"><section class="battle-heading"><div><h1><span>Fit Clash</span><em>Battle</em></h1><p>Swipe. Vote. <strong>Crown the best fit.</strong></p><i class="heading-swish"></i><span class="title-star">✦</span></div><div class="battle-top-meta"><span class="live-pill"><i></i> ${live ? 'LIVE NOW' : 'WAITING FOR ENTRIES'}</span><span>${sparkle()} Community vote</span></div></section>
    <div class="battle-layout"><section class="battle-zone"><div class="round-callout"><span class="callout-spark">✦</span><div><strong>Round ${Math.floor((S.store.voteHistory.length % 3) + 1)} / 3</strong><small>${live ? 'Fashion Battle is live now!' : 'The next battle begins when a duel fills.'}</small></div><span class="round-counter">${S.store.voteHistory.length + 1}<small>YOUR VOTE</small></span></div><div class="live-note">${I('Trophy', 20)}<span>Fashion Battle<br>is live now!</span></div>
      <div class="duel-stage ${live ? '' : 'waiting'}" data-drag="none">${live ? `<div class="ghost-card ghost-one"></div><div class="ghost-card ghost-two"></div>${outfitBoard(left, 'back')}${outfitBoard(right, 'front')}` : `<div class="ghost-card ghost-one"></div><div class="ghost-card ghost-two"></div>${outfitBoard(left, 'back')}${outfitBoard(right, 'front')}<div class="empty-battle-overlay"><strong>Your next matchup is warming up.</strong><span>Find an open duel in Explore.</span><button class="button primary" data-view="Explore">Explore challenges ${I('Arrow', 14)}</button></div>`}<div class="vs-burst"><i></i>VS</div><span class="vote-stamp vote-stamp-left">LOOK 01</span><span class="vote-stamp vote-stamp-right">LOOK 02</span></div>
<div class="vote-actions"><button class="vote-no" data-action="vote-left" aria-label="Vote for left outfit" ${live ? '' : 'disabled'}>${I('Close', 38)}</button><button class="vote-yes" data-action="vote-right" aria-label="Vote for right outfit" ${live ? '' : 'disabled'}>${sparkle()}</button></div>      <div class="swipe-instruction"><span></span>${sparkle()}<em>Swipe to choose</em>${sparkle()}<span></span></div><p class="swipe-subtitle"><span>Left swipe · Look 01</span><i></i><span>Right swipe · Look 02</span></p>
      ${crit ? `<div class="feedback-card glass-panel"><div><strong>Quick critique</strong><small>Leave a note for the look you voted for.</small></div><div class="critique-tags">${['Color', 'Fit', 'Theme'].map((tag) => `<button data-action="critique-tag" data-tag="${tag.toLowerCase()}" class="${crit.tags.includes(tag.toLowerCase()) ? 'selected' : ''}">${tag}</button>`).join('')}<button class="skip-feedback" data-action="critique-skip">Skip</button></div><textarea id="critique-text" rows="2" maxlength="300" placeholder="What made this look work? (optional)"></textarea><button class="button primary" data-action="save-critique">Send critique ${I('Arrow', 14)}</button></div>` : ''}
      <button class="critique-link" data-view="Vote History">Your votes &amp; winners ${I('Arrow', 14)}</button>
    </section><aside class="battle-side-rail"><div class="swipe-annotation"><strong>Swipe toward<br>the look you prefer.</strong><svg viewBox="0 0 110 70" aria-hidden="true"><path d="M105 5C89 47 56 63 9 54"/><path d="m21 42-13 12 17 5"/></svg></div><button class="top-picks-card" data-view="Leaderboard"><div class="top-picks-head">${sparkle()}<span>Top Picks</span><span class="top-pick-chevron">›</span></div><div class="top-pick-images">${top.length ? top.map((entry) => `<div class="top-pick-mini">${miniEntry(entry)}</div>`).join('') : '<div class="top-pick-mini neutral">✦</div><div class="top-pick-mini neutral">✦</div><div class="top-pick-mini neutral">✦</div>'}</div><div class="top-pick-foot">WEEKLY COMMUNITY PICKS ${I('Arrow', 14)}</div></button><div class="taste-card glass-panel">${I('Trophy', 26)}<div><p>Be the most stylish<br>and earn more AURA!</p><small>${!taste.unlocked ? `${next} votes to unlock Taste Match` : taste.match_percent == null ? 'Need 3+ crowd votes per pair' : `Taste Match ${taste.match_percent}%`}</small></div><div class="taste-progress"><span style="width:${Math.min(100, (taste.votes || 0) * 5)}%"></span></div></div></aside></div>
  </div>`;
}

function miniEntry(entry) {
  const pieces = entry.pieces || [];
  return `<div class="mini-fit">${pieces.slice(0, 2).map((piece) => garmentSvg(iconKind(piece.category))).join('') || sparkle()}</div><small>${e(entry.name)}</small>`;
}

function challengesOptions() { return S.store.challenges.filter((row) => row.status !== 'settled'); }

function leaderboardPage() {
  const themes = ['All themes', ...new Set(S.store.entries.map((entry) => entry.theme))];
  const rows = S.store.entries.filter((entry) => S.filter === 'All themes' || entry.theme === S.filter).sort((a, b) => b.elo - a.elo);
  return `<div class="page"><div class="page-header"><div><span class="eyebrow">THE STYLE RANKING</span><h1>Leaderboard</h1><p>The most loved looks, ranked by the community.</p></div></div><div class="filter-pills leaderboard-filter">${themes.map((theme) => `<button class="${S.filter === theme ? 'chosen' : ''}" data-filter="${e(theme)}">${e(theme)}</button>`).join('')}</div><div class="leaderboard-list">${rows.map((entry, index) => `<article class="leader-row"><span class="rank-number ${index < 3 ? 'podium' : ''}">${String(index + 1).padStart(2, '0')}</span><div class="leader-avatar">${entry.pieces?.slice(0, 1).map((piece) => garmentSvg(iconKind(piece.category))).join('') || sparkle()}</div><div class="leader-details"><strong>${e(entry.name)}</strong><small>${e(entry.outfit)} · ${e(entry.theme)}</small></div><div class="leader-stat"><strong>${entry.matches >= 5 ? entry.elo : '—'}</strong><small>${entry.matches >= 5 ? 'ELO rating' : `${5 - entry.matches} matches to rank`}</small></div><span class="leader-crown">${index < 3 ? '✦' : ''}</span></article>`).join('') || `<div class="empty-state">${sparkle()}<strong>No looks ranked yet.</strong><span>Join a challenge to make the board.</span></div>`}</div><p class="threshold-note"><span class="info-icon">i</span> Leaderboard rank appears after an entry reaches 5 matches.</p></div>`;
}

function historyPage() {
  const votes = S.store.voteHistory || [];
  return `<div class="page"><div class="page-header"><div><span class="eyebrow">YOUR PERSONAL RECAP</span><h1>Vote history</h1><p>The looks you crowned in the last 7 days.</p></div><span class="rolling-badge">${I('Arrow', 16)} Rolling 7 days</span></div><div class="history-summary"><div><span class="eyebrow">VOTES CAST</span><strong>${votes.length}</strong></div><div><span class="eyebrow">LOOKS CROWNED</span><strong>${new Set(votes.map((vote) => vote.winnerId)).size}</strong></div><div><span class="eyebrow">AURA METER</span><strong>${S.store.aura || 0}<small> / 100</small></strong></div></div><div class="history-list">${votes.length ? votes.map((vote) => `<article class="history-row"><div class="leader-avatar">${vote.winnerPieces?.map((piece) => garmentSvg(iconKind(piece.category))).join('') || sparkle()}</div><div class="history-winner"><span class="eyebrow">YOUR WINNER</span><strong>${e(vote.winner)}</strong><small>Beat ${e(vote.loser)}</small></div><span class="history-date">${new Date(vote.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span><span class="winner-crown">✦</span>${vote.feedback ? `<span class="history-feedback">${e(vote.feedback)} critique</span>` : ''}</article>`).join('') : `<div class="empty-state">${sparkle()}<strong>Your next favorite is one vote away.</strong><span>Recent votes stay here for seven days.</span></div>`}</div></div>`;
}

function profilePage() {
  const results = S.store.settledResults || [];
  return `<div class="page profile-page"><div class="page-header"><div><span class="eyebrow">YOUR STYLE, YOUR STORY</span><h1>Profile</h1><p>A little progress, a lot of personal style.</p></div><button class="button outline" data-action="sign-out">Sign out</button></div><div class="profile-card"><div class="profile-cover"><span>✦ AURA MEMBER SINCE ${new Date(S.user.created_at).getFullYear()}</span></div><div class="profile-main"><div class="profile-avatar">${avatar(S.store.avatarPath, S.store.name)}</div><div class="profile-names"><h2>${e(S.store.name || 'AURA member')}</h2><span>Style is an attitude.</span></div><button class="button outline small" data-modal="edit-profile">Edit profile</button></div><div class="profile-stats"><div><span class="eyebrow">AURA METER</span><strong>${S.store.aura || 0}<small> / 100</small></strong><div class="meter-track"><i style="width:${S.store.aura || 0}%"></i></div><p>+25 AURA for every challenge win. Progress wraps at 100.</p></div><div><span class="eyebrow">DAILY STREAK</span><strong>${S.store.streak || 0}<small> days</small></strong><p>Log an item or look each day to keep your streak.</p></div><div><span class="eyebrow">VOTES CAST</span><strong>${S.store.voteHistory.length}</strong><p>Your eye for style is growing.</p></div></div></div><div class="subsection-head profile-subhead"><h2>Settled results</h2><button class="text-link" data-view="Vote History">VOTE HISTORY ${I('Arrow', 14)}</button></div><div class="settled-list">${results.length ? results.map((row) => `<article class="settled-card"><div class="settled-icon">${I('Trophy', 22)}</div><div><strong>${e(row.challenge)}</strong><small>Winner: ${e(row.winner)}</small></div></article>`).join('') : `<div class="settled-card"><div class="settled-icon">${I('Trophy', 22)}</div><div><strong>No settled results yet</strong><small>Your challenge wins and AURA rewards will show up here.</small></div></div>`}</div><button class="text-link profile-history-link" data-view="Vote History">OPEN 7-DAY VOTE HISTORY ${I('Arrow', 14)}</button></div>`;
}

function settledSection() {
  const results = S.store.settledResults || [];
  return results.length ? `<div class="subsection-head lobby-title"><h2>Recently settled</h2></div><div class="challenge-list">${results.slice(0, 3).map((row) => `<article class="settled-card"><div class="settled-icon">${I('Trophy', 21)}</div><div><strong>${e(row.challenge)}</strong><small>Winner: ${e(row.winner)}</small></div></article>`).join('')}</div>` : '';
}

function avatar(path, name = '') {
  if (path) return `<img src="${e(path)}" alt="">`;
  return `<span class="avatar-initials" aria-hidden="true">${e(name ? name.trim().slice(0, 1).toUpperCase() : 'A')}</span>`;
}

function renderAuth() {
  root.innerHTML = `<main class="auth-shell"><section class="auth-screen"><div class="auth-art"><div class="auth-portrait-placeholder" aria-hidden="true">${garmentSvg('dress')}<span>✦</span></div><div class="auth-art-copy"><span class="eyebrow">YOUR STYLE, YOUR STORY</span><h1>Discover.<br><em>Style.</em> Battle.</h1><p>A DIGITAL WARDROBE<br>AND FASHION COMMUNITY</p></div></div><div class="auth-card"><span class="eyebrow">WELCOME TO AURA</span><h2>Your style starts here.</h2><p>Sign in to build your wardrobe, enter a challenge, and vote with the community.</p><div class="auth-tabs"><button class="active" data-auth-mode="signup">Create account</button><button data-auth-mode="login">Sign in</button></div><form id="auth-form" class="form-stack">${S.authMode !== 'login' ? `<label>Your name<input name="display_name" required autocomplete="name" placeholder="How should we call you?"></label>` : ''}<label>Email<input name="email" type="email" required autocomplete="email" placeholder="you@example.com"></label><label>Password<input name="password" type="password" required minlength="8" autocomplete="${S.authMode === 'login' ? 'current-password' : 'new-password'}" placeholder="At least 8 characters"></label><div class="auth-error" id="auth-error" hidden></div><button class="button primary auth-submit" type="submit">${S.authMode === 'login' ? 'Sign in to AURA' : 'Create my AURA account'} ${I('Arrow', 15)}</button></form><div class="auth-demo-note">Your wardrobe and vote history stay connected to your account on every device.</div></div></section></main>`;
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

function renderModal() {
  if (S.modal === 'taste') return `<div class="modal-backdrop" data-action="close-modal"><section class="summary-modal" data-stop><button class="modal-close" data-action="close-modal" aria-label="Close">${I('Close')}</button><span class="eyebrow">YOUR EYE FOR STYLE</span><h2>20 votes. Nice eye.</h2><p>Taste Match compares your picks with the crowd on pairs that have at least three votes.</p><div class="taste-number">${S.store.tasteMatch.match_percent == null ? '—' : S.store.tasteMatch.match_percent}<span>${S.store.tasteMatch.match_percent == null ? '' : '%'}</span></div><p>${S.store.tasteMatch.match_percent == null ? 'Your votes are waiting for more crowd ratings on each pair.' : 'Your picks are lining up with the community.'}</p><button class="button primary" data-action="close-modal">Back to the battle ${I('Arrow', 16)}</button></section></div>`;
  if (S.modal === 'add-item') return `<div class="modal-backdrop" data-action="close-modal"><section class="form-modal" data-stop><button class="modal-close" data-action="close-modal" aria-label="Close">${I('Close')}</button><span class="eyebrow">MAKE IT YOURS</span><h2>Add to your wardrobe</h2><form class="form-stack" id="add-item-form"><label>Piece name<input name="name" required maxlength="80" placeholder="e.g. Vintage leather jacket"></label><div class="form-row"><label>Category<select name="category" required>${['top', 'bottom', 'dress', 'shoes', 'outerwear', 'accessory'].map((x) => `<option value="${x}">${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select></label><label>Color<input name="color" maxlength="50" placeholder="e.g. Burgundy"></label></div><label class="file-field">Item photo (optional)<input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label><div class="tidy-note">${sparkle()}<span><strong>Tidy Check</strong> keeps this piece connected to your wardrobe before you can use it in an outfit.</span></div><button class="button primary" type="submit">Save piece ${I('Arrow', 16)}</button></form></section></div>`;
  if (S.modal === 'new-challenge') return `<div class="modal-backdrop" data-action="close-modal"><section class="form-modal" data-stop><button class="modal-close" data-action="close-modal">${I('Close')}</button><span class="eyebrow">SET THE THEME</span><h2>Create a 1v1 duel</h2><form class="form-stack" id="new-challenge-form"><label>Challenge name<input name="title" required maxlength="80" placeholder="e.g. Denim after dark"></label><label>Theme<select name="theme"><option>Night out</option><option>Street style</option><option>Everyday</option><option>Color story</option></select></label><div class="tidy-note">${I('Trophy', 16)}<span>The duel locks after two outfits join, then moves to voting.</span></div><button class="button primary" type="submit">Create challenge ${I('Arrow', 16)}</button></form></section></div>`;
  if (S.modal === 'enter-challenge') {
    const challenge = S.store.challenges.find((row) => row.id === S.challengeId);
    return `<div class="modal-backdrop" data-action="close-modal"><section class="form-modal entry-modal" data-stop><button class="modal-close" data-action="close-modal" aria-label="Close">${I('Close')}</button><span class="eyebrow">${e(challenge?.theme || 'CHALLENGE ENTRY')}</span><h2>Style your entry</h2><p class="modal-intro">Pick clothes from your wardrobe, or enter a look you already saved.</p><form class="form-stack" id="enter-challenge-form">${S.store.outfits.length ? `<label>Saved outfit (optional)<select name="outfit_id"><option value="">Choose pieces below instead</option>${S.store.outfits.map((outfit) => `<option value="${e(outfit.id)}">${e(outfit.name)}</option>`).join('')}</select></label>` : ''}<div class="entry-piece-header"><strong>Your wardrobe</strong><span>${S.store.wardrobe.length} pieces</span></div><div class="entry-piece-picker">${S.store.wardrobe.map((item) => `<label class="entry-piece"><input type="checkbox" name="item_ids" value="${e(item.id)}"><span class="entry-piece-image">${item.image_url ? `<img src="${e(item.image_url)}" alt="">` : garmentSvg(iconKind(item.category))}</span><span><strong>${e(item.name)}</strong><small>${e(item.category)}</small></span></label>`).join('') || `<div class="empty-inline">Add clothes to your wardrobe before entering a challenge.</div>`}</div><label>Look name<input name="outfit_name" maxlength="60" placeholder="e.g. Night out in burgundy"></label><div class="tidy-note">${I('Check', 16)}<span>Only clothes in your own wardrobe can be entered. AURA checks ownership, duplicate entries, challenge deadline, and capacity when you submit.</span></div><button class="button primary" type="submit" ${S.store.wardrobe.length || S.store.outfits.length ? '' : 'disabled'}>Enter this look ${I('Arrow', 16)}</button></form></section></div>`;
  }
  if (S.modal === 'edit-profile') return `<div class="modal-backdrop" data-action="close-modal"><section class="form-modal" data-stop><button class="modal-close" data-action="close-modal">${I('Close')}</button><span class="eyebrow">YOUR STYLE, YOUR STORY</span><h2>Edit profile</h2><form class="form-stack" id="profile-form"><label>Display name<input name="username" required maxlength="40" value="${e(S.store.name)}"></label><label>Avatar photo<input type="file" name="avatar" accept="image/png,image/jpeg,image/webp"></label><button class="button primary" type="submit">Save profile ${I('Arrow', 16)}</button></form></section></div>`;
  return '';
}

function bind() {
  root.querySelectorAll('[data-view]').forEach((node) => node.addEventListener('click', () => { S.view = node.dataset.view === 'Explore' ? 'Challenges' : node.dataset.view; if (S.view === 'Wardrobe') S.filter = 'All pieces'; if (S.view === 'Leaderboard') S.filter = 'All themes'; S.mobileOpen = false; S.query = ''; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  root.querySelectorAll('[data-modal]').forEach((node) => node.addEventListener('click', () => { S.modal = node.dataset.modal; render(); }));
  root.querySelectorAll('[data-filter]').forEach((node) => node.addEventListener('click', () => { S.filter = node.dataset.filter; render(); }));
  root.querySelectorAll('[data-action]').forEach((node) => node.addEventListener('click', actionClick));
  root.querySelector('#theme-search')?.addEventListener('input', (event) => { S.query = event.target.value; if (S.searchTimer) clearTimeout(S.searchTimer); S.searchTimer = setTimeout(() => { S.view = 'Challenges'; render(); }, 250); });
  root.querySelector('#add-item-form')?.addEventListener('submit', addWardrobeItem);
  root.querySelector('#new-challenge-form')?.addEventListener('submit', createChallenge);
  root.querySelector('#enter-challenge-form')?.addEventListener('submit', enterChallenge);
  root.querySelector('#profile-form')?.addEventListener('submit', updateProfile);
  root.querySelector('#outfit-name')?.addEventListener('input', (event) => { S.builder = S.builder || { name: '', items: [] }; S.builder.name = event.target.value; });
  root.querySelector('#critique-text')?.addEventListener('input', (event) => { if (S.activeCritique) S.activeCritique.body = event.target.value; });
  if (S.view === 'Battle') bindSwipe();
}

async function actionClick(event) {

  const node = event.currentTarget;
  const action = node.dataset.action;
  const id = node.dataset.id;
  if (action === 'close-modal') {
    if (node.classList.contains('modal-backdrop') && event.target.closest('[data-stop]')) return;
    S.modal = '';
    render();
  }
  if (action === 'close-modal') { if (event.target.closest('[data-stop]')) return; S.modal = ''; render(); }
  if (action === 'mobile-nav') { S.mobileOpen = !S.mobileOpen; render(); }
  if (action === 'profile') { S.view = 'Profile'; render(); }
  if (action === 'sign-out') { await supabase.auth.signOut(); }
  if (action === 'decorative-spark') { }
  if (action === 'vote-left') castVote(-1);
  if (action === 'vote-right') castVote(1);
  if (action === 'toggle-piece') { S.builder = S.builder || { name: '', items: [] }; S.builder.items = S.builder.items.includes(id) ? S.builder.items.filter((item) => item !== id) : [...S.builder.items, id]; render(); }
  if (action === 'save-outfit') saveOutfit();
  if (action === 'enter-challenge') { S.challengeId = id; S.modal = 'enter-challenge'; render(); }
  if (action === 'critique-tag') { const tag = node.dataset.tag; if (S.activeCritique) { S.activeCritique.tags = S.activeCritique.tags.includes(tag) ? S.activeCritique.tags.filter((x) => x !== tag) : [...S.activeCritique.tags, tag]; render(); } }
  if (action === 'critique-skip') { S.activeCritique = null; render(); }
  if (action === 'save-critique') saveCritique();
  if (action === 'remove-item') removeItem(id);
  if (action === 'week-left' || action === 'week-right') { const strip = root.querySelector('.week-strip'); strip?.scrollBy({ left: action === 'week-left' ? -180 : 180, behavior: 'smooth' }); }
}

async function addWardrobeItem(event) {
  event.preventDefault(); const form = new FormData(event.currentTarget); const button = event.currentTarget.querySelector('[type=submit]'); button.disabled = true;
  try {
    const imageFile = form.get('image'); const imagePath = imageFile?.size ? await uploadImage(imageFile, S.user.id, 'wardrobe') : null;
    const { error } = await supabase.rpc('aura_add_item', { p_name: String(form.get('name')).trim(), p_category: String(form.get('category')), p_color: String(form.get('color') || '').trim() || null, p_image_url: imagePath });
    if (error) throw error; S.modal = ''; await refresh(); toast('Added to your wardrobe.');
  } catch (error) { toast(error.message || 'This piece could not be saved.'); button.disabled = false; }
}

async function saveOutfit() {
  const name = root.querySelector('#outfit-name')?.value?.trim() || ''; const pieces = S.builder?.items || [];
  if (!pieces.length) { toast('Choose at least one piece from your wardrobe.'); return; }
  const { error } = await supabase.rpc('aura_save_outfit', { p_name: name || 'Untitled look', p_item_ids: pieces });
  if (error) { toast(error.message); return; } S.builder = { name: '', items: [] }; await refresh(); toast('Look saved from pieces you own.');
}

async function createChallenge(event) {
  event.preventDefault(); const form = new FormData(event.currentTarget);
  const { error } = await supabase.rpc('aura_create_challenge', { p_title: String(form.get('title')).trim(), p_theme: String(form.get('theme')).toLowerCase(), p_ends_at: new Date(Date.now() + 7 * 86400000).toISOString() });
  if (error) { toast(error.message); return; } S.modal = ''; await refresh(); toast('Your 1v1 challenge is open.');
}

async function enterChallenge(event) {
  event.preventDefault(); const form = new FormData(event.currentTarget); const outfitId = form.get('outfit_id');
  if (!outfitId && !form.getAll('item_ids').length) { toast('Choose at least one piece from your wardrobe.'); return; }
  const { error } = await supabase.rpc('aura_submit_challenge_entry', { p_clash_id: S.challengeId, p_outfit_id: outfitId || null, p_item_ids: outfitId ? null : form.getAll('item_ids'), p_outfit_name: String(form.get('outfit_name') || '').trim() || null });
  if (error) { toast(error.message); return; } S.modal = ''; await refresh(); toast('Your wardrobe look is in.');
}

async function updateProfile(event) {
  event.preventDefault(); const form = new FormData(event.currentTarget); const username = String(form.get('username')).trim(); const avatarFile = form.get('avatar');
  try {
    const avatarPath = avatarFile?.size ? await uploadImage(avatarFile, S.user.id, 'avatar') : null;
    const { error } = await supabase.rpc('aura_update_profile', { p_username: username, p_avatar_path: avatarPath }); if (error) throw error;
    S.modal = ''; await refresh(); toast('Profile saved.');
  } catch (error) { toast(error.message || 'Profile could not be saved.'); }
}

async function saveCritique() {
  if (!S.activeCritique) return; const body = root.querySelector('#critique-text')?.value?.trim() || null;
  const { error } = await supabase.rpc('aura_add_vote_critique', { p_vote_id: S.activeCritique.voteId, p_tags: S.activeCritique.tags, p_body: body });
  if (error) { toast(error.message); return; } S.activeCritique = null; await refresh(); toast('Critique saved.');
}

async function removeItem(id) {
  const { error } = await supabase.from('items').delete().eq('id', id).eq('user_id', S.user.id);
  if (error) { toast(error.message); return; } await refresh(); toast('Wardrobe piece removed.');
}

async function castVote(direction) {
  if (S.voteBusy) return; const pair = getMatchup(); if (!pair) { toast('No open matchups yet. Join a challenge in Explore.'); return; }
  S.voteBusy = true;
  const winner = direction < 0 ? pair.left : pair.right;
  const { data, error } = await supabase.rpc('aura_cast_vote', { p_left: pair.left.id, p_right: pair.right.id, p_winner: winner.id });
  S.voteBusy = false;
  if (error) { toast(error.message); return; }
  S.activeCritique = { voteId: data.id, tags: [], body: '' }; await refresh();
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
  const region = root.querySelector('#toast-region'); if (!region) return; region.innerHTML = `<div class="toast" role="status">${I('Check', 17)}${e(message)}</div>`; setTimeout(() => { if (region.isConnected) region.innerHTML = ''; }, 3200);
}
function showError(error) { toast(error?.message || 'Something went wrong.'); }

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-stop]')) return;
  if (event.target.matches('.modal-backdrop')) { S.modal = ''; render(); }
});

boot().catch((error) => { root.innerHTML = `<div class="auth-loading"><span class="loading-mark">AURA</span><span>${e(error.message || 'Could not open AURA.')}</span></div>`; });
