// Cinematic Lore sequence:
// 1. Black screen + prelude.mp3 + timed typewriter dialogue
// 2. Wait 0.5s -> automatically play /lore/lore.mp4
// 3. Black screen + epilogue.mp3 + timed typewriter dialogue
// 4. Automatically enter the Sign-In / Sign-Up screen

import { t } from './i18n.js';

const preludeCues = () => [
  { at: 0.0, text: t('lore.prelude0', 'Unfamiliar with the Golden Eye?') },
  { at: 3.4, text: t('lore.prelude1', 'Then you arrive at the dusk of a forgotten era.') },
  { at: 7.0, text: t('lore.prelude2', 'Listen closely.') },
];

const epilogueCues = () => [
  { at: 0.0, text: t('lore.epilogue0', 'Yet even in the dark, I saw a rare potential in you.') },
  { at: 4.2, text: t('lore.epilogue1', 'Let me mentor what the world overlooked.') },
  { at: 8.0, text: t('lore.epilogue2', 'Leave your name, and enter the Order.') },
];

let activeSession = null;

export function stopLore() {
  if (typeof document !== 'undefined' && document.documentElement.dataset.loreLandscape) {
    delete document.documentElement.dataset.loreLandscape;
    window.dispatchEvent(new Event('lore-landscape-change'));
  }
  if (!activeSession) return;
  activeSession.stopped = true;
  activeSession.cleanupOrient?.();
  clearTimeout(activeSession.timer);
  cancelAnimationFrame(activeSession.raf);
  if (activeSession.audio) {
    activeSession.audio.pause();
    activeSession.audio.src = '';
  }
  if (activeSession.video) {
    activeSession.video.pause();
    activeSession.video.removeAttribute('src');
    activeSession.video.load();
  }
  activeSession = null;
}

function playTypedAudio(session, stage, { src, cues, fallbackMs, afterMs, onDone }) {
  const textBox = stage.querySelector('[data-lore-lines]');
  const videoWrap = stage.querySelector('[data-lore-video-wrap]');
  if (videoWrap) videoWrap.hidden = true;
  if (textBox) {
    textBox.hidden = false;
    textBox.innerHTML = cues.map((_, i) => `<p class="lore-line" data-cue="${i}"></p>`).join('');
  }
  const cueEls = cues.map((_, i) => textBox?.querySelector(`[data-cue="${i}"]`) || null);
  const cueShown = cues.map(() => '');

  const audio = new Audio(src);
  audio.preload = 'auto';
  session.audio = audio;

  let startedAt = performance.now();
  let pausedAt = 0;
  let ended = false;
  let audioStarted = false;

  const finish = () => {
    if (ended || session.stopped) return;
    ended = true;
    cancelAnimationFrame(session.raf);
    // Ensure every line is fully visible before the pause
    cues.forEach((cue, i) => {
      const el = cueEls[i];
      if (el) { el.textContent = cue.text; el.classList.remove('is-typing'); }
    });
    session.timer = setTimeout(() => {
      if (!session.stopped) onDone();
    }, afterMs);
  };

  audio.addEventListener('ended', finish, { once: true });
  audio.addEventListener('error', () => {
    // Fallback if audio cannot load: let typewriter run on wall clock
    session.timer = setTimeout(finish, fallbackMs);
  }, { once: true });

  const tick = () => {
    if (session.stopped || ended) return;
    if (session.pausedForPortrait) {
      if (!pausedAt) pausedAt = performance.now();
      session.raf = requestAnimationFrame(tick);
      return;
    }
    if (pausedAt) {
      startedAt += performance.now() - pausedAt;
      pausedAt = 0;
    }
    const now = audioStarted && !audio.paused && Number.isFinite(audio.currentTime)
      ? audio.currentTime
      : (performance.now() - startedAt) / 1000;

    let activeIndex = -1;
    cues.forEach((cue, i) => {
      const el = cueEls[i];
      if (!el) return;
      if (now < cue.at) {
        if (cueShown[i]) { cueShown[i] = ''; el.textContent = ''; }
        el.classList.remove('is-typing');
        return;
      }
      const nextAt = i + 1 < cues.length ? cues[i + 1].at - 0.35 : cue.at + Math.max(1.8, cue.text.length * 0.055);
      const span = Math.max(0.8, nextAt - cue.at);
      const progress = Math.min(1, (now - cue.at) / span);
      const count = Math.ceil(cue.text.length * progress);
      const nextText = cue.text.slice(0, count);
      if (cueShown[i] !== nextText) { cueShown[i] = nextText; el.textContent = nextText; }
      if (progress < 1) activeIndex = i;
    });

    cueEls.forEach((el, i) => {
      if (el) el.classList.toggle('is-typing', i === activeIndex);
    });

    if (!audioStarted && now * 1000 >= fallbackMs) {
      finish();
      return;
    }
    session.raf = requestAnimationFrame(tick);
  };

  audio.play().then(() => {
    audioStarted = true;
  }).catch(() => {
    // Autoplay blocked: run pure typewriter fallback so the sequence never stalls
    audioStarted = false;
  });

  session.raf = requestAnimationFrame(tick);
}

