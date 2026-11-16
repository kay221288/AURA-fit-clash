import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';
import { heroPhoto, heroPhotoAvif, heroInset } from '../lib/media.js';
import { nextMoveCard } from './guide.js';

const dateKey = (value) => new Date(value).toISOString().slice(0, 10);


// Simple line icons for the weather card, keyed by the server's `icon` field.
const CLOUD = '<path d="M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 9.6 4.2 4.2 0 0 0 7 18Z"/>';
const WEATHER_ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  partly: '<path d="M8 3v1.5M3.6 4.6l1 1M2 9h1.5M12.4 4.6l-1 1"/><path d="M5.4 11.2A3.5 3.5 0 0 1 11 6.3"/>' + CLOUD,
  cloud: CLOUD,
  rain: CLOUD + '<path d="M9 19.5 8 22M13 19.5 12 22M17 19.5 16 22"/>',
  snow: CLOUD + '<path d="M9 21h.01M12 20h.01M15 21h.01"/>',
  storm: CLOUD + '<path d="m12.5 13-2 4h3l-2 4"/>',
  fog: '<path d="M4 9h16M3 13h18M5 17h14"/>',
};
const weatherIcon = (name) => `<svg class="weather-icon" viewBox="0 0 24 24" aria-hidden="true">${WEATHER_ICONS[name] || CLOUD}</svg>`;

function weatherStrip() {
  const { status, data } = S.weather;
  const credit = '<small class="weather-credit">Weather <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> · Place © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></small>';
  if (status === 'ready' && data) {
    const rain = data.rain == null ? '' : `<span>${data.rain}% rain</span>`;
    return `<section class="weather-strip is-ready" aria-label="Today's weather"><span class="weather-now">${weatherIcon(data.icon)}<strong>${data.temp}°</strong></span><span class="weather-detail"><b>${e(data.label)}</b>${data.place ? `<span>${I('Pin', 14)}${e(data.place)}</span>` : ''}<span>H ${data.high}° · L ${data.low}°</span>${rain}</span>${credit}</section>`;
  }
  const message = {
    loading: 'Finding your local weather…',
    denied: 'Location is off for AURA. Allow it in your browser settings to see your weather.',
    error: "Couldn't load the weather just now.",
  }[status] || 'See today\'s weather where you are, to plan your fit.';
  const button = status === 'loading' ? '' : `<button class="button small outline" data-action="weather-locate">${status === 'error' ? 'Try again' : 'Use my location'}</button>`;
  return `<section class="weather-strip" aria-label="Today's weather" aria-busy="${status === 'loading'}"><span class="weather-now">${weatherIcon('partly')}</span><span class="weather-detail"><span role="status">${message}</span></span>${button}</section>`;
}

