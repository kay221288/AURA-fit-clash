// Sanctum Sign-In / Sign-Up (Reference 1) and Initiate Oath Signature Contract (Reference 2).
import { S } from '../state.js';
import { closet2dTag, MOOD_FACES } from '../lib/closet2d.js';
import { e, I } from '../lib/ui.js';
import { authLangToggleHtml, isZh, t, tDynamic } from '../lib/i18n.js';
import CLOSET from '../lib/closetLines.json';

let authTapCount = 0;
let authBubbleTimer = 0;

function authClosetStage(mood = 'idle') {
  const face = MOOD_FACES[mood] || 'idle';
  const line = S.authClosetLine || '';
  return `<div class="sanctum-bot-wrap" data-auth-bot>
    <div class="sanctum-speech ${line ? 'is-visible' : ''}" role="status" aria-live="polite" data-auth-speech data-voice-line="${e(line)}">${e(tDynamic(line))}</div>
    <div class="sanctum-bot" title="${e(t('auth.tapCloset', 'Tap C.L.O.S.E.T.'))}">
      <closet-3d mood="${e(mood)}" data-who="auth-closet" aria-label="C.L.O.S.E.T.">${closet2dTag(face, { play: true, who: '2d-auth-closet' })}</closet-3d>
    </div>
  </div>`;
}

