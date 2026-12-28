// Add piece review list: every photo picked becomes one row per garment found in it
// (a single piece, or each piece of an outfit selfie). Each row is cut out on the device,
// prefilled from /api/items/detect, and saved only when the player taps Save.
import { e } from './ui.js';
import { cropPhoto } from './photo.js';
import { t, tCategory, tDynamic } from './i18n.js';

export const MAX_PHOTOS = 10;
export const CATEGORIES = ['top', 'bottom', 'dress', 'shoes', 'outerwear', 'accessory'];
const FIRST_RUN = 'Removing background… the first time, the cut-out tool downloads once (about 60 MB).';
const COIN_ART = '/room/tidy-coin.webp';

const pieces = new Map(); // row id -> { crop, cut, ai, pending, urls, detected, tidying }
let activeTidy = null; // per-piece Clean Fit coin tidy handler from app.js
let batch = 0;
let nextId = 0;
let filling = Promise.resolve(); // the photos still being split into rows
// At most 3 cut-outs in flight; cutout.js still runs the on-device model one photo at a time.
const CUT_SLOTS = 3;
let cutting = 0; const waiting = [];
const takeSlot = () => (cutting < CUT_SLOTS ? (cutting += 1, Promise.resolve()) : new Promise((go) => waiting.push(go)));
const freeSlot = () => { const next = waiting.shift(); if (next) next(); else cutting -= 1; }; // hand the slot straight over
const cutter = () => import('./cutout.js');
const MAX_WAIT_S = 60;

// Busy server (429): wait as long as it asks, then try again, up to 3 times. Other errors go straight up.
export async function withRetry(work, onWait = () => {}) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await work(); }
    catch (error) {
      if (error.status !== 429 || attempt === 3) throw error;
      const seconds = Math.min(MAX_WAIT_S, Math.max(1, error.retryAfter || 10));
      onWait(seconds);
      await new Promise((done) => setTimeout(done, seconds * 1000));
    }
  }
}

export function resetQueue(list) {
  batch += 1;
  for (const [id, piece] of pieces) if (!piece.committed) releasePiece(id); // pieces saving in the background stay
  if (list) list.innerHTML = '';
}

// A piece is done with (saved or given up on): free its preview images.
export function releasePiece(id) {
  pieces.get(id)?.urls.forEach((url) => URL.revokeObjectURL(url));
  pieces.delete(id);
}

const categoryOptions = (chosen) => CATEGORIES.map((c) => `<option value="${c}" ${c === chosen ? 'selected' : ''}>${e(tCategory(c[0].toUpperCase() + c.slice(1)))}</option>`).join('');

const CURTAIN_HTML = '<span class="garment-curtain" aria-hidden="true"><span class="garment-curtain-rod"></span><span class="garment-curtain-panel curtain-left"></span><span class="garment-curtain-panel curtain-right"></span><span class="garment-curtain-valance"></span></span>';

function rowHtml(id, url, guess, fallbackCategory) {
  const category = CATEGORIES.includes(guess.category) ? guess.category : fallbackCategory;
  return `<li class="queue-row" data-piece="${id}">
    <button type="button" class="queue-thumb is-working" aria-pressed="false" aria-label="${e(t('pieceQueue.showOriginal', 'Show the original photo'))}" disabled><img src="${url}" alt="">${CURTAIN_HTML}</button>
    <div class="queue-fields">
      <label class="queue-keep"><input type="checkbox" checked> ${e(t('pieceQueue.saveThisPiece', 'Save this piece'))}</label>
      <input name="piece_name" required maxlength="80" placeholder="${e(t('modals.pieceName', 'Piece name'))}" aria-label="${e(t('modals.pieceName', 'Piece name'))}" value="${e(guess.name || '')}">
      <div class="form-row"><select name="piece_category" aria-label="${e(t('modals.category', 'Category'))}">${categoryOptions(category)}</select><input name="piece_color" maxlength="50" placeholder="${e(t('modals.color', 'Color'))}" aria-label="${e(t('modals.color', 'Color'))}" value="${e(guess.color || '')}"></div>
      <small class="queue-status" role="status">${e(t('pieceQueue.firstRun', FIRST_RUN))}</small>
    </div>
  </li>`;
}

