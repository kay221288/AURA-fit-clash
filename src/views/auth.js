// Sanctum Sign-In / Sign-Up (Reference 1) and Initiate Oath Signature Contract (Reference 2).
import { S } from '../state.js';
import { closet2dTag, MOOD_FACES } from '../lib/closet2d.js';
import { e, I } from '../lib/ui.js';
import CLOSET from '../lib/closetLines.json';

let authTapCount = 0;
let authBubbleTimer = 0;

function authClosetStage(mood = 'idle') {
  const face = MOOD_FACES[mood] || 'idle';
  const line = S.authClosetLine || '';
  return `<div class="sanctum-bot-wrap" data-auth-bot>
    <div class="sanctum-speech ${line ? 'is-visible' : ''}" role="status" aria-live="polite" data-auth-speech>${e(line)}</div>
    <div class="sanctum-bot" title="Tap C.L.O.S.E.T.">
      <closet-3d mood="${e(mood)}" data-who="auth-closet" aria-label="C.L.O.S.E.T.">${closet2dTag(face, { play: true, who: '2d-auth-closet' })}</closet-3d>
    </div>
  </div>`;
}

export function showAuthClosetLine(root, text, { persist = false } = {}) {
  S.authClosetLine = text;
  const bubble = root?.querySelector('[data-auth-speech]');
  if (bubble) {
    bubble.textContent = text;
    bubble.classList.add('is-visible');
  }
  clearTimeout(authBubbleTimer);
  if (!persist) {
    authBubbleTimer = setTimeout(() => {
      S.authClosetLine = '';
      root?.querySelector('[data-auth-speech]')?.classList.remove('is-visible');
    }, 3800);
  }
}

export function nextAuthClosetLine(screen = 'login') {
  const bank = CLOSET.auth?.[screen] || CLOSET.auth?.login || ['Step up, darling.'];
  const line = bank[authTapCount % bank.length];
  authTapCount += 1;
  return line;
}

export function authGateView() {
  return `<main class="lore-gate" data-auth-screen="gate">
    <section class="lore-gate-inner">
      <p class="lore-gate-brand">AURA <span>Fit &amp; Clash</span></p>
      <h1 class="lore-gate-question">Have you heard about The Order of the Golden Eye?</h1>
      <div class="sanctum-gate-actions">
        <button type="button" class="sanctum-gate-btn sanctum-gate-yes" data-action="gate-yes">Yes (Log in)</button>
        <button type="button" class="sanctum-gate-btn sanctum-gate-no" data-action="gate-no">No (Sign in)</button>
      </div>
    </section>
  </main>`;
}

export function authLoreView() {
  return `<main class="lore-cinema" data-lore-stage>
    <button type="button" class="lore-skip" data-action="lore-skip">Skip</button>
    <button type="button" class="lore-unmute" data-action="lore-unmute" hidden>Tap for sound</button>
    <div class="lore-rotate-prompt" role="alert" aria-live="polite" data-lore-rotate>
      <div class="lore-rotate-card">
        <svg class="lore-rotate-icon" viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="14" y="6" width="20" height="36" rx="4" />
          <line x1="21" y1="36" x2="27" y2="36" />
        </svg>
        <p>Please rotate your phone to landscape</p>
      </div>
    </div>
    <div class="lore-lines" data-lore-lines role="status" aria-live="polite"></div>
    <div class="lore-video-wrap" data-lore-video-wrap hidden>
      <video class="lore-video" data-lore-video src="/lore/lore.mp4" playsinline preload="metadata"></video>
    </div>
  </main>`;
}

