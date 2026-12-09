// C.L.O.S.E.T. in 2D: a transparent still for each expression, and for some a clip that plays
// once and settles back to idle. The art is built by scripts/closet2d_assets.py. It lives in a
// shadow root, so the app's page morphs leave it alone.

const CLIPS = new Set(['hello', 'shocked', 'approving', 'blink', 'point-side', 'tap']);
// Where a clip settles: they all start and end on idle, except the tap, which holds the point.
const REST = { tap: 'point-side' };

// What happens in the game -> his face.
export const EXPRESSIONS = {
  correct: 'approving', perfect: 'proud', wrong: 'shocked', streakLost: 'sulking',
  scanning: 'scanning', empty: 'curious', firstVisit: 'hello', judged: 'judging', guide: 'guide',
};
// The 3D robot's moods, for the places the drawn one stands in for it (no WebGL).
export const MOOD_FACES = {
  idle: 'idle', ready: 'idle', scanning: 'scanning', mismatch: 'shocked', verified: 'approving', judging: 'judging', retake: 'sulking',
};

export const closet2dTag = (name, { play = false, who = '', kind = '' } = {}) => `<closet-2d name="${name}"${play ? ' play' : ''}${who ? ` data-who="${who}"` : ''}${kind ? ` class="${kind}"` : ''} aria-hidden="true"></closet-2d>`;

// Shows `name` on `el` (a <closet-2d>, or any element to put one in), playing its clip once if asked.
export function closet2d(el, name, { play = true } = {}) {
  let host = el.localName === 'closet-2d' ? el : el.querySelector(':scope > closet-2d');
  if (!host) { host = document.createElement('closet-2d'); host.setAttribute('aria-hidden', 'true'); el.append(host); }
  played.delete(host.getAttribute('data-who'));
  host.shown = null;
  host.toggleAttribute('play', play);
  host.setAttribute('name', name);
  return host;
}

const played = new Map(); // data-who -> { name, gone }: a repaint doesn't replay a clip
const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
// Safari draws VP9 without its alpha, so it gets the HEVC copy.
const EXT = typeof navigator !== 'undefined' && /apple/i.test(navigator.vendor) ? 'mov' : 'webm';
const still = (name) => `/closet2d/${name}.webp`;

const STYLE = '<style>:host{display:block;position:relative;aspect-ratio:1;pointer-events:none}img,video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;transition:opacity .16s linear}.off{opacity:0}</style><img alt="" loading="lazy" decoding="async" draggable="false">';

const Base = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;
class Closet2D extends Base {
  static get observedAttributes() { return ['name', 'play']; }

  connectedCallback() {
    if (!this.shadowRoot) { this.attachShadow({ mode: 'open' }).innerHTML = STYLE; this.img = this.shadowRoot.querySelector('img'); }
    this.shown = null; this.visible = false;
    // Nothing loads or moves until he can be seen (inside <closet-3d> he never is while the 3D one works).
    if (typeof IntersectionObserver !== 'function') { this.visible = true; this.queue(); return; }
    this.io = new IntersectionObserver((entries) => {
      this.visible = entries[entries.length - 1].isIntersecting;
      if (this.visible) this.queue(); else this.halt();
    });
    this.io.observe(this);
  }

  disconnectedCallback() {
    this.io?.disconnect(); this.halt();
    const kept = played.get(this.getAttribute('data-who')); if (kept) kept.gone = performance.now();
  }

  attributeChangedCallback(_name, was, now) { if (was !== now && this.img) this.queue(); }

  // name and play often change together: act once, after both.
  queue() {
    if (this.waiting) return;
    this.waiting = true;
    queueMicrotask(() => { this.waiting = false; if (this.isConnected && this.visible) this.show(); });
  }

  show() {
    const name = this.getAttribute('name') || 'idle';
    const clip = this.hasAttribute('play') && CLIPS.has(name);
    const key = `${name}:${clip}`;
    if (this.shown === key) { this.rest(this.face); return; } // back in view: carry on
    this.shown = key; this.halt();
    if (!clip || calm.matches) { this.rest(REST[name] || (name === 'blink' && clip ? 'idle' : name)); return; }
    const who = this.getAttribute('data-who');
    const before = who && played.get(who);
    if (who) played.set(who, { name, gone: null });
    if (before && before.name === name && (before.gone === null || performance.now() - before.gone < 400)) { this.rest(REST[name] || 'idle'); return; }
    this.play(name, REST[name] || 'idle');
  }

  rest(face) {
    this.face = face;
    if (this.video) return;
    if (this.img.getAttribute('src') !== still(face)) this.img.src = still(face);
    this.img.classList.remove('off');
    clearTimeout(this.timer);
    if (face === 'idle' && !calm.matches) this.timer = setTimeout(() => this.blink(), 5000 + Math.random() * 7000);
  }

  blink() { if (document.hidden) this.rest('idle'); else this.play('blink', 'idle'); }

  play(clip, after) {
    clearTimeout(this.timer);
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.preload = 'auto'; video.className = 'off';
    video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
    this.video = video; this.face = after;
    if (clip !== 'blink') this.img.src = still(`${clip}.poster`); // a blink keeps idle up while it loads
    else if (!this.img.getAttribute('src')) this.img.src = still('idle');
    this.img.classList.remove('off');
    const settle = () => {
      if (this.video !== video) return;
      this.video = null; this.rest(after);
      video.classList.add('off'); setTimeout(() => video.remove(), 200);
    };
    video.addEventListener('playing', () => {
      if (this.video !== video) return;
      video.classList.remove('off'); this.img.classList.add('off'); this.img.src = still(after);
    }, { once: true });
    video.addEventListener('ended', settle, { once: true });
    video.addEventListener('error', settle, { once: true });
    video.src = `/closet2d/${clip}.${EXT}`;
    this.shadowRoot.append(video);
    video.play().catch(settle); // autoplay refused or offline: the still will do
  }

  halt() {
    clearTimeout(this.timer);
    if (this.video) { this.video.remove(); this.video = null; this.img.classList.remove('off'); this.img.src = still(this.face || 'idle'); }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('closet-2d')) customElements.define('closet-2d', Closet2D);