function tidyButtonHtml(done = false) {
  const label = done ? t('pieceQueue.regenerate', 'Regenerate') : t('pieceQueue.tidyPhoto', 'Tidy photo');
  return `<button type="button" class="queue-tidy-btn${done ? ' is-done' : ''}" data-queue-tidy><span>${e(label)}</span><span class="coin-cost-chip"><img class="coin-art" src="${COIN_ART}" alt="" width="16" height="16">1</span></button>`;
}

function cutRow(id, row, remote, aiTidy) {
  const piece = pieces.get(id);
  const status = row.querySelector('.queue-status'); const thumb = row.querySelector('.queue-thumb');
  piece.pending = takeSlot().then(async () => {
    if (!pieces.has(id)) return;
    try {
      const { removeBackground } = await cutter();
      piece.cut = await removeBackground(piece.crop, { remote });
      const url = URL.createObjectURL(piece.cut); piece.urls.push(url);
      thumb.querySelector('img').src = url; thumb.dataset.cut = url;
      thumb.disabled = false;
      // A worn piece is cut out with the body around it; a flat-lay photo is the clean fix.
      status.textContent = piece.fromOutfit
        ? t('pieceQueue.cutFromOutfit', 'Cut from your outfit photo. Use 1 Clean Fit coin for a studio shot.')
        : t('pieceQueue.bgRemoved', 'Background removed. Tap the photo to compare, or tidy with 1 coin.');
    } catch {
      status.textContent = t('pieceQueue.bgFailed', "Couldn't remove the background, so the original photo will be saved.");
    } finally {
      thumb.classList.remove('is-working');
      if (aiTidy && pieces.has(id) && !row.querySelector('[data-queue-tidy]')) {
        status.insertAdjacentHTML('beforebegin', tidyButtonHtml(false));
      }
    }
  }).finally(freeSlot);
}

// Explicit per-piece Clean Fit tidy photo (spends 1 coin per garment).
async function tidyRow(id, row, aiTidy) {
  const piece = pieces.get(id);
  if (!piece || piece.tidying || !aiTidy) return;
  const status = row.querySelector('.queue-status');
  const thumb = row.querySelector('.queue-thumb');
  const btn = row.querySelector('[data-queue-tidy]');
  const before = status.textContent;
  piece.tidying = true;
  if (btn) { btn.disabled = true; btn.querySelector('span').textContent = t('pieceQueue.tidying', 'Tidying…'); }
  thumb.classList.add('is-working');
  status.textContent = t('pieceQueue.makingStudio', 'Making the Clean Fit studio photo… this can take up to a minute.');
  const work = (async () => {
    try {
      const realSource = piece.cut || piece.crop;
      const category = row.querySelector('[name=piece_category]')?.value || '';
      piece.ai = await aiTidy(realSource, category);
      if (!pieces.has(id)) return;
      const url = URL.createObjectURL(piece.ai); piece.urls.push(url);
      if (!thumb.dataset.realCut) thumb.dataset.realCut = thumb.dataset.cut || thumb.dataset.original;
      thumb.dataset.original = thumb.dataset.realCut;
      thumb.dataset.cut = url;
      thumb.querySelector('img').src = url;
      thumb.setAttribute('aria-pressed', 'false');
      thumb.classList.remove('is-original');
      thumb.disabled = false; thumb.classList.add('is-ai');
      row.querySelector('.queue-pick')?.remove();
      // AI can invent details (an exposed button fly, a new pocket), so the player picks with both in view.
      const pick = `<div class="queue-pick" role="group" aria-label="${e(t('pieceQueue.photoToShowAria', 'Photo to show'))}">${[['ai', url, t('pieceQueue.aiPhoto', 'AI photo'), true], ['mine', thumb.dataset.original, t('pieceQueue.myPhoto', 'My photo'), false]]
        .map(([choice, src, label, on]) => `<button type="button" class="queue-choice" data-choice="${choice}" aria-pressed="${on}"><img src="${src}" alt="">${e(label)}</button>`).join('')}</div>`;
      status.insertAdjacentHTML('beforebegin', pick);
      if (btn) {
        btn.classList.add('is-done');
        btn.querySelector('span').textContent = t('pieceQueue.regenerate', 'Regenerate');
      }
      status.textContent = t('pieceQueue.samePiecePrompt', 'Same piece? Pick one. Your real photo is kept for checks.');
    } catch (error) {
      status.textContent = error?.status === 402
        ? t('pieceQueue.noCoins', 'No Clean Fit coins left. Top up to tidy this piece.')
        : `${before} (${tDynamic(error.message) || t('pieceQueue.couldNotTidy', 'Could not tidy right now.')})`;
      if (btn) btn.querySelector('span').textContent = piece.ai ? t('pieceQueue.regenerate', 'Regenerate') : t('pieceQueue.tidyPhoto', 'Tidy photo');
    } finally {
      piece.tidying = false;
      thumb.classList.remove('is-working');
      if (btn) btn.disabled = false;
    }
  })();
  piece.pending = piece.pending ? piece.pending.then(() => work) : work;
  await work;
}

