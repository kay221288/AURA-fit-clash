// C.L.O.S.E.T. button, popover controls, summoned overlay, and shared rack/selfie helpers.
import { S } from '../state.js';
import { e, I } from '../lib/ui.js';
import { MOOD_FACES, closet2dTag } from '../lib/closet2d.js';
import { callLine, rackBlocked, rackPieces } from '../lib/closet.js';
import '../lib/closet3d.js';
import { dayPanel } from '../lib/closetDay.js';
import { muteButton } from '../lib/closetVoice.js';
import { voiceSupported } from '../lib/closetVoiceCmd.js';
import { isGuiding } from './tutorial.js';

// The drawn one stays inside as the fallback where WebGL is off.
const bot = (mood, who) => `<closet-3d mood="${mood}" data-who="${who}" aria-hidden="true">${closet2dTag(MOOD_FACES[mood] || 'idle', { play: true, who: `2d-${who}` })}</closet-3d>`;

const MENU_ICONS = {
  weather: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v2M5.6 5.6l1.4 1.4M3 12h2M17.5 19H7a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 10a3.5 3.5 0 0 1 .5 9z"/></svg>',
  dress: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7a2 2 0 1 0-2-2c0 1.5 2 2 2 3.5L3.5 16a1.5 1.5 0 0 0 1 2.5h15a1.5 1.5 0 0 0 1-2.5L12 8.5"/></svg>',
  audit: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/></svg>',
  critic: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" opacity=".25"/></svg>',
  diary: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  streak: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5c1.5 3.2 5 5.4 5 10.1a5 5 0 1 1-10 0c0-1.9.7-3.6 1.8-4.9.3 1.4 1.1 2.2 2 2.4-.5-2.6.1-5.4 1.2-7.6z"/></svg>',
  music: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  verify: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 7v6c0 5 3.4 7.7 8 9 4.6-1.3 8-4 8-9V7l-8-4Z"/><path d="m9 12 2 2 4-4"/></svg>',
  voice: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5v4M8.5 21.5h7"/></svg>',
};

// A lesson or exam keeps its own top bar clear: he isn't offered while one is playing.
export const closetCallButton = ({ dock = 'floating' } = {}) => {
  if (S.view === 'Learn' && (S.lesson || S.exam)) return '';
  const open = Boolean(S.closetMenuOpen);
  const listening = Boolean(S.voiceListening);
  const awake = Boolean(S.voiceAwake);
  const playingMusic = S.musicTrack >= 0;
  const inner = dock === 'sidebar'
    ? '<img src="/room/robot-button.webp" alt="" width="28" height="28" draggable="false" data-no-develop><span class="closet-call-label">C.L.O.S.E.T.</span>'
    : dock === 'tabbar'
      ? '<span class="closet-tab-orb"><img src="/room/robot-button.webp" alt="" width="48" height="48" draggable="false" data-no-develop></span><span class="closet-call-caption">C.L.O.S.E.T.</span>'
      : '<img src="/room/robot-button.webp" alt="" width="52" height="53" draggable="false" data-no-develop>';
  return `<div class="closet-call-wrap is-dock-${e(dock)}${open ? ' is-open' : ''}${listening ? ' is-listening' : ''}${awake ? ' is-awake' : ''}${playingMusic ? ' is-playing-music' : ''}"><button type="button" class="closet-call" data-action="closet-call" aria-label="C.L.O.S.E.T. menu" title="C.L.O.S.E.T." aria-haspopup="menu" aria-expanded="${open}">${inner}</button></div>`;
};

