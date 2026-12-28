// Clean Fit Coins: HUD pill, inline wardrobe strip, and Coin Shop modal.
import { S } from '../state.js';
import { e, I } from '../lib/ui.js';
import { isZh, t, tCount } from '../lib/i18n.js';

export const COIN_ART = '/room/tidy-coin.webp';

// Mirrors rules.COIN_PACKS in server/aura/rules.py (Polar.sh Merchant-of-Record packs).
export const DEFAULT_COIN_PACKS = [
  { id: 'coin-5', name: 'Capsule Pack', coins: 5, priceCents: 199, price: '$1.99', perCoin: '$0.40/coin', currency: 'usd', badge: 'Starter' },
  { id: 'coin-15', name: 'Closet Refresh', coins: 15, priceCents: 499, price: '$4.99', perCoin: '$0.33/coin', currency: 'usd', badge: 'Most Popular' },
  { id: 'coin-40', name: 'Full Atelier', coins: 40, priceCents: 999, price: '$9.99', perCoin: '$0.25/coin', currency: 'usd', badge: 'Best Value' },
  { id: 'coin-100', name: 'Runway Vault', coins: 100, priceCents: 1999, price: '$19.99', perCoin: '$0.20/coin', currency: 'usd', badge: '' },
];

const PACK_NAMES = {
  'Capsule Pack': 'coins.packCapsule',
  'Closet Refresh': 'coins.packRefresh',
  'Full Atelier': 'coins.packAtelier',
  'Runway Vault': 'coins.packVault',
};
const PACK_BADGES = {
  Starter: 'coins.badgeStarter',
  'Most Popular': 'coins.badgePopular',
  'Best Value': 'coins.badgeBest',
};

export function coinState(store = S.store) {
  const raw = store?.coins;
  if (raw && typeof raw === 'object') {
    const freeToday = Math.max(0, Number(raw.freeToday ?? 0));
    const paid = Math.max(0, Number(raw.paid ?? 0));
    return {
      freeToday,
      dailyAllowance: Math.max(1, Number(raw.dailyAllowance ?? 1)),
      costPerTidy: Math.max(1, Number(raw.costPerTidy ?? 1)),
      paid,
      total: Number.isFinite(Number(raw.total)) ? Math.max(0, Number(raw.total)) : freeToday + paid,
      resetsAt: raw.resetsAt || '',
      packs: Array.isArray(raw.packs) && raw.packs.length ? raw.packs : DEFAULT_COIN_PACKS,
      checkoutEnabled: Boolean(raw.checkoutEnabled),
      aiEnabled: raw.aiEnabled !== false,
    };
  }
  return {
    freeToday: 1,
    dailyAllowance: 1,
    costPerTidy: 1,
    paid: 0,
    total: 1,
    resetsAt: '',
    packs: DEFAULT_COIN_PACKS,
    checkoutEnabled: false,
    aiEnabled: true,
  };
}

export function coinIcon(size = 20, cls = '') {
  return `<img class="coin-art${cls ? ` ${cls}` : ''}" src="${COIN_ART}" alt="" width="${size}" height="${size}" decoding="async">`;
}

export function resetCountdown(iso) {
  if (!iso) return '00:00 UTC';
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return t('coins.soon', 'soon');
  const totalMin = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return isZh()
    ? (h > 0 ? `${h} 小時 ${m} 分` : `${m} 分鐘`)
    : (h > 0 ? `${h}h ${m}m` : `${m}m`);
}

// Compact gilded pill showing live Clean Fit Coin count + '+' trigger for the Coin Shop.
export function coinPill({ variant = 'sidebar' } = {}) {
  const c = coinState();
  const label = t('coins.pillAria', `${c.total} Clean Fit ${c.total === 1 ? 'coin' : 'coins'}. Open Clean Fit coin shop`, { n: c.total });
  const title = t('coins.pillTitle', `Clean Fit Coins (${c.freeToday} daily free · ${c.paid} paid)`, { free: c.freeToday, paid: c.paid });
  const freeDot = c.freeToday > 0 ? `<span class="coin-free-dot" title="${e(t('coins.freeDotTitle', 'Daily free coin ready'))}" aria-hidden="true"></span>` : '';
  return `<button type="button" class="coin-pill is-${e(variant)}" data-modal="coin-shop" aria-label="${e(label)}" title="${e(title)}">
    <span class="coin-art-wrap" aria-hidden="true">${coinIcon(24)}${freeDot}</span>
    <strong class="coin-count">${c.total}</strong>
    <span class="coin-pill-label">${e(t('coins.pillLabel', 'Clean Fit'))}</span>
    <span class="coin-plus" aria-hidden="true">+</span>
  </button>`;
}

