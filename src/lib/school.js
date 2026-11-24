import { S } from '../state.js';
import { api } from './api.js';
import { demoLearn, isDemo } from './demoStore.js';
import { DEMO_LESSONS } from './demoLessons.js';

// The Style School controller: loads the lessons once, runs a lesson (rule card, questions,
// wrong answers come back at the end) and an exam (issue + fix per outfit), and saves results.
// The server re-grades and pays (server/aura/routes/school.py); a lesson pays once, ever.

let ctx = { render: () => {}, refresh: async () => {}, showError: () => {}, rewardToast: () => {}, focus: () => {} };
const initSchool = (hooks) => { ctx = { ...ctx, ...hooks }; };

let loading = null;
function loadLessons() {
  if (S.lessons || loading) return loading;
  if (isDemo) { S.lessons = DEMO_LESSONS; return null; }
  loading = api('/lessons')
    .then((data) => { S.lessons = data; ctx.render(); })
    .catch((error) => ctx.showError(error))
    .finally(() => { loading = null; });
  return loading;
}

const findLesson = (id) => (S.lessons?.units || []).flatMap((unit) => unit.lessons || []).find((lesson) => lesson.id === id);
const findUnit = (id) => (S.lessons?.units || []).find((unit) => unit.id === id);

async function startLesson(id) {
  if (!S.lessons) await loadLessons();
  const lesson = findLesson(id);
  if (!lesson?.questions?.length) { ctx.showError(new Error('That lesson isn’t ready yet.')); return; }
  S.lesson = {
    lesson, stage: lesson.card ? 'card' : 'q', queue: lesson.questions.map((q) => q.id), total: lesson.questions.length,
    cleared: 0, picked: null, checked: false, correct: false, seen: new Set(), final: {}, firstRight: 0, round: 0, streakRun: 0,
    result: null, saving: false, error: '',
  };
  window.scrollTo(0, 0);
  ctx.render(); ctx.focus('.focus-title');
}

function check() {
  const run = S.lesson; if (!run || !run.picked || run.checked) return;
  const question = run.lesson.questions.find((q) => q.id === run.queue[0]);
  const firstTry = !run.seen.has(question.id);
  run.seen.add(question.id);
  run.correct = run.picked === question.answer;
  run.checked = true;
  if (run.correct) { run.final[question.id] = run.picked; run.cleared += 1; run.streakRun += 1; if (firstTry) run.firstRight += 1; }
  else run.streakRun = 0;
  ctx.render();
}

function next() {
  const run = S.lesson; if (!run?.checked) return;
  const current = run.queue.shift();
  if (!run.correct) run.queue.push(current); // a wrong answer comes back at the end
  run.picked = null; run.checked = false; run.correct = false; run.round += 1;
  window.scrollTo(0, 0);
  if (!run.queue.length) { run.stage = 'end'; saveLesson(); return; }
  ctx.render(); ctx.focus('.focus-title');
}

async function saveLesson() {
  const run = S.lesson; if (!run) return;
  run.saving = true; run.error = ''; ctx.render(); ctx.focus('.focus-title');
  try {
    if (isDemo) {
      const ref = `lesson:${run.lesson.id}`; const paid = S.store.lessonRefs?.includes(ref) ? 0 : 10;
      S.store = demoLearn(S.store, ref, paid);
      run.result = { paid, streak: S.store.streak };
    } else {
      run.result = await api(`/lessons/${encodeURIComponent(run.lesson.id)}/complete`, { method: 'POST', json: { answers: run.final } });
      await ctx.refresh();
    }
    if (run.result.paid) ctx.rewardToast(`+${run.result.paid} AURA · Lesson`);
  } catch (error) { run.error = error.message || 'Could not save the lesson.'; }
  run.saving = false;
  if (S.lesson === run) ctx.render();
}

function startExam(unitId) {
  const unit = findUnit(unitId);
  if (!unit?.exam?.items?.length) { ctx.showError(new Error('That exam isn’t ready yet.')); return; }
  S.exam = { unitId, exam: unit.exam, index: 0, answers: {}, stage: 'q', result: null, error: '' };
  window.scrollTo(0, 0);
  ctx.render(); ctx.focus('.focus-title');
}

function examAnswer(field, value) {
  const run = S.exam; if (!run || run.stage !== 'q') return;
  const item = run.exam.items[run.index];
  run.answers[item.id] = { ...(run.answers[item.id] || {}), [field]: value };
  ctx.render();
}

