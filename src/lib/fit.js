// Wardrobe photos crop to fill their frame; cut-outs and shop pictures are shown whole.
// Every upload is stored as WebP (server/aura/images.py), so the file name says nothing: a cut-out is
// told by really transparent pixels along its edge. They are read from a separate copy of the photo, so
// the one on screen can never break; if storage refuses that, the photo simply stays cropped.
const KEY = 'aura.cutout.v1';
const SIDE = 32;
const asked = new Set();
let known = {};
try { known = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* private mode */ }

const pathOf = (url) => String(url).split('?')[0]; // signed URLs change, the path doesn't

export const isWhole = (item) => Boolean(item.ai_tidy) || String(item.image_url).startsWith('/catalog/') || known[pathOf(item.image_url)] === 1;

function edgeIsClear(image) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, SIDE, SIDE);
  const data = ctx.getImageData(0, 0, SIDE, SIDE).data;
  let clear = 0;
  for (let i = 0; i < SIDE; i += 1) {
    for (const at of [i, (SIDE - 1) * SIDE + i, i * SIDE, i * SIDE + SIDE - 1]) if (data[at * 4 + 3] < 16) clear += 1;
  }
  return clear > SIDE; // more than a quarter of the edge
}

function check(shown) {
  const url = shown.getAttribute('src'); const path = pathOf(url);
  if (path in known || asked.has(path) || url.startsWith('blob:')) return;
  asked.add(path);
  const copy = new Image();
  copy.crossOrigin = 'anonymous';
  copy.onload = () => {
    try { known[path] = edgeIsClear(copy) ? 1 : 0; } catch { return; /* unreadable: stays cropped */ }
    if (!url.startsWith('data:')) { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(known).slice(-300)))); } catch { /* private mode */ } }
    if (known[path] === 1) for (const node of document.querySelectorAll('img.wardrobe-photo')) if (pathOf(node.getAttribute('src')) === path) node.classList.add('is-whole');
  };
  copy.src = url;
}

if (typeof document !== 'undefined') {
  document.addEventListener('load', (event) => { if (event.target.matches?.('img.wardrobe-photo')) check(event.target); }, true);
}
