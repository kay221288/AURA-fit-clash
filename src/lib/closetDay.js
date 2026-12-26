// C.L.O.S.E.T. when called: "Dress me" and "Wearing this" (server/aura/closet.py chooses),
// his greeting after a streak or an absence, and what he says when poked or sent off mid-sentence.
import { S } from '../state.js';
import { lookGreeting } from './closetLooks.js';
import { api } from './api.js';
import { isDemo } from './demoStore.js';
import CLOSET from './closetLines.json';
import { e, I } from './ui.js';

const dayLine = (bank, n = 0) => CLOSET.day[bank][n % CLOSET.day[bank].length];
// One <i> per letter, so it types out (game.css) while the text itself is whole for the voice.
const say = (node, text) => {
  const heard = node?.matches('.closet-called') && node.parentElement.querySelector('.closet-said');
  if (heard) heard.textContent = text; // the called one's line is read out from here
  node?.querySelector('.closet-line')?.replaceChildren(...[...text].map((letter, at) => { const i = document.createElement('i'); i.style.setProperty('--c', at); i.textContent = letter; return i; }));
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
function sample(turn, weather) {
  const of = (kind) => (S.store.wardrobe || []).filter((item) => String(item.category || '').toLowerCase() === kind);
  const looks = [...of('dress').map((dress) => [dress]), ...of('top').flatMap((top) => of('bottom').map((bottom) => [top, bottom]))];
  const temp = weather?.temp; const rain = weather?.rain;
  if (!looks.length) {
    const reason = temp != null || rain != null ? 'weather_missing' : 'no_outfit';
    return { itemIds: [], reason, line: dayLine(reason, turn) };
  }
  const coat = of('outerwear')[0];
  const hasShoes = of('shoes').length > 0;
  const look = [...looks[turn % looks.length]];
  let reason = 'today';
  if (temp != null && temp < 18) {
    if (coat) { look.splice(1, 0, coat); reason = 'cold'; }
    else reason = 'cold_missing';
  } else if (temp != null && temp >= 28) {
    reason = 'hot';
  }
  if (rain != null && rain >= 50) {
    if (coat && hasShoes) {
      if (!look.includes(coat)) look.splice(1, 0, coat);
      reason = 'rain';
    } else reason = 'rain_missing';
  }
  return { itemIds: look.map((item) => item.id), reason, line: dayLine(reason, turn), gap: hasShoes ? null : { line: dayLine('gap').replace('{piece}', 'pair of shoes').replace('{count}', looks.length) } };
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
  } catch (error) { day.busy = false; day.note = error.code ? 'Location is off, so no weather.' : error.message; paint(); }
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
  if (weather.label) parts.push(weather.label);
  if (weather.rain != null && weather.rain >= 20) parts.push(`${Math.round(weather.rain)}% rain`);
  if (weather.place) parts.push(weather.place);
  return `<p class="closet-weather">${e(parts.join(' · '))}</p>`;
}

export function dayPanel() {
  const wardrobe = S.store.wardrobe || [];
  const day = S.closetDay;
  const off = day?.busy ? 'disabled' : '';
  const button = (action, label, extra = off, kind = '') => `<button type="button" class="button ${kind}" data-action="closet-day-${action}" ${extra}>${label}</button>`;
  const note = day?.note ? `<p role="alert">${e(day.note)}</p>` : '';
  if (S.criticMode) {
    const swap = S.criticResult?.swap;
    const swapBtn = swap
      ? `<button type="button" class="button primary" data-action="critic-swap" data-replace="${e(swap.replaceId)}" data-with="${e(swap.withId)}">Swap ${e(swap.replaceName)} → ${e(swap.withName)}</button>`
      : '';
    return `<div class="closet-day"><div>${swapBtn}<button type="button" class="button" data-action="closet-critic-toggle">Done</button></div></div>`;
  }
  if (!day?.itemIds) {
    return note ? `<div class="closet-day">${note}</div>` : '';
  }
  const pieces = day.itemIds.map((id) => wardrobe.find((item) => item.id === id)).filter(Boolean);
  const weather = weatherBadge(day.weather);
  const missing = ['cold_missing', 'rain_missing', 'weather_missing'].includes(day.reason);
  return `<div class="closet-day is-look">${weather}${pieces.length ? `<ul>${pieces.map((item) => `<li>${item.image_url ? `<img src="${e(item.image_url)}" alt="">` : I('Wardrobe', 22)}<small>${e(item.name)}</small></li>`).join('')}</ul>` : ''}
  ${[day.memory, day.gap?.line].filter(Boolean).map((text) => `<p>${e(text)}</p>`).join('')}${note}
  <div>${pieces.length ? button('wear', day.worn ? `${I('Check', 14)} Noted` : 'Wearing this', day.worn ? 'disabled' : off, 'primary') + button('another', 'Another') : ''}${missing ? '<button type="button" class="button primary" data-modal="add-item">Add a piece</button>' : ''}</div></div>`;
}