export function authFormView({ showPasswordReset = false, showLanding = false } = {}) {
  const login = S.authMode === 'login';
  const toggleBtn = `<button type="button" class="sanctum-pw-toggle" data-action="toggle-password" aria-pressed="false" aria-label="Show password">${I('Eye', 17)}</button>`;

  const signupFields = `<div class="sanctum-grid">
      <label class="sanctum-field">
        <span class="sanctum-label">NAME</span>
        <input name="display_name" type="text" required autocomplete="name" placeholder="Enter your full mortal name" aria-describedby="err-display_name">
        <small class="sanctum-err" id="err-display_name"></small>
      </label>
      <label class="sanctum-field">
        <span class="sanctum-label">GENDER <em class="sanctum-opt">(optional)</em></span>
        <span class="sanctum-select-wrap">
          <select name="gender" aria-label="Gender (optional)">
            <option value="" selected>Select (optional)</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="unspecified">Prefer not to say</option>
          </select>
        </span>
        <small class="sanctum-err" id="err-gender"></small>
      </label>
      <label class="sanctum-field">
        <span class="sanctum-label">EMAIL</span>
        <input name="email" type="email" required autocomplete="email" placeholder="Enter your contact line" aria-describedby="err-email">
        <small class="sanctum-err" id="err-email"></small>
      </label>
      <label class="sanctum-field">
        <span class="sanctum-label">AGE <em class="sanctum-opt">(optional)</em></span>
        <input name="age" type="number" min="13" max="120" inputmode="numeric" placeholder="Years in the mortal realm" aria-describedby="err-age">
        <small class="sanctum-err" id="err-age"></small>
      </label>
    </div>`;

  const loginFields = `<label class="sanctum-field">
      <span class="sanctum-label">EMAIL</span>
      <input name="email" type="email" required autocomplete="email" placeholder="Enter your contact line" aria-describedby="err-email">
      <small class="sanctum-err" id="err-email"></small>
    </label>`;

  const passwordField = `<label class="sanctum-field sanctum-field-full">
      <span class="sanctum-label">PASSWORD</span>
      <span class="sanctum-pw-wrap">
        <input name="password" type="password" required autocomplete="${login ? 'current-password' : 'new-password'}" placeholder="Enter your secret password" aria-describedby="err-password">
        ${toggleBtn}
      </span>
      <small class="sanctum-err" id="err-password"></small>
    </label>`;

  const forgotLink = showPasswordReset
    ? `<span class="sanctum-dot" aria-hidden="true">·</span><button type="button" class="sanctum-link" data-action="auth-forgot">Forgot Seal / Credentials</button>`
    : '';

  return `<main class="sanctum-shell" data-auth-screen="login">
    <section class="sanctum-stage">
      ${authClosetStage('idle')}
      <div class="sanctum-panel auth-card">
        <img class="sanctum-panel-bg" src="/auth/login-frame.webp" alt="" aria-hidden="true" draggable="false">
        <div class="sanctum-panel-inner">
          <div class="sanctum-title-wrap">
            <img class="sanctum-title" src="/auth/login-title.webp" alt="AURA Fit &amp; Clash — The Order of the Golden Eye" draggable="false">
          </div>
          <form id="auth-form" class="sanctum-form" novalidate>
            <div class="sanctum-fields" id="auth-fields-${login ? 'login' : 'signup'}">
              ${login ? loginFields : signupFields}
            </div>
            ${passwordField}
            <div class="sanctum-alert" id="auth-error" role="alert" hidden></div>
            <button class="sanctum-submit" type="submit" aria-label="${login ? 'Sign in and enter the Order' : 'Enter the Order'}">
              <img src="/auth/login-button.webp" alt="ENTER THE ORDER" draggable="false">
              <span class="sanctum-submit-busy" aria-hidden="true">ONE MOMENT…</span>
            </button>
          </form>
          <div class="sanctum-links">
            ${login
              ? `<button type="button" class="sanctum-link" id="auth-switch-signup" data-auth-mode="signup">New to the Order? <strong>Sign Up</strong></button>`
              : `<button type="button" class="sanctum-link" id="auth-switch-login" data-auth-mode="login">Already an Initiate? <strong>Log In</strong></button>`}
            ${forgotLink}
            ${showLanding ? '<span class="sanctum-dot" aria-hidden="true">·</span><a class="sanctum-link" href="/about">What\'s AURA?</a>' : ''}
          </div>
        </div>
      </div>
    </section>
  </main>`;
}

export function authContractView() {
  const mood = S.oathSealing ? 'verified' : 'idle';
  return `<main class="sanctum-shell sanctum-shell-contract" data-auth-screen="contract">
    <section class="sanctum-stage sanctum-stage-contract">
      ${authClosetStage(mood)}
      <div class="contract-frame">
        <img class="contract-frame-border" src="/auth/login-panel.webp" alt="" aria-hidden="true" draggable="false">
        <div class="contract-sheet">
          <img class="contract-paper" src="/auth/contract-paper.webp" alt="" aria-hidden="true" draggable="false">
          <div class="contract-copy">
            <h1 class="contract-brand">AURA</h1>
            <p class="contract-sub">FIT &amp; CLASH</p>
            <p class="contract-order">THE SECRET ORDER OF THE GOLDEN EYE</p>
            <p class="contract-oath">
              I solemnly swear to honor silhouette, respect the archive,<br>
              and wear only what hangs upon my own rack.<br>
              I pledge my eye to the craft, my devotion to the Order,<br>
              and my wardrobe to the arena.
            </p>
            <p class="contract-bound">Henceforth bound as an Initiate.</p>
          </div>
          <div class="contract-sig-area" data-sig-area>
            <canvas id="oath-signature-pad" class="contract-sig-canvas" aria-label="Sign your name as an Initiate"></canvas>
            <span class="contract-sig-hint" data-sig-hint>Draw your signature</span>
            <button type="button" class="contract-sig-clear" data-action="clear-signature" hidden aria-label="Clear signature">Clear</button>
          </div>
          <span class="contract-seal-ring ${S.oathSealing ? 'is-stamped' : ''}" ${S.oathSealing ? '' : 'hidden'} aria-hidden="true" data-oath-ring></span>
          <img class="contract-seal ${S.oathSealing ? 'is-stamped' : ''}" ${S.oathSealing ? '' : 'hidden'} src="/auth/wax-seal.webp" alt="" aria-hidden="true" draggable="false" data-oath-seal>
          <button type="button" class="contract-seal-btn" data-action="seal-oath" aria-label="Seal and enter AURA" ${S.oathSealing ? 'disabled' : ''}></button>
        </div>
      </div>
    </section>
    <footer class="sanctum-footer" aria-hidden="true">BOUND BY OATH · THE ORDER OF THE GOLDEN EYE</footer>
  </main>`;
}
