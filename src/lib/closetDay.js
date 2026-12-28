// C.L.O.S.E.T. when called: "Dress me" and "Wearing this" (server/aura/closet.py chooses),
// his greeting after a streak or an absence, and what he says when poked or sent off mid-sentence.
import { S } from '../state.js';
import { lookGreeting } from './closetLooks.js';
import { api } from './api.js';
import { isDemo } from './demoStore.js';
import CLOSET from './closetLines.json';
import { e, I } from './ui.js';
import { isZh, t, tCategory, tCount, tDynamic } from './i18n.js';

const dayLine = (bank, n = 0) => CLOSET.day[bank][n % CLOSET.day[bank].length];
// One <i> per letter, so it types out (game.css) while data-voice-line keeps canonical English for voice audio.
const say = (node, text) => {
  const shown = tDynamic(text);
  const heard = node?.matches('.closet-called') && node.parentElement.querySelector('.closet-said');
  if (heard) heard.textContent = shown;
  const slot = node?.querySelector('.closet-line');
  if (!slot) return;
  slot.dataset.voiceLine = text || '';
  slot.replaceChildren(...[...shown].map((letter, at) => { const i = document.createElement('i'); i.style.setProperty('--c', at); i.textContent = letter; return i; }));
};
// Tapped: the next thing on his mind, about this page first. Only recorded lines, so he is heard.
const pokeLine = (n) => {
  const bank = [...(CLOSET.call[String(S.view).toLowerCase()] || []), ...CLOSET.call.other, ...CLOSET.day.offended, CLOSET.day.smug[1], CLOSET.day.dramatic[1]];
  return bank[n % bank.length];
};
let taps = 0; let hush = 0;
function poked(node) {
  if (!node) return;
  const line = node.querySelector('.closet-line');
  if (!line) return;
  line.dataset.own ??= line.textContent;
  const text = pokeLine(taps); taps += 1;
  say(node, text);
  node.classList.add('is-saying');
  clearTimeout(hush);
  hush = setTimeout(() => {
    node.classList.remove('is-saying');
    // on the rack and when called, what he was saying comes back
    // on the rack its line carries the verdict, so it comes back; a repaint in between drops data-own and the newer line stays
    if (node.matches('.closet-stage') && line.dataset.own !== undefined) line.textContent = line.dataset.own;
    delete line.dataset.own;
  }, 3600);
}

let hereTurn = 0;

export function alreadyHere(node) {
  if (!node) return;
  const line = node.querySelector('.closet-line');
  if (!line) return;
  line.dataset.own ??= line.textContent;
  say(node, dayLine('already_here', hereTurn));
  hereTurn += 1;
  node.classList.add('is-saying');
  clearTimeout(hush);
  hush = setTimeout(() => {
    node.classList.remove('is-saying');
    if (node.matches('.closet-stage') && line.dataset.own !== undefined) line.textContent = line.dataset.own;
    delete line.dataset.own;
  }, 3600);
}

let greeted = false; let calledAt = 0; let sulking = false; let pokes = 0;

export function arrive() {
  S.closetDay = null; S.closetPos = null; sulking = false; calledAt = Date.now();
  const mood = S.store.closet;
  S.closetGreet = lookGreeting() || (mood && !(mood.mood === 'dramatic' && greeted) ? { line: mood.line, face: mood.mood === 'smug' ? 'verified' : 'retake' } : null);
  if (!S.closetGreet) return;
  greeted = true;
  setTimeout(() => { if (S.closetGreet) S.closetGreet.face = 'idle'; document.querySelector('.closet-called closet-3d')?.setAttribute('mood', 'idle'); }, 2600);
}

