// The Clash tab's live mirror: the player's own camera inside the brass frame, and one snapshot held
// in memory (S.mirrorShot). Nothing is uploaded here; a shot leaves the device only when the player
// submits it as an entry or as Today's fit.
import { S } from '../state.js';

const LONG_SIDE = 1600;
const COUNT_FROM = 3; // seconds to step back before the shutter

let stream = null;
let video = null;
let timer = null;
let run = 0; // bumps on every close, so a camera or a snapshot that arrives late is dropped
let redraw = () => {};

function closeCamera(state = 'off') {
  run += 1;
  clearInterval(timer); timer = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  if (video) { video.remove(); video.srcObject = null; }
  S.mirrorCam = state; S.mirrorCount = 0;
}

export async function openMirror(render) {
  redraw = render;
  if (S.mirrorCam === 'starting' || S.mirrorCam === 'live') return;
  closeCamera('starting'); const mine = run; render();
  try {
    const next = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', height: { ideal: 1280 } } });
    if (mine !== run) { next.getTracks().forEach((track) => track.stop()); return; }
    stream = next; S.mirrorCam = 'live';
    stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (mine === run) { closeCamera('denied'); redraw(); } });
  } catch {
    if (mine !== run) return;
    closeCamera('denied'); // refused, no camera, or not a secure page
  }
  render();
}

export function snapMirror(render) {
  redraw = render;
  if (S.mirrorCam !== 'live' || timer) return;
  const mine = run;
  S.mirrorCount = COUNT_FROM; render();
  timer = setInterval(() => {
    if (mine !== run) return;
    S.mirrorCount -= 1;
    if (S.mirrorCount > 0) { render(); return; }
    clearInterval(timer); timer = null;
    capture(mine, render);
  }, 1000);
}

// What the glass shows is what is kept: the frame is cropped to the mirror's shape and flipped the
// same way as the preview (clash.css).
function capture(mine, render) {
  const slot = document.querySelector('[data-mirror]');
  const width = video?.videoWidth; const height = video?.videoHeight;
  if (!slot || !width || !height) { render(); return; }
  const shape = slot.clientWidth / slot.clientHeight || width / height;
  const sw = Math.min(width, height * shape); const sh = Math.min(height, width / shape);
  const scale = Math.min(1, LONG_SIDE / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d');
  // the same flipped view the mirror shows, so the shot looks like what the player saw
  ctx.translate(canvas.width, 0); ctx.scale(-1, 1);
  ctx.drawImage(video, (width - sw) / 2, (height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
  canvas.toBlob((blob) => {
    if (mine !== run || !blob) return;
    clearShot();
    S.mirrorShot = new File([blob], 'mirror.jpg', { type: 'image/jpeg' });
    S.mirrorShotUrl = URL.createObjectURL(blob);
    closeCamera(); render();
  }, 'image/jpeg', 0.9);
}

export function clearShot() {
  if (S.mirrorShotUrl) URL.revokeObjectURL(S.mirrorShotUrl);
  S.mirrorShot = null; S.mirrorShotUrl = '';
}

// After every paint: put the video (or the held shot) back in the glass, and switch the camera off as
// soon as no glass is on the page. The slot is data-keep, so re-renders leave its contents alone.
export function syncMirror(root) {
  const slot = root.querySelector('[data-mirror]');
  if (!slot) { if (stream || S.mirrorCam !== 'off') closeCamera(); return; }
  if (S.mirrorShot) {
    if (slot.firstElementChild?.getAttribute('src') !== S.mirrorShotUrl) {
      const img = new Image(); img.src = S.mirrorShotUrl; img.alt = 'Your snapshot'; img.className = 'mirror-shot';
      slot.replaceChildren(img);
    }
    return;
  }
  if (!stream) { slot.replaceChildren(); return; }
  video ||= Object.assign(document.createElement('video'), { muted: true, autoplay: true, playsInline: true });
  video.setAttribute('playsinline', ''); video.setAttribute('aria-label', 'Your camera, as a mirror');
  if (video.srcObject !== stream) video.srcObject = stream;
  if (video.parentNode !== slot) slot.replaceChildren(video);
  if (video.paused) video.play()?.catch?.(() => {}); // iOS pauses a video that was moved
}

// A camera never stays on behind a hidden tab.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (stream || S.mirrorCam === 'starting')) { closeCamera(); redraw(); }
  });
}
