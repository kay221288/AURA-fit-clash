// Background removal for wardrobe photos, on the player's device.
// Loaded with import() only when a photo is picked, so it never sits in the main bundle.
// Model: onnx-community/ormbg-ONNX (Apache-2.0), uint8, ~44 MB, kept in the browser's Cache API after the first run.
import { env, pipeline, RawImage } from '@huggingface/transformers';
// The plain single-file WASM build (~14 MB) served from our origin, not the CDN default.
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';

const MODEL = 'onnx-community/ormbg-ONNX';
const LONG_EDGE = 1600;
const TIMEOUT_MS = 45000;
const MIN_COVER = 0.02; // a mask covering less than 2% of the photo means the model found no garment
const SQUARE = 800; // every cut-out is saved as the same square, like a shop's product shot
const FILL = 0.86; // the garment's longer side fills 86% of the square
const CROP_MARGIN = 0.06; // room around a detected box, so a loose edge isn't clipped

env.allowLocalModels = false; // otherwise it asks our own server for /models/... first
env.useWasmCache = false; // a blob: URL import would need script-src blob:
env.backends.onnx.wasm.wasmPaths = { wasm: ortWasm, mjs: ortMjs };

let segmenter = null;
const load = () => (segmenter ||= pipeline('background-removal', MODEL, { dtype: 'uint8', device: 'wasm' })
  .catch((error) => { segmenter = null; throw error; })); // a failed download can be retried

async function downscaled(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

const toBlob = (canvas, type, quality) => new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('Image encode failed'))), type, quality));

// One garment's region of a photo, as a JPEG. `box` is [left, top, right, bottom] in fractions (from /api/items/detect).
export async function cropPhoto(file, [left, top, right, bottom]) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const margin = CROP_MARGIN * Math.max(right - left, bottom - top);
  const x = Math.max(0, left - margin) * bitmap.width, y = Math.max(0, top - margin) * bitmap.height;
  const w = Math.min(1, right + margin) * bitmap.width - x, h = Math.min(1, bottom + margin) * bitmap.height - y;
  const scale = Math.min(1, LONG_EDGE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d').drawImage(bitmap, x, y, w, h, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return toBlob(canvas, 'image/jpeg', 0.92);
}

// Bounding box of the pixels the mask kept, or null when too little was kept.
function garmentBox(alpha, width, height) {
  let left = width, top = height, right = -1, bottom = -1, kept = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha[(y * width + x) * 4 + 3] < 128) continue;
      kept += 1;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (kept < width * height * MIN_COVER) return null;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

// Studio framing: every piece sits centered on the same square, filling the same share of it.
async function framed(full) {
  const pixels = full.getContext('2d').getImageData(0, 0, full.width, full.height).data;
  const box = garmentBox(pixels, full.width, full.height);
  if (!box) throw new Error('No garment found in this photo.');
  const out = document.createElement('canvas');
  out.width = out.height = SQUARE;
  const scale = (SQUARE * FILL) / Math.max(box.width, box.height);
  const w = Math.round(box.width * scale), h = Math.round(box.height * scale);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, box.left, box.top, box.width, box.height, (SQUARE - w) / 2, (SQUARE - h) / 2, w, h);
  const webp = await toBlob(out, 'image/webp', 0.85); // a tenth of a PNG's size; Safari can't encode WebP and hands back PNG
  return webp.type === 'image/webp' ? webp : toBlob(out, 'image/png');
}

async function cutOut(file) {
  const [remove, source] = await Promise.all([load(), downscaled(file)]);
  const result = await remove(RawImage.fromCanvas(source));
  return framed(result.toCanvas());
}

// A cloud cut-out (a transparent PNG from the server), framed the same way.
async function cutOutRemote(file, remote) {
  const bitmap = await createImageBitmap(await remote(file));
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close();
  return framed(canvas);
}

// Resolves to a transparent PNG Blob of just the garment; rejects on any failure or timeout.
// `remote(file) -> Promise<Blob>` tries a cloud remover first; any failure falls back to the on-device model.
export function removeBackground(file, { remote } = {}) {
  let timer;
  const timeout = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error('Background removal timed out.')), TIMEOUT_MS); });
  const work = remote ? cutOutRemote(file, remote).catch(() => cutOut(file)) : cutOut(file);
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export { garmentBox };