function examNext() {
  const run = S.exam; if (!run) return;
  const item = run.exam.items[run.index]; const answer = run.answers[item.id] || {};
  if (!answer.issue || !answer.fix) return;
  window.scrollTo(0, 0);
  if (run.index + 1 < run.exam.items.length) { run.index += 1; ctx.render(); ctx.focus('.focus-title'); return; }
  run.stage = 'result'; submitExam();
}

// Grades locally in demo mode with the same rule as aura/lessons.py grade_exam.
function gradeHere(exam, answers) {
  const results = exam.items.map((item) => { const a = answers[item.id] || {}; const issueOk = a.issue === item.issue; const fixOk = a.fix === item.fix; return { id: item.id, issueOk, fixOk, ok: issueOk && fixOk, issue: item.issue, fix: item.fix, why: item.why }; });
  const correct = results.filter((row) => row.ok).length;
  return { results, correct, total: results.length, passed: correct >= Math.min(4, results.length) };
}

async function submitExam() {
  const run = S.exam; if (!run) return;
  run.result = null; run.error = ''; ctx.render(); ctx.focus('.focus-title');
  const answers = Object.fromEntries(Object.entries(run.answers).map(([id, a]) => [id, { issue: a.issue, fix: a.fix }]));
  try {
    if (isDemo) {
      const graded = gradeHere(run.exam, answers); const ref = `exam:${run.unitId}`;
      const paid = graded.passed && !S.store.lessonRefs?.includes(ref) ? 40 : 0;
      if (graded.passed) S.store = demoLearn(S.store, ref, paid);
      run.result = { ...graded, paid, streak: S.store.streak };
    } else {
      run.result = await api(`/exams/${encodeURIComponent(run.unitId)}/submit`, { method: 'POST', json: { answers } });
      if (run.result.passed) await ctx.refresh();
    }
    if (run.result.paid) ctx.rewardToast(`+${run.result.paid} AURA · Exam passed`);
  } catch (error) { run.error = error.message || 'Could not grade the exam.'; }
  if (S.exam === run) { ctx.render(); ctx.focus('.focus-title'); }
}

// Every data-action that starts with lesson- or exam- lands here. Returns true when handled.
function schoolAction(action, id) {
  const run = S.lesson;
  const handlers = {
    'lesson-start': () => startLesson(id),
    'lesson-begin': () => { if (run) { run.stage = 'q'; ctx.render(); ctx.focus('.focus-title'); } },
    'lesson-option': () => { if (run && !run.checked) { run.picked = id; ctx.render(); } },
    'lesson-check': check,
    'lesson-next': next,
    'lesson-save': saveLesson,
    'lesson-quit': () => { S.lesson = null; ctx.render(); },
    'exam-start': () => startExam(id),
    'exam-issue': () => examAnswer('issue', id),
    'exam-fix': () => examAnswer('fix', id),
    'exam-next': examNext,
    'exam-submit': submitExam,
    'exam-retry': () => { if (S.exam) { S.exam = { ...S.exam, index: 0, answers: {}, stage: 'q', result: null, error: '' }; ctx.render(); ctx.focus('.focus-title'); } },
    'exam-quit': () => { S.exam = null; ctx.render(); },
  };
  const handler = handlers[action];
  if (!handler) return false;
  handler();
  return true;
}

// The exam note keeps what was typed across re-renders.
function schoolInput(event) {
  if (event.target.id !== 'exam-note' || !S.exam) return;
  const item = S.exam.exam.items[S.exam.index];
  S.exam.answers[item.id] = { ...(S.exam.answers[item.id] || {}), note: event.target.value };
}

// Number keys pick an option; Enter checks, then continues. Not while typing.
function schoolKey(event) {
  if ((!S.lesson && !S.exam) || S.modal || event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.target.closest?.('textarea, input')) return false;
  const digit = Number(event.key);
  if (S.lesson?.stage === 'q') {
    const question = S.lesson.lesson.questions.find((q) => q.id === S.lesson.queue[0]);
    if (digit >= 1 && digit <= question.options.length && !S.lesson.checked) {
      // for a pick pair the keys follow the sides on screen
      const buttons = [...document.querySelectorAll('[data-action="lesson-option"]')];
      const option = buttons[digit - 1]?.dataset.id;
      if (option) { schoolAction('lesson-option', option); return true; }
    }
    if (event.key === 'Enter' && !event.target.closest?.('button')) { if (S.lesson.checked) next(); else check(); return true; }
  }
  return false;
}

export { initSchool, loadLessons, schoolAction, schoolInput, schoolKey };
