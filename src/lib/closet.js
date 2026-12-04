// C.L.O.S.E.T. (Circuit Lord of Outfit Supremacy, Elegance, and Taste): the clash-entry stylist.
// The rack rules mirror server/aura/rules.py rack_issues; the lines come from server/aura/stylist.py
// through the generated closetLines.json (a server test keeps the two in sync).
import CLOSET from './closetLines.json';

const ORDER = ['top', 'outerwear', 'dress', 'bottom', 'shoes', 'accessory'];
const ISSUES = ['empty', 'need_two', 'rack_full', 'no_base', 'dress_and_bottom', 'two_bottoms', 'no_shoes'];
export const RACK_MAX = CLOSET.max;
const BLOCKING = new Set(CLOSET.blocking);

// Pieces on the rack, in hanging order (the order the server reports slots in).
export const rackPieces = (ids, wardrobe) => ids
  .map((id) => wardrobe.find((item) => item.id === id)).filter(Boolean)
  .sort((a, b) => ORDER.indexOf(String(a.category).toLowerCase()) - ORDER.indexOf(String(b.category).toLowerCase()));

export function rackIssues(categories) {
  const cats = {}; categories.forEach((c) => { const key = String(c || '').toLowerCase(); cats[key] = (cats[key] || 0) + 1; });
  const count = categories.length;
  if (!count) return ['empty'];
  const found = new Set();
  if (count + (cats.dress ? 1 : 0) < 2) found.add('need_two');
  if (count > RACK_MAX) found.add('rack_full');
  if (!cats.dress && !(cats.top && cats.bottom)) found.add('no_base');
  if (cats.dress && cats.bottom) found.add('dress_and_bottom');
  if ((cats.bottom || 0) > 1) found.add('two_bottoms');
  if (!cats.shoes) found.add('no_shoes');
  return ISSUES.filter((code) => found.has(code));
}

export const rackBlocked = (categories) => rackIssues(categories).find((code) => BLOCKING.has(code)) || null;

// The same rack hears the same line; a change of rack may change it.
const pick = (lines, seed) => { let h = 0; for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return lines[h % lines.length]; };
export const rackLine = (pieces) => {
  const code = rackIssues(pieces.map((p) => p.category))[0] || 'ready';
  return { code, line: pick(CLOSET.lines[code], pieces.map((p) => p.id).join('|') || code) };
};

// What he says when called to a page. `turn` counts the calls, so he doesn't repeat himself at once.
export const callLine = (view, turn) => { const bank = CLOSET.call[String(view).toLowerCase()] || CLOSET.call.other; return bank[turn % bank.length]; };

// Design preview only: fake the scan. A rack with outerwear "fails" (the coat isn't in the photo
// and a denim jacket is), so both verdicts can be seen without a server.
export function demoScan(pieces) {
  const coat = pieces.findIndex((p) => String(p.category).toLowerCase() === 'outerwear');
  const v = { status: coat < 0 ? 'pass' : 'fail', unlisted: coat < 0 ? [] : ['denim jacket'], pieces: pieces.map((p, i) => ({ label: p.name, seen: i !== coat })) };
  const closet = coat < 0
    ? { verdict: 'verified', line: pick(CLOSET.scan.verified, pieces.map((p) => p.id).join()), slots: [], unlisted: [] }
    : { verdict: 'mismatch', line: pick(CLOSET.scan.mismatch_unlisted, 'demo').replace('{piece}', 'denim jacket'), slots: [coat], unlisted: ['denim jacket'] };
  return { v, closet };
}

