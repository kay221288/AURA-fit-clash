// Cinematic Lore sequence:
// 1. Black screen + prelude.mp3 + timed typewriter dialogue
// 2. Wait 0.5s -> automatically play /lore/lore.mp4
// 3. Black screen + epilogue.mp3 + timed typewriter dialogue
// 4. Automatically enter the Sign-In / Sign-Up screen

const PRELUDE_CUES = [
  { at: 0.0, text: 'Unfamiliar with the Golden Eye?' },
  { at: 3.4, text: 'Then you arrive at the dusk of a forgotten era.' },
  { at: 7.0, text: 'Listen closely.' },
];

const EPILOGUE_CUES = [
  { at: 0.0, text: 'Yet even in the dark, I saw a rare potential in you.' },
  { at: 4.2, text: 'Let me mentor what the world overlooked.' },
  { at: 8.0, text: 'Leave your name, and enter the Order.' },
];

let activeSession = null;

export function stopLore() {
  if (!activeSession) return;
  activeSession.stopped = true;
  clearTimeout(activeSession.timer);
  cancelAnimationFrame(activeSession.raf);
  if (activeSession.audio) {
    activeSession.audio.pause();
    activeSession.audio.src = '';
  }
  if (activeSession.video) {
    activeSession.video.pause();
    activeSession.video.src = '';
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

  const audio = new Audio(src);
  audio.preload = 'auto';
  session.audio = audio;

  const startedAt = performance.now();
  let ended = false;
  let audioStarted = false;

  const finish = () => {
    if (ended || session.stopped) return;
    ended = true;
    cancelAnimationFrame(session.raf);
    // Ensure every line is fully visible before the pause
    cues.forEach((cue, i) => {
      const el = textBox?.querySelector(`[data-cue="${i}"]`);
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
    const now = audioStarted && !audio.paused && Number.isFinite(audio.currentTime)
      ? audio.currentTime
      : (performance.now() - startedAt) / 1000;

    let activeIndex = -1;
    cues.forEach((cue, i) => {
      const el = textBox?.querySelector(`[data-cue="${i}"]`);
      if (!el) return;
      if (now < cue.at) {
        el.textContent = '';
        el.classList.remove('is-typing');
        return;
      }
      const nextAt = i + 1 < cues.length ? cues[i + 1].at - 0.35 : cue.at + Math.max(1.8, cue.text.length * 0.055);
      const span = Math.max(0.8, nextAt - cue.at);
      const progress = Math.min(1, (now - cue.at) / span);
      const count = Math.ceil(cue.text.length * progress);
      el.textContent = cue.text.slice(0, count);
      if (progress < 1) activeIndex = i;
    });

    cues.forEach((_, i) => {
      const el = textBox?.querySelector(`[data-cue="${i}"]`);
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
    // If unmuted autoplay is blocked, retry muted so video still plays automatically
    video.muted = true;
    video.play().catch(done);
  });
}

export function startLoreSequence(root, { onComplete }) {
  stopLore();
  const stage = root?.querySelector('[data-lore-stage]');
  if (!stage) { onComplete?.(); return; }

  const session = { stopped: false, timer: 0, raf: 0, audio: null, video: null };
  activeSession = session;

  // 1. Prelude audio + black screen typewriter -> wait 0.5s
  playTypedAudio(session, stage, {
    src: '/lore/prelude.mp3',
    cues: PRELUDE_CUES,
    fallbackMs: 11200,
    afterMs: 500,
    onDone: () => {
      // 2. Automatically start lore video
      playLoreVideo(session, stage, {
        onDone: () => {
          // 3. Epilogue audio + black screen typewriter -> enter sign-in screen
          playTypedAudio(session, stage, {
            src: '/lore/epilogue.mp3',
            cues: EPILOGUE_CUES,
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
}
