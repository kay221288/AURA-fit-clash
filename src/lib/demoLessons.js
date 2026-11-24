// Design-preview (VITE_DEMO=1) lessons, built by server/aura/lessons.py (no hand-written copy).
// The small outline is bundled for the Learn trail; the full manifest, with every drawn plate,
// is only fetched when a preview player opens the Learn page.
import OUTLINE from '../../lessons/outline.json';

export const DEMO_OUTLINE = OUTLINE;
export const LESSONS_PER_DAY = 2; // server/aura/rules.py LESSONS_PER_DAY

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
    ...(p.card ? { card: image(p.card) } : {}),
  });
  return { units: manifest.units.map((unit) => ({
    ...unit,
    lessons: unit.lessons.map((lesson) => (lesson.ready ? { ...lesson, stages: lesson.stages.map((stage) => ({ ...stage, params: params(stage.params) })) } : { id: lesson.id, title: lesson.title, ready: false })),
    ...(unit.exam ? { exam: { ...unit.exam, pass: Math.min(4, unit.exam.items?.length || 0), items: (unit.exam.items || []).map((item) => ({ ...item, image: image(item.image) })) } } : {}),
  })) };
}

// Preview copy of server/aura/lessons.py school_progress (with new_left).
export function schoolProgress(manifest, refs = [], todayRefs = []) {
  const paid = new Set(refs);
  let current = null; let nextExam = null;
  const units = manifest.units.map((unit) => {
    const rows = unit.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title, ready: lesson.ready, done: paid.has(`lesson:${lesson.id}`), ...(lesson.plate ? { plate: lesson.plate } : {}) }));
    rows.forEach((row) => { if (!current && row.ready && !row.done) current = row.id; });
    const ready = rows.filter((row) => row.ready);
    const exam = unit.exam ? { id: unit.exam.id, title: unit.exam.title, ready: unit.exam.ready, unlocked: ready.length > 0 && ready.every((row) => row.done), passed: paid.has(`exam:${unit.id}`) } : null;
    if (exam && !nextExam && !current && exam.ready && exam.unlocked && !exam.passed) nextExam = exam.id;
    return { id: unit.id, no: unit.no, title: unit.title, lessons: rows, exam };
  });
  const lessonsDone = units.flatMap((unit) => unit.lessons).filter((row) => row.done).length;
  const fresh = todayRefs.filter((ref) => /^(lesson|exam):/.test(ref)).length;
  return { units, current: current || nextExam, judge: units.some((unit) => unit.exam?.passed), lessonsDone, newLeft: Math.max(0, LESSONS_PER_DAY - fresh) };
}