// The man himself: a chrome hanger-headed couturier with one heavy-lidded eye and a silk bow tie.
// The lid is the face: closet.css moves .cl-lid and .cl-under for each verdict.
const CHROME = `<defs><linearGradient id="cl-chrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbfaf8"/><stop offset=".42" stop-color="#b9b4ae"/><stop offset=".5" stop-color="#77716b"/><stop offset=".62" stop-color="#cfcac4"/><stop offset="1" stop-color="#8c8680"/></linearGradient>
<radialGradient id="cl-eye" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff"/><stop offset=".35" style="stop-color: var(--closet-eye)"/><stop offset="1" style="stop-color: var(--closet-eye); stop-opacity: 0"/></radialGradient>
<clipPath id="cl-socket"><circle cx="60" cy="45" r="12"/></clipPath></defs>`;
const HEAD = `<path class="cl-hook" d="M60 22V14c0-5 4-8 8.5-8S77 9 77 13.5 73.5 19 70 19" fill="none" stroke="url(#cl-chrome)" stroke-width="3.2" stroke-linecap="round"/>
<rect class="cl-head" x="16" y="22" width="88" height="46" rx="23" fill="url(#cl-chrome)"/>
<rect class="cl-visor" x="25" y="31" width="70" height="28" rx="14"/>
<circle cx="60" cy="45" r="15" fill="url(#cl-eye)" opacity=".4"/>
<g clip-path="url(#cl-socket)"><circle class="cl-iris" cx="60" cy="45" r="9.5"/><circle class="cl-pupil" cx="60" cy="46" r="4"/><circle cx="63.5" cy="45" r="1.7" fill="#fff"/>
<g class="cl-lid"><g class="cl-blink"><path class="cl-shade" d="M44 14h32v28.5L44 39z"/><path class="cl-lash" d="M44 39 76 42.5" fill="none" stroke-width="2.4"/></g></g>
<g class="cl-under"><path d="M44 70V58q16-9 32 0v12z" fill="url(#cl-chrome)"/></g></g>
<circle class="cl-socket" cx="60" cy="45" r="12" fill="none" stroke="url(#cl-chrome)" stroke-width="1.4"/>
<rect class="cl-neck" x="55" y="67" width="10" height="6" rx="2" fill="url(#cl-chrome)"/>`;
const BOW = `<path class="cl-bow" d="M60 79 43 70.5v17zM60 79l17-8.5v17z"/><circle class="cl-knot" cx="60" cy="79" r="3.6"/>`;
// Full body only: tuxedo, champagne pin, one hand to the chin and one held out, appraising.
const TUX = `<path class="cl-tux" d="M60 72c-23 0-33 14-33 33 0 20 14 31 33 31s33-11 33-31c0-19-10-33-33-33z"/>
<path class="cl-shirt" d="M47 73.5 60 118l13-44.500q-13-3-26 0z"/>
<path class="cl-lapel" d="M47 73.5 60 118l-18-20 5-5-8-7zM73 73.5 60 118l18-20-5-5 8-7z"/>
<circle class="cl-pin" cx="79" cy="101" r="2.6"/>`;
const arm = (d) => `<path class="cl-arm" d="${d}" fill="none" stroke="url(#cl-chrome)" stroke-width="6" stroke-linecap="round"/><path class="cl-joint" d="${d}" fill="none" stroke-width="6" stroke-dasharray="1 7"/>`;
const hand = (x, y, turn) => `<g transform="translate(${x} ${y}) rotate(${turn})"><path class="cl-fingers" d="M-3.500-4-6-13M0-5V-15M3.500-4 6-13M5 0 12-4" fill="none" stroke="url(#cl-chrome)" stroke-width="2.800" stroke-linecap="round"/><circle r="6" fill="url(#cl-chrome)"/></g>`;
const ARMS = `${arm('M29 99C4 114-2 92 20 79')}${hand(23, 76, 28)}${arm('M89 92c14 22 30 18 35-6')}${hand(125, 82, 14)}`;

export const closetBot = (full = false) => `<svg class="closet-bot-svg" viewBox="${full ? '-4 0 148 148' : '0 0 120 100'}" aria-hidden="true" focusable="false">
${CHROME}${full ? TUX : ''}${HEAD}${BOW}${full ? ARMS : ''}
<ellipse class="cl-glow" cx="60" cy="${full ? 144 : 96}" rx="24" ry="2.6"/>
</svg>`;

const hanger = `<svg class="closet-hanger" viewBox="0 0 48 22" aria-hidden="true" focusable="false"><path d="M24 7V5a3 3 0 1 1 3 3M24 7 3 19h42z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
export { hanger };