function homePage() {
  const days = weekDays();
  const activity = new Map((S.store.weekActivity || []).map((day) => [day.date, day]));
  const used = S.store.wardrobe;
  const promo = S.store.nextMove?.view !== 'Battle';
  return `${nextMoveCard()}<section class="home-hero">
    <div class="hero-copy"><div class="hero-mast rise" style="--i:0"><span>AURA: <i>Fit &amp; Clash</i></span><i class="mast-line"></i></div><h1 aria-label="Discover. Style. Battle."><span class="word-mask" aria-hidden="true"><span class="word" style="--i:0">Discover.</span></span><span class="word-mask" aria-hidden="true"><em class="word is-slow" style="--i:1">Style.</em></span><span class="word-mask" aria-hidden="true"><b class="word" style="--i:2">Battle.</b></span></h1><p class="hero-desc rise" style="--i:6">YOUR DIGITAL WARDROBE<br>AND FASHION BATTLE APP</p><button class="button primary explore-now rise" style="--i:7" data-view="Explore">EXPLORE NOW ${I('Arrow', 18)}</button><span class="hero-inline-star" aria-hidden="true">${sparkle()}</span></div>
    <div class="hero-collage" aria-hidden="true"><div class="paper-shard shard-one"></div><div class="paper-shard shard-two"></div><div class="hero-tape"></div><div class="hero-portrait-frame"><picture><source srcset="${heroPhotoAvif}" type="image/avif"><img class="hero-photo" src="${heroPhoto}" alt="Editorial portrait from the AURA lookbook" width="1100" height="840" fetchpriority="high"></picture></div><div class="hero-inset-photo"><img src="${heroInset}" alt="" width="760" height="570" loading="lazy" decoding="async"></div><div class="hero-black-card"><span>BOLD<br>FASHION</span><i></i></div><div class="hero-side-note"><span>${sparkle()}</span><small>STYLE<br>IS AN ATTITUDE.</small></div><div class="hero-join"><span class="qr-pattern" id="aura-qr" data-keep><i>AURA</i></span><small>SCAN TO JOIN<br>AURA</small></div><div class="hero-large-star spark-once">${sparkle()}</div></div>
  </section>
  ${weatherStrip()}
  <section class="streak-section"><div class="section-heading"><span class="section-spark" aria-hidden="true">${sparkle()}</span><h2>YOUR WEEKLY OUTFIT STREAK</h2><i class="section-rule"></i><span class="streak-count ${S.store.streak ? 'is-hot' : ''}">${I('Flame', 18)} ${S.store.streak || 0} ${S.store.streak === 1 ? 'day' : 'days'}</span></div><div class="streak-layout ${promo ? '' : 'is-solo'}"><div class="week-carousel"><button class="carousel-arrow" data-action="week-left" aria-label="Previous week">‹</button><div class="week-strip" role="region" aria-label="This week's outfit streak" tabindex="0">${days.map((day) => { const hit = activity.get(day.iso); return `<div class="week-card deal-left ${day.today ? 'today' : ''} ${hit ? 'completed' : 'is-empty'}" style="--i:${day.index}"><span class="sr-only">${day.long}${day.today ? ', today' : ''}: ${hit ? 'look logged' : 'nothing logged yet'}</span><div class="week-photo" aria-hidden="true">${hit?.image ? `<img class="week-look" src="${e(hit.image)}" alt="" loading="lazy">` : ''}<span class="day-label">${day.label}</span>${hit ? `<b class="day-check" aria-hidden="true">${I('Check', 14)}</b>` : day.today ? '<span class="day-todo">Today</span>' : ''}</div></div>`; }).join('')}</div><button class="carousel-arrow" data-action="week-right" aria-label="Next week">›</button></div>${promo ? `<button class="battle-promo" data-view="Battle"><span class="promo-copy"><strong>FASHION<br>BATTLE</strong><em>Which look wins?</em><span class="promo-cta">JOIN NOW ${I('Arrow', 15)}</span></span><div class="promo-look promo-look-a"></div><div class="promo-look promo-look-b"></div><span class="promo-versus">VS</span></button>` : ''}</div></section>
  ${questsSection()}
  <section class="wardrobe-preview"><div class="section-heading"><h2>WARDROBE</h2><i class="section-rule"></i><button class="text-link" data-view="Wardrobe">VIEW ALL ${I('Arrow', 14)}</button></div><div class="wardrobe-row">${used.slice(0, 8).map((item, index) => wardrobeTile(item, index)).join('')}<button class="add-tile deal" style="--i:${Math.min(used.length, 8)}" data-modal="add-item" data-cursor="ADD">${I('Plus', 27)}<span>Add item</span></button></div></section>
  <div class="home-greeting"><span aria-hidden="true">${sparkle()}</span> ${S.store.name && (S.store.starter || []).some((quest) => quest.done) ? `Welcome back, ${e(S.store.name)}.` : 'Your next great look is waiting.'}<button data-view="Profile">YOUR WEEK IN STYLE ${I('Arrow', 14)}</button></div>`;
}


