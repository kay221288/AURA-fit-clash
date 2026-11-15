// Photo helpers that don't need the cut-out model, so the Add piece sheet can use them at once.
export const LONG_EDGE = 1024; // cut-outs end as an 800 px square and remove.bg previews are 0.25 MP, so more is wasted upload
const CROP_MARGIN = 0.06; // room around a detected box, so a loose edge isn't clipped

export const toBlob = (canvas, type, quality) => new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('Image encode failed'))), type, quality));

// One garment's region of a photo, as a JPEG. `box` is [left, top, right, bottom] in fractions (from /api/items/detect).
// [0, 0, 1, 1] gives the whole photo, downscaled: what piece detection needs.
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
