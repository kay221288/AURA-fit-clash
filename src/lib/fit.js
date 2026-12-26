// Wardrobe photos crop to fill their frame; cut-outs and shop pictures are shown whole.
// Every upload is stored as WebP (server/aura/images.py), so the file name says nothing: a cut-out is
// told by really transparent pixels along its edge. We also measure the garment's opaque bounding box
// so small cut-outs with generous transparent margins automatically scale up to fill the card cleanly.
const KEY = 'aura.cutout.v2';
const SIDE = 48;
const TARGET_FILL = 0.92;
const MAX_ZOOM = 2.2;
const asked = new Set();
let known = {};
try { known = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* private mode */ }

const pathOf = (url) => String(url || '').split('?')[0]; // signed URLs change, the path doesn't

export const isWhole = (item) => Boolean(item.ai_tidy) || String(item.image_url).startsWith('/catalog/') || known[pathOf(item.image_url)]?.w === 1;

export function fitStyle(item) {
  const entry = known[pathOf(item?.image_url)];
  if (!entry || entry.w !== 1 || !entry.t) return '';
  return `transform:${entry.t}`;
}

function measureCutout(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, SIDE, SIDE);
  const data = ctx.getImageData(0, 0, SIDE, SIDE).data;
  let clear = 0;
  for (let i = 0; i < SIDE; i += 1) {
    for (const at of [i, (SIDE - 1) * SIDE + i, i * SIDE, i * SIDE + SIDE - 1]) if (data[at * 4 + 3] < 16) clear += 1;
  }
  if (clear <= SIDE) return { w: 0 };
  let minX = SIDE, minY = SIDE, maxX = -1, maxY = -1;
  for (let y = 0; y < SIDE; y += 1) {
    for (let x = 0; x < SIDE; x += 1) {
      if (data[(y * SIDE + x) * 4 + 3] < 24) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return { w: 1 };
  const bw = (maxX - minX + 1) / SIDE;
  const bh = (maxY - minY + 1) / SIDE;
  const cx = (minX + maxX + 1) / (2 * SIDE);
  const cy = (minY + maxY + 1) / (2 * SIDE);
  const scale = Math.min(MAX_ZOOM, Math.max(1, TARGET_FILL / Math.max(bw, bh)));
  const dx = (0.5 - cx) * 100;
  const dy = (0.5 - cy) * 100;
  if (scale <= 1.06 && Math.abs(dx) < 4 && Math.abs(dy) < 4) return { w: 1 };
  const t = `scale(${scale.toFixed(3)}) translate(${dx.toFixed(2)}%, ${dy.toFixed(2)}%)`;
  return { w: 1, t };
}

function applyEntry(node, entry) {
  if (entry?.w !== 1) return;
  node.classList.add('is-whole');
  if (entry.t) node.style.transform = entry.t;
}

function check(shown) {
  const url = shown.getAttribute('src'); const path = pathOf(url);
  if (!url || url.startsWith('blob:')) return;
  if (path in known) { applyEntry(shown, known[path]); return; }
  if (asked.has(path)) return;
  asked.add(path);
  const copy = new Image();
  copy.crossOrigin = 'anonymous';
  copy.onload = () => {
    let entry;
    try { entry = measureCutout(copy); } catch { return; /* unreadable: stays cropped */ }
    known[path] = entry;
    if (!url.startsWith('data:')) { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(known).slice(-300)))); } catch { /* private mode */ } }
    if (entry.w === 1) for (const node of document.querySelectorAll('img.wardrobe-photo')) if (pathOf(node.getAttribute('src')) === path) applyEntry(node, entry);
  };
  copy.src = url;
}

if (typeof document !== 'undefined') {
  document.addEventListener('load', (event) => { if (event.target.matches?.('img.wardrobe-photo')) check(event.target); }, true);
}
