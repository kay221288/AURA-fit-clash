// Design-preview (VITE_DEMO=1) lessons: the code-drawn colour-swatch questions from the
// Unit 1 draft (lessons/src/unit-1/questions.csv). No photos: real lesson photos come from the
// team and are served by the Python server. Same shape as GET /api/lessons.
const sw = (hexes, weights) => ({ swatches: hexes, ...(weights ? { weights } : {}) });
const q = (id, type, prompt, images, options, answer, why, rule = 'color') => ({ id, type, prompt, images, options, answer, rule, why });

const lessons = [
  { id: 'u1-l1', title: 'Neutrals', card: { title: 'Neutrals are the base', body: 'Black, white, grey, navy, camel and denim go with almost anything.', swatches: ['#1c1c1c', '#f5f2ec', '#8c8c8c', '#1f2a44', '#c19a6b', '#4a6a8a'] }, questions: [
    q('u1-l1-q1', 'pick', 'Which palette is all neutrals?', [sw(['#1f2a44', '#c19a6b', '#f5f2ec']), sw(['#1f2a44', '#e67e22', '#f5f2ec'])], ['A', 'B'], 'A', 'Navy, camel and white are all neutrals. Orange is a colour.'),
    q('u1-l1-q2', 'pick', 'Which base suits a bright red top?', [sw(['#1c1c1c', '#4a6a8a']), sw(['#7b3fa0', '#27ae60'])], ['A', 'B'], 'A', 'Neutrals let one bright lead. Two more colours fight it.'),
    q('u1-l1-q3', 'term', 'Camel is…', [sw(['#c19a6b'])], ['A neutral', 'An accent colour', 'A pastel'], 'A neutral', 'Camel sits with black and navy as a base colour.'),
  ] },
  { id: 'u1-l2', title: 'Monochrome & tonal', card: { title: 'One colour, many shades', body: 'Mix light, mid and dark. Vary the texture so it never goes flat.', swatches: ['#1f3b5c', '#3d6a99', '#9cbbe0'] }, questions: [
    q('u1-l2-q1', 'pick', 'Which is tonal (one colour in several shades)?', [sw(['#1f3b5c', '#3d6a99', '#9cbbe0']), sw(['#1f3b5c', '#c0392b', '#f1c40f'])], ['A', 'B'], 'A', 'Dark, mid and light blue: one colour, three shades.'),
    q('u1-l2-q2', 'pick', 'Which tonal palette has more depth?', [sw(['#3d6a99', '#3f6c9b', '#416e9d']), sw(['#1f3b5c', '#3d6a99', '#9cbbe0'])], ['A', 'B'], 'B', 'Tonal works when the shades step clearly from dark to light.'),
    q('u1-l2-q3', 'term', 'Head-to-toe in one colour is called…', [sw(['#2b2b2b', '#2b2b2b', '#2b2b2b'])], ['Monochrome', 'Colour blocking', 'Complementary'], 'Monochrome', 'Mono = one. One colour from top to shoes.'),
  ] },
  { id: 'u1-l3', title: 'Colour wheel pairs', card: { title: 'Opposites or neighbours', body: 'Opposites on the wheel (blue + orange) are bold. Neighbours (blue + green) are calm.', swatches: ['#2e5cb8', '#e67e22', '#27ae60'] }, questions: [
    q('u1-l3-q1', 'pick', 'Which pair is complementary (opposites on the wheel)?', [sw(['#2e5cb8', '#e67e22']), sw(['#2e5cb8', '#27ae60'])], ['A', 'B'], 'A', 'Blue and orange sit opposite: bold contrast.'),
    q('u1-l3-q2', 'pick', 'Which pair is analogous (neighbours)?', [sw(['#c0392b', '#27ae60']), sw(['#f1c40f', '#e67e22'])], ['A', 'B'], 'B', 'Yellow and orange sit side by side: calm and easy.'),
    q('u1-l3-q3', 'term', 'Purple and yellow are…', [sw(['#7b3fa0', '#f1c40f'])], ['Complementary', 'Analogous', 'Neutral'], 'Complementary', 'They sit opposite each other on the wheel.'),
  ] },
  { id: 'u1-l4', title: 'The 60-30-10 rule', card: { title: '60 · 30 · 10', body: 'A base, a second colour, and one small accent.', swatches: ['#1f2a44', '#f5f2ec', '#c0392b'] }, questions: [
    q('u1-l4-q1', 'pick', 'Which follows 60-30-10?', [sw(['#1f2a44', '#f5f2ec', '#c0392b'], [60, 30, 10]), sw(['#1f2a44', '#f5f2ec', '#c0392b'], [34, 33, 33])], ['A', 'B'], 'A', '60% base, 30% second colour, 10% accent.'),
    q('u1-l4-q2', 'term', 'The red here is the…', [sw(['#1f2a44', '#f5f2ec', '#c0392b'], [60, 30, 10])], ['Base', 'Secondary', 'Accent'], 'Accent', 'The smallest share is the accent: it pulls the eye.'),
    q('u1-l4-q3', 'pick', 'Which has a clear accent?', [sw(['#8c8c8c', '#f5f2ec', '#d4a017'], [60, 30, 10]), sw(['#8c8c8c', '#f5f2ec', '#b5b5b5'], [60, 30, 10])], ['A', 'B'], 'A', 'Mustard stands out against grey and white. Light grey blends in.'),
  ] },
  { id: 'u1-l5', title: 'Warm vs cool & occasion', card: { title: 'Warm or cool', body: 'Warm: red, orange, yellow, camel. Cool: blue, green, purple, grey. Calm colours for interviews, bolder for parties.', swatches: ['#b7410e', '#d4a017', '#2e5cb8', '#7d8ca3'] }, questions: [
    q('u1-l5-q1', 'pick', 'Which palette is all warm?', [sw(['#b7410e', '#d4a017', '#c19a6b']), sw(['#b7410e', '#a8d8ea', '#c8a2c8'])], ['A', 'B'], 'A', 'Rust, mustard and camel all lean warm.'),
    q('u1-l5-q2', 'term', 'This colour is…', [sw(['#7d8ca3'])], ['Warm', 'Cool'], 'Cool', 'Slate is grey with blue in it: cool.'),
  ] },
].map((lesson) => ({ ...lesson, ready: true }));

