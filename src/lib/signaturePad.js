// Fountain-pen signature pad for the Initiate Oath parchment.
// Supports mouse, trackpad, touch and stylus with velocity/pressure-sensitive ink nib width.

const INK = '#1b120e';
const MIN_DISTANCE = 24; // minimum drawn stroke length (CSS px) to count as signed

export function attachSignaturePad(canvas, { onChange, onDrawStart } = {}) {
  if (!canvas) return null;
  if (canvas._sigPad) return canvas._sigPad;

  const ctx = canvas.getContext('2d');
  let drawing = false;
  let totalDist = 0;
  let signed = false;
  let strokes = []; // stored in normalized [0..1] coords so resizes preserve the ink
  let active = null;
  let lastPt = null;
  let lastMid = null;
  let lastWidth = 1.25;

  const sizeCanvas = () => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  };

  const inkStyle = () => {
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(27, 18, 14, 0.22)';
    ctx.shadowBlur = 0.35;
  };

  const segment = (from, ctrl, to, width) => {
    inkStyle();
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.quadraticCurveTo(ctrl.x, ctrl.y, to.x, to.y);
    ctx.stroke();
  };

  const redraw = () => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    ctx.clearRect(0, 0, rect.width, rect.height);
    for (const s of strokes) {
      if (!s.length) continue;
      if (s.length === 1) {
        const p = s[0];
        inkStyle();
        ctx.beginPath();
        ctx.arc(p.nx * rect.width, p.ny * rect.height, p.w * 0.55, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      let prev = { x: s[0].nx * rect.width, y: s[0].ny * rect.height };
      let mid = prev;
      for (let i = 1; i < s.length; i += 1) {
        const cur = { x: s[i].nx * rect.width, y: s[i].ny * rect.height };
        const nextMid = { x: (prev.x + cur.x) / 2, y: (prev.y + cur.y) / 2 };
        segment(mid, prev, nextMid, s[i].w);
        prev = cur;
        mid = nextMid;
      }
    }
  };

  const pointFrom = (event) => {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    return {
      x,
      y,
      nx: rect.width ? x / rect.width : 0,
      ny: rect.height ? y / rect.height : 0,
      t: event.timeStamp || performance.now(),
      p: event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : 0.5,
    };
  };

  const widthFor = (prev, cur) => {
    const dt = Math.max(1, cur.t - prev.t);
    const dist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const speed = dist / dt; // px per ms
    const speedFactor = Math.max(0, Math.min(1, 1 - speed / 2.2));
    const target = 0.75 + (speedFactor * 0.75 + cur.p * 0.4);
    lastWidth = lastWidth * 0.65 + target * 0.35;
    return lastWidth;
  };

  const notify = () => {
    const next = totalDist >= MIN_DISTANCE;
    if (next !== signed) {
      signed = next;
      onChange?.(signed);
    }
  };

  const down = (event) => {
    if (event.button && event.button !== 0) return;
    sizeCanvas();
    event.preventDefault();
    canvas.setPointerCapture?.(event.pointerId);
    drawing = true;
    const pt = pointFrom(event);
    lastWidth = 1.25;
    lastPt = pt;
    lastMid = pt;
    active = [{ nx: pt.nx, ny: pt.ny, w: lastWidth }];
    strokes.push(active);
    inkStyle();
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, lastWidth * 0.52, 0, Math.PI * 2);
    ctx.fill();
    onDrawStart?.();
  };

  const move = (event) => {
    if (!drawing || !lastPt) return;
    event.preventDefault();
    const events = event.getCoalescedEvents?.() || [event];
    for (const ev of events) {
      const pt = pointFrom(ev);
      const dist = Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y);
      if (dist < 1.2) continue;
      const w = widthFor(lastPt, pt);
      const mid = { x: (lastPt.x + pt.x) / 2, y: (lastPt.y + pt.y) / 2 };
      segment(lastMid, lastPt, mid, w);
      active.push({ nx: pt.nx, ny: pt.ny, w });
      totalDist += dist;
      lastPt = pt;
      lastMid = mid;
    }
    notify();
  };

  const up = () => {
    drawing = false;
    lastPt = null;
    lastMid = null;
    active = null;
  };

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('lostpointercapture', up);

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(sizeCanvas) : null;
  ro?.observe(canvas);
  requestAnimationFrame(sizeCanvas);

  const api = {
    clear() {
      strokes = [];
      totalDist = 0;
      const rect = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width || canvas.width, rect.height || canvas.height);
      notify();
    },
    isSigned: () => signed,
    destroy() {
      ro?.disconnect();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('lostpointercapture', up);
      delete canvas._sigPad;
    },
  };
  canvas._sigPad = api;
  return api;
}