// Sent off before he has finished: one sulk, then he goes. A second tap doesn't wait.
export function sendAway(close) {
  const panel = document.querySelector('.closet-called');
  if (!panel || sulking || Date.now() - calledAt > 1500) { sulking = false; close(); return; }
  sulking = true;
  say(panel, dayLine('sulk', S.closetTurn));
  panel.querySelector('closet-3d')?.setAttribute('mood', 'retake');
  const gone = () => { if (sulking && S.closetCalled) { sulking = false; close(); } };
  setTimeout(() => {
    const flyer = sulking && document.querySelector('.closet-called .closet-bot');
    if (!flyer?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { gone(); return; }
    flyer.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-48px)', opacity: 0 }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
    setTimeout(gone, 300); // then he is up and out
  }, 1300);
}

if (typeof document !== 'undefined') {
  const home = (event) => event.target.closest?.('.closet-called, .closet-stage, .coach-guide');
  let drag = null;
  const clampCalled = (panel, left, top) => {
    const r = panel.getBoundingClientRect();
    const pad = 8;
    return {
      left: Math.max(pad, Math.min(Math.max(pad, window.innerWidth - r.width - pad), left)),
      top: Math.max(pad, Math.min(Math.max(pad, window.innerHeight - r.height - pad), top)),
    };
  };
  document.addEventListener('pointerdown', (event) => {
    if (event.button && event.button !== 0) return;
    const called = event.target.closest?.('.closet-called');
    const handle = called && event.target.closest?.('.closet-bot, .closet-bubble');
    if (handle && !event.target.closest?.('button, a, input, textarea, select')) {
      const rect = called.getBoundingClientRect();
      drag = {
        id: event.pointerId,
        panel: called,
        startX: event.clientX,
        startY: event.clientY,
        originLeft: rect.left,
        originTop: rect.top,
        onBot: Boolean(event.target.closest?.('closet-3d')),
        moved: false,
      };
      return;
    }
    // the rack figure; the tutorial one announces itself (lib/coachGuide.js)
    if (event.target.closest?.('closet-3d') && !called) poked(home(event));
  }, true);
  window.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    const pos = clampCalled(drag.panel, drag.originLeft + dx, drag.originTop + dy);
    S.closetPos = pos;
    drag.panel.classList.add('is-placed', 'is-dragging');
    drag.panel.style.left = `${Math.round(pos.left)}px`;
    drag.panel.style.top = `${Math.round(pos.top)}px`;
  });
  const endDrag = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const done = drag;
    drag = null;
    done.panel.classList.remove('is-dragging');
    if (!done.moved && done.onBot) poked(done.panel);
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('resize', () => {
    if (!S.closetPos) return;
    const called = document.querySelector('.closet-called');
    if (!called) return;
    const pos = clampCalled(called, S.closetPos.left, S.closetPos.top);
    S.closetPos = pos;
    called.style.left = `${Math.round(pos.left)}px`;
    called.style.top = `${Math.round(pos.top)}px`;
  });
  document.addEventListener('closet-poked', (event) => poked(home(event)));
  document.addEventListener('closet-offended', (event) => { pokes += 1; say(event.target.closest('.closet-called, .closet-stage'), dayLine('offended', pokes)); });
}

// The design preview has no server: any dress, or top and bottom, will do.
export const DRESS_MAX = 8;
const SLOT_ORDER = { dress: 0, top: 0, outerwear: 1, bottom: 2, shoes: 3, accessory: 4 };
const kindOf = (item) => String(item?.category || '').toLowerCase();
const sortOutfit = (pieces) => [...pieces].sort((a, b) => (SLOT_ORDER[kindOf(a)] ?? 5) - (SLOT_ORDER[kindOf(b)] ?? 5));

const NEUTRALS = new Set(['black', 'charcoal', 'grey', 'gray', 'white', 'ivory', 'cream', 'beige', 'camel', 'brown', 'navy', 'denim', 'taupe', 'tan', 'khaki', 'stone', 'espresso', 'sand']);