// Rendered outside .sidebar / .mobile-tabbar so contain:layout + overflow:hidden can never clip it.
export const closetCallPopover = () => {
  if (S.view === 'Learn' && (S.lesson || S.exam)) return '';
  const open = Boolean(S.closetMenuOpen);
  const listening = Boolean(S.voiceListening);
  const awake = Boolean(S.voiceAwake);
  const playingMusic = S.musicTrack >= 0;
  const streakCount = Number(S.store?.streak) || 0;
  const streakKept = Boolean(S.store?.mirrorToday);
  const streakLabel = streakCount > 0 ? `Streak · ${streakCount}` : "Today's fit";
  const item = (key, label, pressed = null, i = 0) => `<button type="button" class="closet-menu-item${pressed ? ' is-on' : ''}" role="menuitem" style="--i:${i}" data-action="closet-menu-${key}"${pressed != null ? ` aria-pressed="${pressed}"` : ''}>${MENU_ICONS[key]}<span>${label}</span></button>`;
  const voiceItem = voiceSupported() ? item('voice', listening ? 'Voice: On' : 'Voice', listening, 7) : '';
  const pill = S.voiceHeard ? `<span class="closet-voice-pill" role="status">“${e(S.voiceHeard)}”</span>` : awake ? '<span class="closet-voice-pill is-awake" role="status">Listening…</span>' : '';
  return `<div class="closet-popover-host${open ? ' is-open' : ''}">${pill}<div class="closet-menu" role="menu" aria-label="C.L.O.S.E.T. controls"${open ? '' : ' hidden'}><div class="closet-menu-group"><span class="closet-menu-label">Stylist</span><div class="closet-menu-grid">${item('dress', 'Dress me', null, 0)}${item('weather', 'Weather', null, 1)}${item('audit', 'Audit closet', null, 2)}${item('critic', 'Color critic', Boolean(S.criticMode), 3)}${item('diary', 'Style diary', null, 4)}${item('streak', streakLabel, streakKept, 5)}</div></div><div class="closet-menu-group"><span class="closet-menu-label">Atelier</span><div class="closet-menu-row">${item('music', 'Music', playingMusic, 6)}${voiceItem}</div></div></div></div>`;
};

// C.L.O.S.E.T. when called, outside the entry sheet. The live region stays in the page while he
// is away, so a screen reader hears the line when he arrives.
export function closetCalled() {
  // Never duplicate C.L.O.S.E.T. while a tutorial guide step or a modal sheet is on screen. A
  // tutorial saved as "on" with no step to show has no guide, so he must still come when called.
  const guiding = isGuiding();
  if (!S.closetCalled) { S.closetSaid = ''; S.closetHome = null; } else if (S.closetHome == null) S.closetHome = S.view === 'Wardrobe' ? ' is-on-wardrobe' : '';
  if (guiding || S.modal) {
    return '<div class="closet-summon"><span class="closet-said" role="status"></span></div>';
  }
  const line = S.closetCalled ? S.closetDay?.line || S.closetGreet?.line || (S.closetSaid ||= callLine(S.view, S.closetTurn)) : '';
  // He stays as he is across pages: no new line, no fresh entrance, no second copy of him
  const home = S.closetHome ?? '';
  const placed = S.closetPos ? ' is-placed' : '';
  const posStyle = S.closetPos ? ` style="left:${Math.round(S.closetPos.left)}px;top:${Math.round(S.closetPos.top)}px"` : '';
  const panel = line ? `<div class="closet-called${home}${placed}" data-turn="${S.closetTurn}"${posStyle}><span class="closet-swoop-rail" aria-hidden="true"></span><div class="closet-bot">${bot(S.closetGreet?.face || 'idle', 'called')}</div><p class="closet-bubble"><span class="closet-name">C.L.O.S.E.T.</span><span class="closet-line" aria-hidden="true">${e(line)}</span></p><button type="button" class="closet-dismiss" data-action="closet-dismiss" aria-label="Send C.L.O.S.E.T. away">${I('Close', 16)}</button>${muteButton()}${dayPanel()}</div>` : '';
  return `<div class="closet-summon"><span class="closet-said" role="status">${e(line)}</span>${panel}</div>`;
}

export const rackReady = () => !rackBlocked(rackPieces(S.rack, S.store.wardrobe || []).map((p) => p.category));

// A snapshot from the Clash mirror stands in for a chosen file until the player picks another.
export const heldShot = () => (S.mirrorShot ? `<img src="${e(S.mirrorShotUrl)}" alt="" data-no-develop>` : '');