export const NOT_A_PHOTO = "This file isn't a photo AURA can read. Use a JPEG, PNG or WebP.";

async function addPhoto(file, list, { detect, remote, aiTidy, fallbackCategory }, mine) {
  const holder = document.createElement('li');
  holder.className = 'queue-row is-finding';
  const preview = URL.createObjectURL(file);
  holder.innerHTML = `<span class="queue-thumb is-working"><img src="${preview}" alt="">${CURTAIN_HTML}</span><small class="queue-status" role="status">${e(t('pieceQueue.findingPieces', 'Finding the pieces in this photo…'))}</small>`;
  list.append(holder);
  let guesses = [];
  const status = holder.querySelector('.queue-status');
  // Not a readable image: leave a note row with no data-piece, so it is never saved.
  const readable = await holder.querySelector('img').decode().then(() => true, () => false);
  if (mine !== batch) { URL.revokeObjectURL(preview); return; }
  if (!readable) {
    URL.revokeObjectURL(preview);
    holder.className = 'queue-row is-note';
    holder.innerHTML = `<small class="queue-status" role="status">${e(t('pieceQueue.notAPhoto', NOT_A_PHOTO))}</small>`;
    return;
  }
  const small = await cropPhoto(file, [0, 0, 1, 1]).catch(() => file); // ~1024 px: a fraction of a phone photo's upload
  try { guesses = await withRetry(() => detect(small), (s) => { status.textContent = t('pieceQueue.busyRetry', 'Busy, trying again in {s} s…', { s }); }); } catch { guesses = []; }
  if (mine !== batch) { URL.revokeObjectURL(preview); return; }
  if (!guesses.length) guesses = [{ name: '', category: null, color: '', box: null }];
  let usedPreview = false;
  for (const guess of guesses) {
    const crop = guess.box ? await cropPhoto(file, guess.box).catch(() => small) : small;
    if (mine !== batch) break;
    const id = `p${nextId += 1}`;
    const url = crop === file ? preview : URL.createObjectURL(crop);
    if (url === preview) usedPreview = true;
    pieces.set(id, { crop, cut: null, pending: null, urls: [url], detected: Boolean(guess.box), fromOutfit: guesses.length > 1 });
    holder.insertAdjacentHTML('beforebegin', rowHtml(id, url, guess, fallbackCategory));
    const row = holder.previousElementSibling; row.querySelector('.queue-thumb').dataset.original = url;
    cutRow(id, row, remote, aiTidy);
  }
  holder.remove();
  if (!usedPreview) URL.revokeObjectURL(preview); // otherwise a row owns it
}

export function fillQueue(files, list, options) {
  filling = fill(files, list, options);
  return filling;
}