export function dressHarmonyScore(pieces) {
  if (!pieces?.length) return 0;
  const isNeutral = (item) => [...NEUTRALS].some((n) => `${item.color || ''} ${item.name || ''}`.toLowerCase().includes(n));
  const neutrals = pieces.filter(isNeutral).length;
  const accents = pieces.length - neutrals;
  if (accents === 0) return 92;
  if (neutrals > 0 && accents === 1) return 88;
  if (neutrals > 0) return 82;
  return 74;
}

function dressCandidates(wardrobe, lockedIds = []) {
  const items = wardrobe || [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const locked = (lockedIds || []).map((id) => byId.get(id)).filter(Boolean);
  const lockedByKind = {};
  for (const item of locked) {
    (lockedByKind[kindOf(item)] ||= []).push(item);
  }
  const of = (kind) => items.filter((item) => kindOf(item) === kind);

  // Build base options compatible with locked pieces.
  let bases = [];
  if (lockedByKind.dress?.length) {
    bases = [[lockedByKind.dress[0]]];
  } else if (lockedByKind.top?.length || lockedByKind.bottom?.length) {
    const tops = lockedByKind.top?.length ? [lockedByKind.top[0]] : of('top').slice(0, 6);
    const bottoms = lockedByKind.bottom?.length ? [lockedByKind.bottom[0]] : of('bottom').slice(0, 6);
    if (tops.length && bottoms.length) {
      for (const top of tops) for (const bottom of bottoms) bases.push([top, bottom]);
    } else {
      bases = [[...(lockedByKind.top || []), ...(lockedByKind.bottom || [])]];
    }
  } else {
    const dresses = of('dress').slice(0, 6).map((d) => [d]);
    const pairs = [];
    for (const top of of('top').slice(0, 5)) {
      for (const bottom of of('bottom').slice(0, 5)) pairs.push([top, bottom]);
    }
    // Interleave dresses and top+bottom pairs so shuffling feels varied immediately.
    const maxLen = Math.max(dresses.length, pairs.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (dresses[i]) bases.push(dresses[i]);
      if (pairs[i]) bases.push(pairs[i]);
    }
  }
  if (!bases.length) {
    if (locked.length) bases = [locked];
    else return [];
  }

  const coats = lockedByKind.outerwear?.length ? [lockedByKind.outerwear[0]] : of('outerwear').slice(0, 6);
  const shoes = lockedByKind.shoes?.length ? [lockedByKind.shoes[0]] : of('shoes').slice(0, 6);
  const accessories = of('accessory');
  const lockedAcc = lockedByKind.accessory || [];
  const unlockedAcc = accessories.filter((item) => !lockedAcc.some((l) => l.id === item.id));
  const extraLocked = locked.filter((item) => !['dress', 'top', 'bottom', 'outerwear', 'shoes', 'accessory'].includes(kindOf(item)));
  const extraLockedCoats = (lockedByKind.outerwear || []).slice(1);
  const extraLockedShoes = (lockedByKind.shoes || []).slice(1);

  const coatChoices = coats.length ? coats : [null];
  const shoeChoices = shoes.length ? shoes : [null];
  const accOffsets = unlockedAcc.length > 1 ? [0, 1] : [0];
  const seen = new Set();
  const out = [];
  for (const accOffset of accOffsets) {
    const rotatedAcc = unlockedAcc.length
      ? [...unlockedAcc.slice(accOffset), ...unlockedAcc.slice(0, accOffset)]
      : [];
    for (const coat of coatChoices) {
      for (const shoe of shoeChoices) {
        for (const base of bases) {
          const picked = [...base];
          const addIfRoom = (item) => {
            if (!item || picked.length >= DRESS_MAX || picked.some((p) => p.id === item.id)) return;
            picked.push(item);
          };
          addIfRoom(coat);
          for (const extraCoat of extraLockedCoats) addIfRoom(extraCoat);
          addIfRoom(shoe);
          for (const extraShoe of extraLockedShoes) addIfRoom(extraShoe);
          for (const ex of extraLocked) addIfRoom(ex);
          for (const acc of lockedAcc) addIfRoom(acc);
          for (const acc of rotatedAcc) addIfRoom(acc);
          const ordered = sortOutfit(picked).slice(0, DRESS_MAX);
          const key = ordered.map((p) => p.id).join('|');
          if (!seen.has(key)) {
            seen.add(key);
            out.push(ordered);
          }
          if (out.length >= 80) return out;
        }
      }
    }
  }
  return out;
}

function sample(turn, weather) {
  const candidates = dressCandidates(S.store.wardrobe || []);
  const temp = weather?.temp; const rain = weather?.rain;
  if (!candidates.length) {
    const reason = temp != null || rain != null ? 'weather_missing' : 'no_outfit';
    return { itemIds: [], reason, line: dayLine(reason, turn) };
  }
  const look = candidates[turn % candidates.length];
  const hasCoat = look.some((item) => kindOf(item) === 'outerwear');
  const hasShoes = look.some((item) => kindOf(item) === 'shoes');
  let reason = 'today';
  if (temp != null && temp < 18) reason = hasCoat ? 'cold' : 'cold_missing';
  else if (temp != null && temp >= 28) reason = 'hot';
  if (rain != null && rain >= 50) reason = hasCoat && hasShoes ? 'rain' : 'rain_missing';
  return {
    itemIds: look.map((item) => item.id),
    reason,
    line: dayLine(reason, turn),
    gap: hasShoes ? null : { line: dayLine('gap').replace('{piece}', 'pair of shoes').replace('{count}', candidates.length) },
  };
}

let shuffleTimer = 0;

function enrichServerLook(serverLook, wardrobe) {
  const byId = new Map((wardrobe || []).map((item) => [item.id, item]));
  const pieces = (serverLook?.itemIds || []).map((id) => byId.get(id)).filter(Boolean);
  if (pieces.length && pieces.length < DRESS_MAX && !pieces.some((p) => kindOf(p) === 'outerwear')) {
    const coat = wardrobe.find((item) => kindOf(item) === 'outerwear');
    if (coat) pieces.push(coat);
  }
  if (pieces.length && pieces.length < DRESS_MAX && !pieces.some((p) => kindOf(p) === 'shoes')) {
    const shoe = wardrobe.find((item) => kindOf(item) === 'shoes');
    if (shoe) pieces.push(shoe);
  }
  for (const acc of (wardrobe || []).filter((item) => kindOf(item) === 'accessory')) {
    if (pieces.length >= DRESS_MAX) break;
    if (!pieces.some((p) => p.id === acc.id)) pieces.push(acc);
  }
  return { ...serverLook, itemIds: sortOutfit(pieces).slice(0, DRESS_MAX).map((p) => p.id) };
}

function usablePrecomputedLook(look, wardrobe) {
  if (!look || !Array.isArray(look.itemIds)) return false;
  const ids = new Set((wardrobe || []).map((item) => item.id));
  if (!look.itemIds.length) return dressCandidates(wardrobe).length === 0;
  return look.itemIds.every((id) => ids.has(id));
}

export async function openDressMe(paint) {
  S.dressLocked = [];
  S.dressShuffling = false;
  const wardrobe = S.store?.wardrobe || [];
  const precomputed = !isDemo && usablePrecomputedLook(S.store?.closetToday, wardrobe)
    ? enrichServerLook(S.store.closetToday, wardrobe)
    : null;
  const initial = precomputed || sample(0, S.closetDay?.weather);
  const day = { turn: 0, busy: false, worn: false, note: '', ...initial };
  S.closetDay = day;
  paint();
  // Already have a server-computed look from /api/state (or running in demo mode): zero network wait.
  if (isDemo || precomputed || !wardrobe.length) return;
  // Legacy fallback if the server hasn't attached closetToday to /api/state yet: refine quietly without blocking UI.
  try {
    const serverLook = await api('/closet/today?turn=0', { timeoutMs: 4000 });
    if (S.store) S.store.closetToday = serverLook;
    if (S.closetDay !== day || day.turn !== 0 || (S.dressLocked || []).length) return;
    const enriched = enrichServerLook(serverLook, S.store?.wardrobe || wardrobe);
    if (enriched.itemIds.length) {
      Object.assign(day, enriched);
      paint();
    }
  } catch {
    // Keep the instant local look already on screen; never block Dress Me on network hiccups.
  }
}

export function toggleDressLock(id, paint) {
  if (!id) return;
  const active = new Set(S.closetDay?.itemIds || []);
  const cur = (S.dressLocked || []).filter((row) => active.has(row));
  S.dressLocked = cur.includes(id) ? cur.filter((row) => row !== id) : [...cur, id];
  paint?.();
}

export function shuffleDressLook(paint) {
  const day = S.closetDay;
  if (!day || day.busy) return { changed: false, allLocked: false };
  const currentIds = day.itemIds || [];
  if (!currentIds.length) return { changed: false, allLocked: false };
  const active = new Set(currentIds);
  const locked = (S.dressLocked || []).filter((id) => active.has(id));
  S.dressLocked = locked;
  if (locked.length >= currentIds.length) {
    return { changed: false, allLocked: true };
  }
  const candidates = dressCandidates(S.store.wardrobe || [], locked);
  if (candidates.length <= 1) {
    return { changed: false, allLocked: false };
  }
  const curKey = currentIds.join('|');
  const curIdx = candidates.findIndex((look) => look.map((p) => p.id).join('|') === curKey);
  const nextIdx = curIdx >= 0 ? (curIdx + 1) % candidates.length : ((day.turn || 0) + 1) % candidates.length;
  const nextLook = candidates[nextIdx];
  const nextIds = nextLook.map((p) => p.id);
  if (nextIds.join('|') === curKey) return { changed: false, allLocked: false };

  const nextTurn = (day.turn || 0) + 1;
  day.turn = nextTurn;
  day.itemIds = nextIds;
  day.line = dayLine('today', nextTurn);
  day.note = '';
  clearTimeout(shuffleTimer);
  S.dressShuffling = true;
  paint?.();
  shuffleTimer = setTimeout(() => {
    S.dressShuffling = false;
    paint?.();
  }, 340);
  return { changed: true, allLocked: false };
}

export function dressMeBoard() {
  const wardrobe = S.store?.wardrobe || [];
  const day = S.closetDay;
  const zh = isZh();
  const dressTitle = t('closet.dressTitle', 'Dress Me');
  const header = `<header class="dress-board-head"><img class="dress-flourish" src="/dress/flourish-left.webp" alt="" aria-hidden="true" draggable="false" data-no-develop><h2 class="dress-board-title">${e(dressTitle)}</h2><img class="dress-flourish" src="/dress/flourish-right.webp" alt="" aria-hidden="true" draggable="false" data-no-develop></header>`;
  if (!day || day.busy) {
    return `<section class="dress-board is-loading" aria-label="${e(dressTitle)}"><img class="dress-board-frame" src="/dress/board.webp" alt="" aria-hidden="true" draggable="false" data-no-develop><div class="dress-board-inner">${header}<div class="dress-board-empty"><p>${e(t('closet.dressLoading', 'C.L.O.S.E.T. is pulling pieces from your archive…'))}</p></div></div></section>`;
  }
  const pieces = sortOutfit((day.itemIds || []).map((id) => wardrobe.find((item) => item.id === id)).filter(Boolean));
  if (!pieces.length) {
    return `<section class="dress-board is-empty" aria-label="${e(dressTitle)}"><img class="dress-board-frame" src="/dress/board.webp" alt="" aria-hidden="true" draggable="false" data-no-develop><div class="dress-board-inner">${header}<div class="dress-board-empty"><p>${e(tDynamic(day.note || day.line) || t('closet.dressNeedPieces', 'Add a few pieces to your wardrobe so I can style you, darling.'))}</p><button type="button" class="button primary dress-add-cta" data-modal="add-item">${I('Plus', 15)} ${e(t('wardrobe.addPiece', 'Add a piece'))}</button></div></div></section>`;
  }
  if (!pieces.some((item) => kindOf(item) === 'shoes')) {
    return `<section class="dress-board is-empty" aria-label="${e(dressTitle)}"><img class="dress-board-frame" src="/dress/board.webp" alt="" aria-hidden="true" draggable="false" data-no-develop><div class="dress-board-inner">${header}<div class="dress-board-empty"><p>${e(t('closet.dressNeedShoes', 'No shoes? Add a pair of shoes to your wardrobe so every look finishes at the ankle.'))}</p><button type="button" class="button primary dress-add-cta" data-modal="add-item" data-id="shoes">${I('Plus', 15)} ${e(t('closet.addShoes', 'Add shoes'))}</button></div></div></section>`;
  }
  const lockedSet = new Set(S.dressLocked || []);
  const slotsHtml = pieces.map((item) => {
    const locked = lockedSet.has(item.id);
    const isShoes = kindOf(item) === 'shoes';
    const swing = S.dressShuffling && !locked ? ' is-shuffling' : '';
    const photo = item.image_url
      ? `<img src="${e(item.image_url)}" alt="${e(item.name)}" loading="eager" decoding="async">`
      : `<span class="dress-piece-fallback">${I('Wardrobe', 28)}</span>`;
    const sub = [item.category ? tCategory(item.category[0].toUpperCase() + item.category.slice(1)) : '', item.color || ''].filter(Boolean).join(' · ');
    const toggle = `<button type="button" class="dress-lock-switch${locked ? ' is-locked' : ''}" data-action="dress-lock-toggle" data-id="${e(item.id)}" aria-pressed="${locked}" aria-label="${e(locked ? t('closet.unlockPieceAria', 'Unlock {name}', { name: item.name }) : t('closet.lockPieceAria', 'Lock {name}', { name: item.name }))}" title="${e(locked ? t('closet.lockedTitle', 'Locked — stays on shuffle') : t('closet.unlockedTitle', 'Unlocked — shuffles'))}"><span class="dress-lock-lbl is-lock-lbl">${e(t('closet.lock', 'Lock'))}</span><span class="dress-lock-pill" aria-hidden="true"><img class="dress-lock-img is-locked-img" src="/dress/toggle-locked.webp" alt="" draggable="false" data-no-develop><img class="dress-lock-img is-unlocked-img" src="/dress/toggle-unlocked.webp" alt="" draggable="false" data-no-develop></span><span class="dress-lock-lbl is-unlock-lbl">${e(t('closet.unlocked', 'Unlocked'))}</span></button>`;
    const display = isShoes
      ? `<div class="dress-shoe-stage${swing}"><div class="dress-garment-photo is-shoe">${photo}</div><span class="dress-brass-shelf" aria-hidden="true"></span></div>`
      : `<div class="dress-garment-hang${swing}"><img class="dress-hanger" src="/room/hanger.webp" alt="" aria-hidden="true" draggable="false" data-no-develop><div class="dress-garment-photo">${photo}</div></div>`;
    return `<li class="dress-slot${locked ? ' is-locked' : ''}${isShoes ? ' is-shoe-slot' : ''}">${toggle}<div class="dress-slot-body">${display}<strong class="dress-piece-name">${e(item.name)}</strong>${sub ? `<small class="dress-piece-meta">${e(sub)}</small>` : ''}</div></li>`;
  }).join('');

  const score = dressHarmonyScore(pieces);
  const openClash = (S.store?.challenges || []).find((row) => row.status !== 'settled' && S.store?.lobby?.[row.id]?.canEnter);
  const themeNote = openClash?.theme
    ? t('closet.readyForTheme', "Ready for '{theme}'", { theme: tDynamic(openClash.theme) })
    : (day.line ? tDynamic(day.line) : t('closet.styledFromArchive', 'Styled from your archive'));
  const countPrefix = pieces.length > 4 ? `${tCount(pieces.length, 'piece', 'piece')} · ` : '';
  const foot = `${countPrefix}${t('closet.atelierScore', 'Atelier Score: {score}% Harmony · {note}', { score, note: themeNote })}`;
  const scrollable = pieces.length > 4;
  const actionsHtml = zh
    ? `<button type="button" class="dress-zh-btn is-shuffle" data-action="dress-shuffle" aria-label="${e(t('closet.shuffleAria', 'Shuffle unlocked pieces'))}"><span>${e(t('closet.shuffleBtn', 'Shuffle Look'))}</span><span aria-hidden="true">↻</span></button><button type="button" class="dress-zh-btn is-lock-in" data-action="dress-lock-in" aria-label="${e(t('closet.lockInAria', 'Lock in fit and verify'))}"><span>${e(t('closet.lockInBtn', 'Lock In Fit'))}</span>${I('Arrow', 16)}</button>`
    : `<button type="button" class="dress-img-btn" data-action="dress-shuffle" aria-label="Shuffle unlocked pieces"><img src="/dress/btn-shuffle.webp" alt="Shuffle Look" draggable="false" data-no-develop></button><button type="button" class="dress-img-btn" data-action="dress-lock-in" aria-label="Lock in fit and verify"><img src="/dress/btn-lock-in.webp" alt="Lock In Fit" draggable="false" data-no-develop></button>`;

  return `<section class="dress-board" aria-label="${e(dressTitle)}"><img class="dress-board-frame" src="/dress/board.webp" alt="" aria-hidden="true" draggable="false" data-no-develop><div class="dress-board-inner">${header}<div class="dress-rail-stage${scrollable ? ' is-scrollable' : ''}"><div class="dress-rail" aria-hidden="true"></div><div class="dress-rail-scroll"><div class="dress-rail-track"><ul class="dress-slots" style="--slots:${pieces.length}" aria-label="${e(t('closet.outfitSlotsAria', 'Outfit slots, {n} of {max} pieces', { n: pieces.length, max: DRESS_MAX }))}">${slotsHtml}</ul></div></div></div><div class="dress-board-actions">${actionsHtml}</div><p class="dress-board-foot">${e(foot)}</p></div></section>`;
}

async function dress(turn, paint) {
  const day = { ...S.closetDay, turn, busy: true, worn: false, note: '' };
  S.closetDay = day; paint();
  const params = new URLSearchParams({ turn });
  if (day.weather?.temp != null) params.set('temp', day.weather.temp);
  if (day.weather?.rain != null) params.set('rain', day.weather.rain);
  try { Object.assign(day, isDemo ? sample(turn, day.weather) : await api(`/closet/today?${params}`)); }
  catch (error) { day.note = error.message; }
  day.busy = false; if (S.closetDay === day) paint();
}

async function checkWeather(paint) {
  const day = S.closetDay || { turn: 0 };
  S.closetDay = day;
  day.busy = true; day.note = ''; paint();
  try {
    let found = { temp: 12, label: 'Light rain', rain: 70, place: 'Demo' };
    if (!isDemo) {
      const { coords } = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { timeout: 8000, maximumAge: 600000 }));
      found = await api(`/weather?lat=${coords.latitude.toFixed(2)}&lon=${coords.longitude.toFixed(2)}`);
    }
    day.weather = {
      temp: found.temp,
      ...(found.rain != null && { rain: found.rain }),
      ...(found.label && { label: found.label }),
      ...(found.place && { place: found.place }),
    };
    await dress(day.turn || 0, paint);
  } catch (error) { day.busy = false; day.note = error.code ? t('closet.locationOff', 'Location is off, so no weather.') : error.message; paint(); }
}