// Inline coin strip inside Add a piece modal.
export function coinStrip() {
  const c = coinState();
  const detail = c.freeToday > 0
    ? t('coins.stripFree', `<strong>${c.total}</strong> Clean Fit ${c.total === 1 ? 'coin' : 'coins'} · 1 free today`, { total: c.total })
    : c.total > 0
      ? t('coins.stripPaid', `<strong>${c.total}</strong> Clean Fit ${c.total === 1 ? 'coin' : 'coins'}`, { total: c.total })
      : t('coins.stripZero', '<strong>0</strong> coins · free coin in {time}', { time: e(resetCountdown(c.resetsAt)) });
  return `<div class="coin-strip">${coinIcon(24)}<span>${detail}</span><button type="button" class="link-button" data-modal="coin-shop">${e(t('coins.getCoins', 'Get coins'))}</button></div>`;
}

// Coin Shop sheet body: balance split (daily free + paid) and 4 checkout packs.
export function coinShopBody() {
  const c = coinState();
  const busy = S.coinBusyPack || '';
  const freeNote = c.freeToday > 0
    ? t('coins.readyToUse', 'Ready to use')
    : t('coins.resetsIn', 'Resets in {time}', { time: resetCountdown(c.resetsAt) });

  const packsHtml = c.packs.map((pack) => {
    const popular = pack.badge === 'Most Popular';
    const best = pack.badge === 'Best Value';
    const isBusy = busy === pack.id;
    const badgeLabel = pack.badge ? (PACK_BADGES[pack.badge] ? t(PACK_BADGES[pack.badge], pack.badge) : pack.badge) : '';
    const packName = PACK_NAMES[pack.name] ? t(PACK_NAMES[pack.name], pack.name) : pack.name;
    const perCoin = isZh() && typeof pack.perCoin === 'string' && pack.perCoin.endsWith('/coin')
      ? t('coins.perCoin', pack.perCoin, { price: pack.perCoin.replace('/coin', '') })
      : pack.perCoin;
    const stack = pack.coins >= 15
      ? `<span class="coin-stack is-triple" aria-hidden="true">${coinIcon(34)}${coinIcon(34)}${coinIcon(34)}</span>`
      : pack.coins >= 5
        ? `<span class="coin-stack is-double" aria-hidden="true">${coinIcon(34)}${coinIcon(34)}</span>`
        : `<span class="coin-stack is-single" aria-hidden="true">${coinIcon(38)}</span>`;
    return `<article class="coin-pack${popular ? ' is-popular' : ''}${best ? ' is-best' : ''}" role="listitem">
      ${badgeLabel ? `<span class="coin-pack-badge">${e(badgeLabel)}</span>` : ''}
      ${stack}
      <div class="coin-pack-meta">
        <strong>${e(tCount(pack.coins, 'coin', 'coin'))}</strong>
        <span>${e(packName)}</span>
        <small>${e(perCoin)}</small>
      </div>
      <button type="button" class="button ${popular ? 'primary' : 'outline'} coin-buy-btn" data-action="buy-coins" data-id="${e(pack.id)}" ${busy ? 'disabled' : ''}>
        ${isBusy ? e(t('coins.opening', 'Opening…')) : e(pack.price)}
      </button>
    </article>`;
  }).join('');

  return `<header class="coin-shop-head">
    <div class="coin-hero-medallion" aria-hidden="true">
      <span class="coin-hero-glow"></span>
      ${coinIcon(76, 'coin-hero-art')}
    </div>
    <h2 id="coin-shop-title">${e(t('coins.shopTitle', 'Clean Fit Coins'))}</h2>
    <p class="coin-shop-sub">${e(t('coins.shopSub', '1 coin regenerates 1 garment into a studio product photo.'))}</p>
  </header>
  <div class="coin-balance-row" aria-label="${e(t('coins.balanceAria', 'Your Clean Fit coin balance'))}">
    <div class="coin-balance-card${c.freeToday > 0 ? ' is-ready' : ''}">
      <span class="coin-balance-kicker">${e(t('coins.dailyFree', 'Daily free'))}</span>
      <strong>${c.freeToday} / ${c.dailyAllowance}</strong>
      <small>${e(freeNote)}</small>
    </div>
    <div class="coin-balance-card">
      <span class="coin-balance-kicker">${e(t('coins.purchased', 'Purchased'))}</span>
      <strong>${c.paid}</strong>
      <small>${e(t('coins.neverExpire', 'Never expire'))}</small>
    </div>
  </div>
  <div class="coin-pack-grid" role="list" aria-label="${e(t('coins.packsAria', 'Coin packs'))}">${packsHtml}</div>
  <p class="coin-shop-foot">${I('Check', 14)}<span>${e(t('coins.shopFoot', 'Cards, Apple Pay & Google Pay via Polar. Daily free coin resets at 00:00 UTC and does not stack.'))}</span></p>`;
}