export function showAuthClosetLine(root, text, { persist = false } = {}) {
  S.authClosetLine = text;
  const bubble = root?.querySelector('[data-auth-speech]');
  if (bubble) {
    bubble.dataset.voiceLine = text || '';
    bubble.textContent = text ? tDynamic(text) : '';
    bubble.classList.add('is-visible');
  }
  clearTimeout(authBubbleTimer);
  if (!persist) {
    authBubbleTimer = setTimeout(() => {
      S.authClosetLine = '';
      const node = root?.querySelector('[data-auth-speech]');
      if (node) {
        node.classList.remove('is-visible');
        node.dataset.voiceLine = '';
      }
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
    ${authLangToggleHtml()}
    <section class="lore-gate-inner">
      <p class="lore-gate-brand">AURA <span>Fit &amp; Clash</span></p>
      <h1 class="lore-gate-question">${e(t('auth.gateQuestion', 'Have you heard about The Order of the Golden Eye?'))}</h1>
      <div class="sanctum-gate-actions">
        <button type="button" class="sanctum-gate-btn sanctum-gate-yes" data-action="gate-yes">${e(t('auth.gateYes', 'Yes (Log in)'))}</button>
        <button type="button" class="sanctum-gate-btn sanctum-gate-no" data-action="gate-no">${e(t('auth.gateNo', 'No (Sign up)'))}</button>
      </div>
    </section>
  </main>`;
}

export function authLoreView() {
  return `<main class="lore-cinema" data-lore-stage>
    <button type="button" class="lore-skip" data-action="lore-skip">${e(t('auth.loreSkip', 'Skip'))}</button>
    <button type="button" class="lore-unmute" data-action="lore-unmute" hidden>${e(t('auth.loreTapSound', 'Tap for sound'))}</button>
    <div class="lore-rotate-prompt" role="alert" aria-live="polite" data-lore-rotate>
      <div class="lore-rotate-card">
        <svg class="lore-rotate-icon" viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="14" y="6" width="20" height="36" rx="4" />
          <line x1="21" y1="36" x2="27" y2="36" />
        </svg>
        <p>${e(t('auth.loreRotate', 'Please rotate your phone to landscape'))}</p>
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
  const zh = isZh();
  const toggleBtn = `<button type="button" class="sanctum-pw-toggle" data-action="toggle-password" aria-pressed="false" aria-label="${e(t('auth.showPassword', 'Show password'))}">${I('Eye', 17)}</button>`;
  const optTag = `<em class="sanctum-opt">${e(t('auth.optional', '(optional)'))}</em>`;

  const signupFields = `<div class="sanctum-grid">
      <label class="sanctum-field">
        <span class="sanctum-label">${e(t('auth.labelName', 'NAME'))}</span>
        <input name="display_name" type="text" required autocomplete="name" placeholder="${e(t('auth.placeholderName', 'Enter your full mortal name'))}" aria-describedby="err-display_name">
        <small class="sanctum-err" id="err-display_name"></small>
      </label>
      <label class="sanctum-field">
        <span class="sanctum-label">${e(t('auth.labelGender', 'GENDER'))} ${optTag}</span>
        <span class="sanctum-select-wrap">
          <select name="gender" aria-label="${e(t('auth.labelGender', 'Gender'))} ${e(t('auth.optional', '(optional)'))}">
            <option value="" selected>${e(t('auth.selectOptional', 'Select (optional)'))}</option>
            <option value="female">${e(t('auth.genderFemale', 'Female'))}</option>
            <option value="male">${e(t('auth.genderMale', 'Male'))}</option>
            <option value="unspecified">${e(t('auth.genderUnspecified', 'Prefer not to say'))}</option>
          </select>
        </span>
        <small class="sanctum-err" id="err-gender"></small>
      </label>
      <label class="sanctum-field">
        <span class="sanctum-label">${e(t('auth.labelEmail', 'EMAIL'))}</span>
        <input name="email" type="email" required autocomplete="email" placeholder="${e(t('auth.placeholderEmail', 'Enter your contact line'))}" aria-describedby="err-email">
        <small class="sanctum-err" id="err-email"></small>
      </label>
      <label class="sanctum-field">
        <span class="sanctum-label">${e(t('auth.labelAge', 'AGE'))} ${optTag}</span>
        <input name="age" type="number" min="13" max="120" inputmode="numeric" placeholder="${e(t('auth.placeholderAge', 'Years in the mortal realm'))}" aria-describedby="err-age">
        <small class="sanctum-err" id="err-age"></small>
      </label>
    </div>`;

  const loginFields = `<label class="sanctum-field">
      <span class="sanctum-label">${e(t('auth.labelEmail', 'EMAIL'))}</span>
      <input name="email" type="email" required autocomplete="email" placeholder="${e(t('auth.placeholderEmail', 'Enter your contact line'))}" aria-describedby="err-email">
      <small class="sanctum-err" id="err-email"></small>
    </label>`;

  const passwordField = `<label class="sanctum-field sanctum-field-full">
      <span class="sanctum-label">${e(t('auth.labelPassword', 'PASSWORD'))}</span>
      <span class="sanctum-pw-wrap">
        <input name="password" type="password" required autocomplete="${login ? 'current-password' : 'new-password'}" placeholder="${e(t('auth.placeholderPassword', 'Enter your secret password'))}" aria-describedby="err-password">
        ${toggleBtn}
      </span>
      <small class="sanctum-err" id="err-password"></small>
    </label>`;

  const forgotLink = showPasswordReset
    ? `<span class="sanctum-dot" aria-hidden="true">·</span><button type="button" class="sanctum-link" data-action="auth-forgot">${e(t('auth.forgotCredentials', 'Forgot Seal / Credentials'))}</button>`
    : '';

  const submitInner = zh
    ? `<span class="sanctum-submit-label">${e(t('auth.enterOrder', 'ENTER THE ORDER'))}</span><span class="sanctum-submit-busy" aria-hidden="true">${e(t('auth.oneMoment', 'ONE MOMENT…'))}</span>`
    : `<img src="/auth/login-button.webp" alt="ENTER THE ORDER" draggable="false"><span class="sanctum-submit-busy" aria-hidden="true">ONE MOMENT…</span>`;

  return `<main class="sanctum-shell" data-auth-screen="login">
    ${authLangToggleHtml()}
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
            <button class="sanctum-submit${zh ? ' is-zh' : ''}" type="submit" aria-label="${e(login ? t('auth.enterOrderLoginAria', 'Sign in and enter the Order') : t('auth.enterOrderSignupAria', 'Enter the Order'))}">
              ${submitInner}
            </button>
          </form>
          <div class="sanctum-links">
            ${login
              ? `<button type="button" class="sanctum-link" id="auth-switch-signup" data-auth-mode="signup">${t('auth.newToOrder', 'New to the Order? <strong>Sign Up</strong>')}</button>`
              : `<button type="button" class="sanctum-link" id="auth-switch-login" data-auth-mode="login">${t('auth.alreadyInitiate', 'Already an Initiate? <strong>Log In</strong>')}</button>`}
            ${forgotLink}
            ${showLanding ? `<span class="sanctum-dot" aria-hidden="true">·</span><a class="sanctum-link" href="/about">${e(t('auth.whatsAura', "What's AURA?"))}</a>` : ''}
          </div>
        </div>
      </div>
    </section>
  </main>`;
}

export function authContractView() {
  const mood = S.oathSealing ? 'verified' : 'idle';
  const zh = isZh();
  return `<main class="sanctum-shell sanctum-shell-contract" data-auth-screen="contract">
    ${authLangToggleHtml()}
    <section class="sanctum-stage sanctum-stage-contract">
      ${authClosetStage(mood)}
      <div class="contract-frame">
        <img class="contract-frame-border" src="/auth/login-panel.webp" alt="" aria-hidden="true" draggable="false">
        <div class="contract-sheet">
          <img class="contract-paper" src="/auth/contract-paper.webp" alt="" aria-hidden="true" draggable="false">
          <div class="contract-copy">
            <h1 class="contract-brand">AURA</h1>
            <p class="contract-sub">FIT &amp; CLASH</p>
            <p class="contract-order">${e(t('auth.contractOrder', 'THE SECRET ORDER OF THE GOLDEN EYE'))}</p>
            <p class="contract-oath">${t('auth.contractOath', 'I solemnly swear to honor silhouette, respect the archive,<br>and wear only what hangs upon my own rack.<br>I pledge my eye to the craft, my devotion to the Order,<br>and my wardrobe to the arena.')}</p>
            <p class="contract-bound">${e(t('auth.contractBound', 'Henceforth bound as an Initiate.'))}</p>
          </div>
          ${zh ? `<span class="contract-sig-caption" aria-hidden="true">${e(t('auth.contractSigCaption', 'SIGNATURE OF THE INITIATE'))}</span>` : ''}
          <div class="contract-sig-area" data-sig-area>
            <canvas id="oath-signature-pad" class="contract-sig-canvas" aria-label="${e(t('auth.contractSigAria', 'Sign your name as an Initiate'))}"></canvas>
            <span class="contract-sig-hint" data-sig-hint>${e(t('auth.contractSigHint', 'Draw your signature'))}</span>
            <button type="button" class="contract-sig-clear" data-action="clear-signature" hidden aria-label="${e(t('auth.contractSigClear', 'Clear'))}">${e(t('auth.contractSigClear', 'Clear'))}</button>
          </div>
          <span class="contract-seal-ring ${S.oathSealing ? 'is-stamped' : ''}" ${S.oathSealing ? '' : 'hidden'} aria-hidden="true" data-oath-ring></span>
          <img class="contract-seal ${S.oathSealing ? 'is-stamped' : ''}" ${S.oathSealing ? '' : 'hidden'} src="/auth/wax-seal.webp" alt="" aria-hidden="true" draggable="false" data-oath-seal>
          <button type="button" class="contract-seal-btn${zh ? ' is-zh' : ''}" data-action="seal-oath" aria-label="${e(t('auth.contractSealAria', 'Seal and enter AURA'))}" ${S.oathSealing ? 'disabled' : ''}>${zh ? e(t('auth.contractSealBtn', 'SEAL & ENTER')) : ''}</button>
        </div>
      </div>
    </section>
    <footer class="sanctum-footer" aria-hidden="true">${e(t('auth.contractFooter', 'BOUND BY OATH · THE ORDER OF THE GOLDEN EYE'))}</footer>
  </main>`;
}