function playLoreVideo(session, stage, { onDone }) {
  const textBox = stage.querySelector('[data-lore-lines]');
  const videoWrap = stage.querySelector('[data-lore-video-wrap]');
  const video = stage.querySelector('[data-lore-video]');
  if (textBox) textBox.hidden = true;
  if (videoWrap) videoWrap.hidden = false;
  if (!video) { onDone(); return; }

  session.video = video;
  video.currentTime = 0;
  video.muted = false;

  const done = () => {
    if (session.stopped) return;
    video.pause();
    onDone();
  };

  video.addEventListener('ended', done, { once: true });
  video.addEventListener('error', done, { once: true });

  video.play().catch(() => {
    // If unmuted autoplay is blocked, retry muted and offer a minimal tap-to-unmute pill
    video.muted = true;
    const unmute = stage.querySelector('[data-action="lore-unmute"]');
    if (unmute) unmute.hidden = false;
    video.play().catch(done);
  });
}

export function unmuteLore(root) {
  const video = activeSession?.video || root?.querySelector('[data-lore-video]');
  if (video) {
    video.muted = false;
    video.play().catch(() => {});
  }
  const btn = root?.querySelector('[data-action="lore-unmute"]');
  if (btn) btn.hidden = true;
}

export function startLoreSequence(root, { onComplete }) {
  stopLore();
  const stage = root?.querySelector('[data-lore-stage]');
  if (!stage) { onComplete?.(); return; }

  const session = { stopped: false, started: false, pausedForPortrait: false, timer: 0, raf: 0, audio: null, video: null, cleanupOrient: null };
  activeSession = session;

  // Allow landscape on phones for the cinematic lore act (suppressed portrait-lock until lore ends).
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.loreLandscape = '1';
    window.dispatchEvent(new Event('lore-landscape-change'));
  }

  const begin = () => {
    if (session.started || session.stopped) return;
    session.started = true;
    // 1. Prelude audio + black screen typewriter -> wait 0.5s
    playTypedAudio(session, stage, {
      src: '/lore/prelude.mp3',
      cues: preludeCues(),
      fallbackMs: 11200,
      afterMs: 500,
      onDone: () => {
        // 2. Automatically start lore video
        playLoreVideo(session, stage, {
          onDone: () => {
            // 3. Epilogue audio + black screen typewriter -> enter sign-in screen
            playTypedAudio(session, stage, {
              src: '/lore/epilogue.mp3',
              cues: epilogueCues(),
              fallbackMs: 11800,
              afterMs: 500,
              onDone: () => {
                stopLore();
                onComplete?.();
              },
            });
          },
        });
      },
    });
  };

  const portraitMq = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(max-width: 920px) and (orientation: portrait)')
    : null;
  const promptEl = stage.querySelector('[data-lore-rotate]');

  const syncOrientation = () => {
    if (session.stopped) return;
    const isPhonePortrait = Boolean(portraitMq?.matches);
    if (promptEl) promptEl.setAttribute('aria-hidden', String(!isPhonePortrait));
    if (isPhonePortrait) {
      if (session.started) {
        session.pausedForPortrait = true;
        session.audio?.pause();
        session.video?.pause();
      }
      return;
    }
    if (!session.started) {
      begin();
    } else if (session.pausedForPortrait) {
      session.pausedForPortrait = false;
      if (session.video && !session.video.ended && !stage.querySelector('[data-lore-video-wrap]')?.hidden) {
        session.video.play().catch(() => {});
      } else if (session.audio && !session.audio.ended) {
        session.audio.play().catch(() => {});
      }
    }
  };

  if (portraitMq) {
    portraitMq.addEventListener('change', syncOrientation);
    session.cleanupOrient = () => portraitMq.removeEventListener('change', syncOrientation);
  }
  syncOrientation();
}