export const wearLine = async (ids) => (isDemo ? dayLine('worn', ids.length) : (await api('/wears', { method: 'POST', json: { item_ids: ids } })).line);

export async function dayAction(action, paint) {
  const day = S.closetDay;
  S.closetGreet = null;
  if (action === 'closet-day-dress') return dress(0, paint);
  if (action === 'closet-day-weather') return checkWeather(paint);
  if (!day || day.busy) return undefined;
  if (action === 'closet-day-another') return dress(day.turn + 1, paint);
  day.busy = true; paint();
  try { day.line = await wearLine(day.itemIds); day.worn = true; day.note = ''; }
  catch (error) { day.note = error.message; }
  day.busy = false; paint();
  return undefined;
}

function weatherBadge(weather) {
  if (!weather || weather.temp == null) return '';
  const parts = [`${Math.round(weather.temp)}°C`];
  if (weather.label) parts.push(tDynamic(weather.label));
  if (weather.rain != null && weather.rain >= 20) parts.push(t('weather.rainChance', '{n}% rain', { n: Math.round(weather.rain) }));
  if (weather.place) parts.push(weather.place);
  return `<p class="closet-weather">${e(parts.join(' · '))}</p>`;
}

export function dayPanel() {
  const wardrobe = S.store.wardrobe || [];
  const day = S.closetDay;
  const off = day?.busy ? 'disabled' : '';
  const button = (action, label, extra = off, kind = '') => `<button type="button" class="button ${kind}" data-action="closet-day-${action}" ${extra}>${label}</button>`;
  const note = day?.note ? `<p role="alert">${e(tDynamic(day.note))}</p>` : '';
  if (S.criticMode) {
    const swap = S.criticResult?.swap;
    const canWear = Boolean(S.criticResult && (S.criticPick || []).length >= 2);
    const wearBtn = canWear
      ? `<button type="button" class="button primary" data-action="critic-wear">${e(t('weather.wearingThis', 'Wearing this'))}</button>`
      : '';
    const swapBtn = swap
      ? `<button type="button" class="button" data-action="critic-swap" data-replace="${e(swap.replaceId)}" data-with="${e(swap.withId)}">${e(t('closet.swapBtn', 'Swap {replace} → {withName}', { replace: swap.replaceName, withName: swap.withName }))}</button>`
      : '';
    return `<div class="closet-day"><div>${wearBtn}${swapBtn}<button type="button" class="button" data-action="closet-critic-toggle">${e(t('closet.done', 'Done'))}</button></div></div>`;
  }
  if (!day?.itemIds) {
    return note ? `<div class="closet-day">${note}</div>` : '';
  }
  const pieces = day.itemIds.map((id) => wardrobe.find((item) => item.id === id)).filter(Boolean);
  const weather = weatherBadge(day.weather);
  const missing = ['cold_missing', 'rain_missing', 'weather_missing'].includes(day.reason);
  return `<div class="closet-day is-look">${weather}${pieces.length ? `<ul>${pieces.map((item) => `<li>${item.image_url ? `<img src="${e(item.image_url)}" alt="">` : I('Wardrobe', 22)}<small>${e(item.name)}</small></li>`).join('')}</ul>` : ''}
  ${[day.memory, day.gap?.line].filter(Boolean).map((text) => `<p>${e(tDynamic(text))}</p>`).join('')}${note}
  <div>${pieces.length ? button('wear', day.worn ? `${I('Check', 14)} ${e(t('closet.wornLogged', 'Noted'))}` : e(t('weather.wearingThis', 'Wearing this')), day.worn ? 'disabled' : off, 'primary') + button('another', e(t('closet.anotherLook', 'Another'))) : ''}${missing ? `<button type="button" class="button primary" data-modal="add-item">${e(t('wardrobe.addPiece', 'Add a piece'))}</button>` : ''}</div></div>`;
}
