import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';
import { heroPhoto, heroInset } from '../lib/media.js';

const dateKey = (value) => new Date(value).toISOString().slice(0, 10);


function homePage() {
  const days = weekDays();
  const activity = new Map((S.store.weekActivity || []).map((day) => [day.date, day]));
  const used = S.store.wardrobe;
  return `<section class="home-hero">
    <div class="hero-copy"><div class="hero-mast"><span>AURA: <i>Fit &amp; Clash</i></span><i class="mast-line"></i></div><h1><span>Discover.</span><em>Style.</em><b>Battle.</b></h1><p class="hero-desc">YOUR DIGITAL WARDROBE<br>AND FASHION BATTLE APP</p><button class="button primary explore-now" data-view="Explore">EXPLORE NOW ${I('Arrow', 18)}</button><span class="hero-inline-star" aria-hidden="true">${sparkle()}</span></div>
    <div class="hero-collage" aria-hidden="true"><div class="paper-shard shard-one"></div><div class="paper-shard shard-two"></div><div class="hero-tape"></div><div class="hero-portrait-frame"><img class="hero-photo" src="${heroPhoto}" alt="Editorial portrait from the AURA lookbook" width="1100" height="840" fetchpriority="high"></div><div class="hero-inset-photo"><img src="${heroInset}" alt="" width="760" height="570" loading="lazy"></div><div class="hero-black-card"><span>BOLD<br>FASHION</span><i></i></div><div class="hero-side-note"><span>${sparkle()}</span><small>STYLE<br>IS AN ATTITUDE.</small></div><div class="hero-join"><span class="qr-pattern" id="aura-qr" data-keep><i>AURA</i></span><small>SCAN TO JOIN<br>AURA</small></div><div class="hero-large-star">${sparkle()}</div></div>
  </section>
  <section class="streak-section"><div class="section-heading"><span class="section-spark" aria-hidden="true">${sparkle()}</span><h2>YOUR WEEKLY OUTFIT STREAK</h2><i class="section-rule"></i><span class="streak-count ${S.store.streak ? 'is-hot' : ''}">${I('Flame', 18)} ${S.store.streak || 0} ${S.store.streak === 1 ? 'day' : 'days'}</span></div><div class="streak-layout"><div class="week-carousel"><button class="carousel-arrow" data-action="week-left" aria-label="Previous week">‹</button><div class="week-strip">${days.map((day) => { const hit = activity.get(day.iso); return `<div class="week-card ${day.today ? 'today' : ''} ${hit ? 'completed' : ''}"><div class="week-photo">${hit?.image ? `<img class="week-look" src="${e(hit.image)}" alt="" loading="lazy">` : ''}<span class="day-label">${day.label}</span>${hit ? `<b class="day-check" aria-label="Logged">${I('Check', 14)}</b>` : day.today ? '<span class="day-todo">Today</span>' : ''}</div></div>`; }).join('')}</div><button class="carousel-arrow" data-action="week-right" aria-label="Next week">›</button></div><button class="battle-promo" data-view="Battle"><span class="promo-copy"><strong>FASHION<br>BATTLE</strong><em>Which look wins?</em><span class="promo-cta">JOIN NOW ${I('Arrow', 15)}</span></span><div class="promo-look promo-look-a"></div><div class="promo-look promo-look-b"></div><span class="promo-versus">VS</span></button></div></section>
  <section class="wardrobe-preview"><div class="section-heading"><h2>WARDROBE</h2><i class="section-rule"></i><button class="text-link" data-view="Wardrobe">VIEW ALL ${I('Arrow', 14)}</button></div><div class="wardrobe-row">${used.slice(0, 8).map((item) => wardrobeTile(item)).join('')}<button class="add-tile" data-view="Wardrobe">${I('Plus', 27)}<span>Add item</span></button></div></section>
  <div class="home-greeting"><span aria-hidden="true">${sparkle()}</span> ${S.store.name ? `Welcome back, ${e(S.store.name)}.` : 'Your next great look is waiting.'}<button data-view="Profile">YOUR WEEK IN STYLE ${I('Arrow', 14)}</button></div>`;
}


function weekDays() {
  const now = new Date(); const today = (now.getUTCDay() + 6) % 7; const monday = new Date(now); monday.setUTCDate(now.getUTCDate() - today);
  return Array.from({ length: 7 }, (_, index) => { const date = new Date(monday); date.setUTCDate(monday.getUTCDate() + index); return { label: date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }), iso: dateKey(date), today: index === today, index }; });
}


function wardrobeTile(item) {
  return `<article class="wardrobe-tile" title="${e(item.name)}"><div class="garment-stage ${e(item.icon)}">${item.image_url ? `<img class="item-photo" src="${e(item.image_url)}" alt="${e(item.name)}">` : ''}</div><span class="item-count">${item.count || 0}</span><small>${e(item.name)}</small></article>`;
}


export { dateKey, homePage, weekDays, wardrobeTile };
