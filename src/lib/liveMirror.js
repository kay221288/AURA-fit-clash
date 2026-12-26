// The mirror camera & snapshot state (S.mirrorShot).
// On phones, mirror capture uses the device's real native Camera app via
// <input type="file" accept="image/*" capture="environment|user"> for full HDR/sensor quality.
// On desktop, the Clash mirror can also open a live webcam preview inside the brass frame.
// Nothing is uploaded here; a shot leaves the device only when the player submits it or saves it locally.
import { S } from '../state.js';

const LONG_SIDE = 1600;
const COUNT_FROM = 3; // seconds to step back before the shutter

let stream = null;
let video = null;
let timer = null;
let run = 0; // bumps on every close, so a camera or a snapshot that arrives late is dropped
let redraw = () => {};

// Phones & tablets use the native Camera app (back or front) instead of low-res web video streams.
export const isPhoneCamera = () => {
  if (typeof navigator === 'undefined') return false;
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')) return true;
  return Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches) && (navigator.maxTouchPoints || 0) > 0;
};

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
    const next = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1920 } } });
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

// Store a native-camera or library photo verbatim (no recompression) as the active mirror shot.
export function setMirrorShot(file) {
  if (!file) return;
  closeCamera();
  if (S.mirrorShotUrl) URL.revokeObjectURL(S.mirrorShotUrl);
  S.mirrorShot = file;
  S.mirrorShotUrl = URL.createObjectURL(file);
}

function shotFilename(file) {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
  const type = String(file?.type || '').toLowerCase();
  const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : type.includes('heic') ? 'heic' : 'jpg';
  return `aura-fit-${stamp}.${ext}`;
}

// Save the current mirror photo to the device: uses the native Share Sheet on phones
// ("Save Image" directly into Photos/Gallery) and falls back to a file download elsewhere.
export async function saveMirrorShot(file = S.mirrorShot) {
  if (!file) return 'none';
  const name = shotFilename(file);
  const type = file.type || 'image/jpeg';
  const named = new File([file], name, { type, lastModified: file.lastModified || Date.now() });
  if (isPhoneCamera() && typeof navigator.share === 'function') {
    try {
      if (!navigator.canShare || navigator.canShare({ files: [named] })) {
        await navigator.share({ files: [named], title: 'AURA Mirror Fit' });
        return 'shared';
      }
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(named);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'saved';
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
    setMirrorShot(new File([blob], 'mirror.jpg', { type: 'image/jpeg' }));
    render();
  }, 'image/jpeg', 0.95);
}

export function clearShot() {
  if (S.mirrorShotUrl) URL.revokeObjectURL(S.mirrorShotUrl);
  S.mirrorShot = null; S.mirrorShotUrl = '';
}

// After every paint: put the video (or the held shot) back in the glass, sync .fit-shot previews,
// and switch the desktop camera off as soon as no glass is on the page.
export function syncMirror(root) {
  for (const preview of root.querySelectorAll('.fit-shot')) {
    const current = preview.querySelector('img')?.getAttribute('src') || '';
    if (S.mirrorShotUrl) {
      if (current !== S.mirrorShotUrl) {
        const img = new Image(); img.src = S.mirrorShotUrl; img.alt = ''; img.setAttribute('data-no-develop', '');
        preview.replaceChildren(img);
      }
    } else if (current) {
      preview.replaceChildren();
    }
  }
  const slot = root.querySelector('[data-mirror]');
  if (!slot) { if (stream || S.mirrorCam !== 'off') closeCamera(); return; }
  if (S.mirrorShot) {
    if (slot.firstElementChild?.getAttribute('src') !== S.mirrorShotUrl) {
      const img = new Image(); img.src = S.mirrorShotUrl; img.alt = 'Your snapshot'; img.className = 'mirror-shot'; img.setAttribute('data-no-develop', '');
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