async function fill(files, list, { detect, remote, aiTidy = null, fallbackCategory = 'top' }) {
  resetQueue(list);
  activeTidy = aiTidy;
  const mine = batch;
  if (!list.dataset.bound) { // the list node is data-keep, so these survive re-renders
    list.dataset.bound = '1';
    // The big thumb toggles; on an AI row the two choice buttons set it directly and stay in sync.
    const showOriginal = (thumb, original) => {
      thumb.setAttribute('aria-pressed', String(original));
      thumb.setAttribute('aria-label', original ? t('pieceQueue.showCutout', 'Show the clean cut-out') : t('pieceQueue.showOriginal', 'Show the original photo'));
      thumb.classList.toggle('is-original', original);
      thumb.querySelector('img').src = original ? thumb.dataset.original : thumb.dataset.cut;
      thumb.closest('.queue-row')?.querySelectorAll('.queue-choice').forEach((button) => {
        button.setAttribute('aria-pressed', String((button.dataset.choice === 'mine') === original));
      });
    };
    list.addEventListener('click', (event) => {
      const tidyBtn = event.target.closest('button[data-queue-tidy]');
      if (tidyBtn) {
        const row = tidyBtn.closest('.queue-row[data-piece]');
        if (row && activeTidy) tidyRow(row.dataset.piece, row, activeTidy);
        return;
      }
      const choice = event.target.closest('button.queue-choice');
      if (choice) { showOriginal(choice.closest('.queue-row').querySelector('.queue-thumb'), choice.dataset.choice === 'mine'); return; }
      const thumb = event.target.closest('button.queue-thumb');
      if (!thumb || !thumb.dataset.cut) return;
      showOriginal(thumb, thumb.getAttribute('aria-pressed') !== 'true');
    });
    list.addEventListener('change', (event) => {
      if (event.target.type !== 'checkbox') return;
      const row = event.target.closest('.queue-row');
      row.classList.toggle('is-skipped', !event.target.checked);
      row.querySelectorAll('[name^="piece_"]').forEach((field) => { field.disabled = !event.target.checked; });
    });
  }
  for (const file of files.slice(0, MAX_PHOTOS)) {
    if (mine !== batch) return;
    await addPhoto(file, list, { detect, remote, aiTidy, fallbackCategory }, mine);
  }
}

// One FormData per ticked row, ready as soon as that row's cut-out finishes (or fails).
export async function queuedForms(list) {
  await filling.catch(() => {}); // rows for the last pieces in a photo (often shoes and accessories) arrive last
  const forms = [];
  for (const row of list.querySelectorAll('.queue-row[data-piece]')) {
    const piece = pieces.get(row.dataset.piece);
    if (!piece || !row.querySelector('.queue-keep input').checked) continue;
    const fields = { name: row.querySelector('[name=piece_name]').value.trim(), category: row.querySelector('[name=piece_category]').value, color: row.querySelector('[name=piece_color]').value.trim() };
    const useOriginal = row.querySelector('.queue-thumb').getAttribute('aria-pressed') === 'true';
    const ready = piece.pending.then(() => {
      const form = new FormData();
      Object.entries(fields).forEach(([key, value]) => form.set(key, value));
      if (piece.detected) form.set('detected', '1'); // the piece finder already saw clothing here, so the save skips Tidy Check
      const real = piece.cut || piece.crop;
      const realName = piece.cut ? (piece.cut.type === 'image/webp' ? 'piece.webp' : 'piece.png') : piece.crop.name || 'piece.jpg';
      if (piece.ai && !useOriginal) { form.set('image', piece.ai, 'piece-ai.webp'); form.set('photo', real, realName); }
      else if (piece.cut && !useOriginal) form.set('image', piece.cut, realName);
      else if (piece.ai) form.set('image', real, realName); // "original" of an AI row is the real cut-out
      else form.set('image', piece.crop, piece.crop.name || 'piece.jpg');
      return form;
    });
    piece.committed = true; // keeps finishing its cut-out after the sheet closes
    forms.push({ id: row.dataset.piece, fields, ready });
  }
  return forms;
}
