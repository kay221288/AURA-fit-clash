// Design-preview (VITE_DEMO=1) lessons, built by server/aura/lessons.py (no hand-written copy).
// The small outline is bundled for the Learn trail; the full manifest, with every drawn plate,
// is only fetched when a preview player opens the Learn page.
import OUTLINE from '../../lessons/outline.json';

export const DEMO_OUTLINE = OUTLINE;
export const LESSONS_PER_DAY = 2; // legacy mirror
export const CHAPTERS_PER_DAY = 1; // server/aura/rules.py CHAPTERS_PER_DAY

// Preview copy of lessons.public_manifest: photos become /lessons/ URLs and the exam says how
// many to pass. The preview grades exams itself, so their answers stay in.
export async function loadDemoLessons() {
  const { default: manifest } = await import('../../lessons/manifest.json');
  const image = (img) => (img?.file ? { url: `/lessons/${img.file}` } : img);
  const params = (p = {}) => ({
    ...p,
    ...(p.images ? { images: p.images.map(image) } : {}),
    ...(p.looks ? { looks: p.looks.map(image) } : {}),
    ...(p.frames ? { frames: p.frames.map(image) } : {}),
    ...(p.art ? { art: image(p.art) } : {}),
    ...(p.panels ? { panels: p.panels.map((panel) => ({ ...panel, image: image(panel.image) })) } : {}),
    ...(p.card ? { card: image(p.card) } : {}),
  });
  return { units: manifest.units.map((unit) => ({
    ...unit,
    lessons: unit.lessons.map((lesson) => (lesson.ready ? { ...lesson, stages: lesson.stages.map((stage) => ({ ...stage, params: params(stage.params) })) } : { id: lesson.id, title: lesson.title, ready: false })),
    ...(unit.exam ? { exam: { ...unit.exam, pass: Math.min(4, unit.exam.items?.length || 0), items: (unit.exam.items || []).map((item) => ({ ...item, image: image(item.image) })) } } : {}),
  })) };
}

// Preview of GET /api/placement: the keyless display items from the manifest's `placement` block
// (written by the lesson build), option ids "1" and "2" in the order drawn. The answer key lives only in
// lessons/placement.json on the server and is never imported here.
export async function loadDemoPlacement() {
  const { default: manifest } = await import('../../lessons/manifest.json');
  const { prompt, items } = manifest.placement;
  return { prompt, items: items.map((item) => ({ id: item.id, options: item.images.map((image, index) => ({ id: String(index + 1), image })) })) };
}

export async function loadDemoExamKeysZh() {
  const { default: keys } = await import('../../lessons/exam-keys.zh-Hant.json');
  return keys;
}

export const CHAPTER_ONE_REF = /^(lesson:c1-l[0-9]+|exam:c1)$/; // server/aura/rules.py CHAPTER_ONE_REF
export const SKIPPABLE_UNIT = 'c1'; // server/aura/lessons.py SKIPPABLE_UNIT: a passed placement check skips it

// Preview copy of server/aura/lessons.py school_progress (with new_left).
export function schoolProgress(manifest, refs = [], todayRefs = [], placementPassed = false) {
  const paid = new Set(refs);
  let current = null; let open = true;
  let judge = false;
  const units = manifest.units.map((unit) => {
    const skipped = placementPassed && unit.id === SKIPPABLE_UNIT;
    const rows = unit.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title, ready: lesson.ready, done: skipped || paid.has(`lesson:${lesson.id}`), ...(lesson.plate ? { plate: lesson.plate } : {}) }));
    rows.forEach((row) => { if (open && !current && row.ready && !row.done) current = row.id; });
    const ready = rows.filter((row) => row.ready);
    const exam = unit.exam ? { id: unit.exam.id, title: unit.exam.title, ready: unit.exam.ready, unlocked: (open || skipped || paid.has(`exam:${unit.id}`)) && ready.length > 0 && ready.every((row) => row.done), passed: skipped || paid.has(`exam:${unit.id}`) } : null;
    judge = judge || paid.has(`exam:${unit.id}`);
    if (exam && !current && open && exam.ready && exam.unlocked && !exam.passed) current = exam.id;
    const row = { id: unit.id, no: unit.no, title: unit.title, lessons: rows, exam, open, ...(skipped ? { skipped: true } : {}) };
    open = open && ready.every((lesson) => lesson.done) && !(ready.length && exam && exam.ready && !exam.passed);
    return row;
  });
  const lessonsDone = units.flatMap((unit) => unit.lessons).filter((row) => row.done).length;
  const finishedToday = new Set(todayRefs.filter((ref) => /^exam:/.test(ref)).map((ref) => ref.split(':')[1].split('-')[0]));
  return { units, current, judge, lessonsDone, newLeft: Math.max(0, CHAPTERS_PER_DAY - finishedToday.size) };
}