// Today's AURA quests: each daily cap from the reward ledger, shown as a goal with its payout.
function questsSection() {
  const t = S.store.today; if (!t) return '';
  const quests = [
    { label: 'Show up today', note: 'Vote, enter a look or add a piece', done: t.streakPaid ? 1 : 0, goal: 1, reward: t.streakPaid ? `+${t.streakReward}` : 'Streak bonus', view: 'Battle', icon: 'Flame' },
    { label: 'Judge duels', note: 'Pick the stronger look', done: t.votes, goal: t.voteCap, reward: `+${t.voteCap * t.voteReward}`, view: 'Battle', icon: 'Battle' },
    { label: 'Leave critiques', note: 'Tag what made a look win', done: t.critiques, goal: t.critiqueCap, reward: `+${t.critiqueCap * (t.critiqueReward || 1)}`, view: 'Battle', icon: 'Search' },
    { label: 'Enter challenges', note: 'Send a look into a theme', done: t.entries, goal: t.entryCap, reward: `+${t.entryCap * t.entryReward}`, view: 'Explore', icon: 'Explore' },
  ];
  const cleared = quests.filter((quest) => quest.done >= quest.goal).length;
  return `<section class="quests-section"><div class="section-heading"><span class="section-spark" aria-hidden="true">${sparkle()}</span><h2>TODAY'S AURA QUESTS</h2><i class="section-rule"></i><span class="quests-earned"><b>+${t.earned}</b> AURA today · ${cleared}/${quests.length} cleared</span></div>
  <div class="quest-grid">${quests.map((quest, index) => {
    const done = Math.min(quest.done, quest.goal); const full = done >= quest.goal;
    return `<button class="quest-card deal ${full ? 'is-done' : ''}" style="--i:${index}" data-view="${quest.view}" aria-label="${e(quest.label)}: ${done} of ${quest.goal}${full ? ', cleared' : ''}. ${e(quest.reward)} AURA. Go to ${quest.view}.">
      <span class="quest-icon" aria-hidden="true">${full ? I('Check', 17) : I(quest.icon, 17)}</span>
      <span class="quest-copy"><strong>${e(quest.label)}</strong><small>${e(quest.note)}</small></span>
      <span class="quest-reward" aria-hidden="true">${full ? 'Cleared' : `${e(quest.reward)}${quest.reward.startsWith('+') ? ' AURA' : ''}`}</span>
      <span class="quest-bar" aria-hidden="true"><i style="--fill:${(done / Math.max(1, quest.goal)).toFixed(3)}"></i></span>
      <span class="quest-count" aria-hidden="true">${quest.goal > 1 ? `${done} / ${quest.goal}` : full ? '' : 'Not yet'}</span>
    </button>`;
  }).join('')}</div><p class="quests-note">Quests reset each day. Votes past the cap still count toward rankings.</p></section>`;
}


function weekDays() {
  const now = new Date(); const today = (now.getUTCDay() + 6) % 7; const monday = new Date(now); monday.setUTCDate(now.getUTCDate() - today);
  return Array.from({ length: 7 }, (_, index) => { const date = new Date(monday); date.setUTCDate(monday.getUTCDate() + index); return { label: date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), long: date.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }), iso: dateKey(date), today: index === today, index }; });
}


function wardrobeTile(item, index = 0) {
  return `<article class="wardrobe-tile deal" style="--i:${index}" title="${e(item.name)}"><button class="card-hit" data-modal="piece" data-id="${e(item.id)}" data-cursor="VIEW" aria-label="View ${e(item.name)}"></button><div class="garment-stage ${e(item.icon)}">${item.image_url ? `<img class="item-photo" src="${e(item.image_url)}" alt="${e(item.name)}, ${e(item.category)}" loading="lazy" decoding="async">` : ''}</div><span class="item-count">${plural(item.count || 0, 'look')}</span><small>${e(item.name)}</small></article>`;
}


export { dateKey, homePage, weekDays, wardrobeTile };
