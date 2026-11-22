// /about: a three-round sample duel, the phrase ticker, the mosaic reveal and the sticky CTA.
// The page is rendered by the server (aura/landing.py); nothing here talks to the API.
import './landing.css';

const $ = (selector, scope = document) => scope.querySelector(selector);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const hold = (ms) => new Promise((done) => { setTimeout(done, ms); });
const wait = (ms) => hold(reduced() ? 0 : ms); // motion beats vanish under reduced motion; the crowned hold stays
const watch = (node, onChange, options) => {
  if (!node) return;
  if (!('IntersectionObserver' in window)) { onChange(true); return; }
  new IntersectionObserver(([entry]) => onChange(entry.isIntersecting), options).observe(node);
};

// A shared challenge survives sign-up (and email verification) on this device; the app opens it once.
try { if (document.body.dataset.challenge) localStorage.setItem('aura:shared-challenge', document.body.dataset.challenge); } catch { /* private mode */ }

function duel() {
  const box = $('.lp-duel');
  if (!box) return;
  const looks = JSON.parse($('#lp-looks')?.dataset.looks || '[]');
  const pairs = JSON.parse(box.dataset.pairs || '[]');
  const picks = [...box.querySelectorAll('.pick')];
  const hero = box.closest('.lp-hero');
  const result = $('.lp-result', hero);
  const cta = $('.lp-cta', hero);
  const again = $('.lp-again', hero);
  let round = 0;
  let locked = false;

  const preload = (index) => (pairs[index] || []).forEach((look) => { if (looks[look]) new Image().src = looks[look].src; });
  const show = (index) => Promise.all(pairs[index].map((look, side) => {
    const img = $('img', picks[side]);
    img.src = looks[look].src; img.alt = looks[look].alt;
    return img.decode().catch(() => { });
  }));
  const reset = () => picks.forEach((pick) => { pick.setAttribute('aria-pressed', 'false'); pick.classList.remove('won', 'lost'); });

  picks.forEach((pick) => pick.addEventListener('click', async (event) => {
    if (locked || round >= pairs.length) return;
    locked = true; round += 1;
    picks.forEach((other) => {
      other.setAttribute('aria-pressed', String(other === pick));
      other.classList.toggle('won', other === pick);
      other.classList.toggle('lost', other !== pick);
    });
    const last = round === pairs.length;
    result.textContent = last ? "That's the game." : `Crowned. ${round} of ${pairs.length}.`;
    preload(round);
    await hold(last ? 520 : 1100); // the crown lands (520ms), then rests before the deal
    if (last) {
      hero.classList.add('done'); cta.hidden = false; again.hidden = false;
      if (event.detail === 0) cta.focus(); // keyboard players land on the next step
      locked = false;
      return;
    }
    box.classList.add('out');
    await wait(160);
    reset();
    await show(round);
    result.textContent = '';
    box.classList.remove('out');
    box.classList.add('in');
    await wait(280);
    box.classList.remove('in');
    locked = false;
  }));

  again.addEventListener('click', async () => {
    locked = true; round = 0; reset(); await show(0);
    hero.classList.remove('done'); cta.hidden = true; again.hidden = true; result.textContent = '';
    locked = false; picks[0].focus();
  });
  preload(1);
}

function ticker() {
  const band = $('.lp-ticker');
  const toggle = $('.ticker-toggle', band || undefined);
  if (!band || !toggle) return;
  toggle.addEventListener('click', () => {
    const paused = band.classList.toggle('paused');
    band.classList.toggle('playing', !paused);
    toggle.setAttribute('aria-pressed', String(paused));
    toggle.textContent = paused ? 'Play' : 'Pause';
  });
  watch(band, (seen) => band.classList.toggle('off', !seen));
}

function mosaic() {
  const grid = $('.lp-mosaic');
  grid?.querySelectorAll('li').forEach((tile, index) => tile.style.setProperty('--i', index));
  watch(grid, (seen) => { if (seen) grid.classList.add('in'); }, { threshold: 0.15 });
}

function sticky() {
  const bar = $('.lp-sticky');
  if (!bar) return;
  bar.hidden = false;
  let heroSeen = true;
  let finalSeen = false;
  const update = () => bar.classList.toggle('on', !heroSeen && !finalSeen);
  watch($('.lp-hero'), (seen) => { heroSeen = seen; update(); });
  watch($('.lp-final'), (seen) => { finalSeen = seen; update(); });
}

// One broken part never takes the others down; the reveal arms only once everything ran.
[duel, ticker, mosaic, sticky].forEach((init) => { try { init(); } catch (error) { console.error(error); } });
document.documentElement.classList.add('js');