const ISSUES = ['No neutral anchor', 'Flat tonal (one shade only)', 'Opposites fighting 50/50', 'Too many accents', 'Wrong colour for the occasion'];
const x = (id, image, issue, fixes, fix, why, prompt = 'Judge this fit') => ({ id, prompt, image, issue, fixes, fix, why });
const exam = { id: 'u1-exam', title: 'Color exam', ready: true, pass: 4, issues: ISSUES, items: [
  x('u1-x1', sw(['#e67e22', '#27ae60', '#7b3fa0'], [40, 40, 20]), ISSUES[0], ['Swap one bright for navy or black', 'Add a fourth bright colour', 'Make all three neon'], 'Swap one bright for navy or black', 'Three brights and no neutral: nothing calms them.'),
  x('u1-x2', sw(['#8a8a8a', '#8c8c8c', '#8e8e8e']), ISSUES[1], ['Step one piece much lighter or darker', 'Add a red and a green', 'Make all three the exact same grey'], 'Step one piece much lighter or darker', 'Tonal needs clear steps from dark to light.'),
  x('u1-x3', sw(['#c0392b', '#27ae60'], [50, 50]), ISSUES[2], ['Let one lead and shrink the other to an accent', 'Add a third bright colour', 'Keep them exactly even'], 'Let one lead and shrink the other to an accent', 'Opposites at equal strength fight. Let one lead.'),
  x('u1-x4', sw(['#1f2a44', '#c0392b', '#d4a017', '#7b3fa0'], [55, 15, 15, 15]), ISSUES[3], ['Keep one accent, swap the rest to neutrals', 'Add one more accent', 'Make every accent bigger'], 'Keep one accent, swap the rest to neutrals', 'An accent is about 10%. Three accents compete.'),
  x('u1-x5', sw(['#ff2fa0', '#f5f2ec', '#c6ff00'], [60, 30, 10]), ISSUES[4], ['Swap the pink for navy or grey, keep one calm accent', 'Add neon sneakers', 'Add a second neon colour'], 'Swap the pink for navy or grey, keep one calm accent', 'Neon reads like a party. Keep interview colours calm.', 'Dress code: job interview'),
] };

export const DEMO_LESSONS = { units: [{ id: 'u1', title: 'Color', lessons, exam }] };

// Preview copy of server/aura/lessons.py school_progress.
export function schoolProgress(manifest, refs = []) {
  const paid = new Set(refs);
  const units = manifest.units.map((unit) => {
    const rows = unit.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title, ready: lesson.ready, done: paid.has(`lesson:${lesson.id}`) }));
    const ready = rows.filter((row) => row.ready);
    const exam = unit.exam ? { id: unit.exam.id, ready: unit.exam.ready, unlocked: ready.length > 0 && ready.every((row) => row.done), passed: paid.has(`exam:${unit.id}`) } : null;
    return { id: unit.id, title: unit.title, lessons: rows, exam };
  });
  const lessonsList = units.flatMap((unit) => unit.lessons);
  const current = lessonsList.find((row) => row.ready && !row.done)?.id || units.map((unit) => unit.exam).find((exam) => exam?.ready && exam.unlocked && !exam.passed)?.id || null;
  return { units, current, judge: units.some((unit) => unit.exam?.passed), lessonsDone: lessonsList.filter((row) => row.done).length };
}
