import { S } from '../state.js';
import { api } from './api.js';
import { demoLearn, isDemo } from './demoStore.js';
import { loadDemoExamKeysZh, loadDemoLessons } from './demoLessons.js';
import { playSfx } from './sfx.js';
import { ensureLessonI18n, isZh, t } from './i18n.js';

// The Style Academy controller: loads the lessons once, runs a lesson (a concept plate, then
// stages; a wrong answer comes back at the end), a practice round of missed stages, and a chapter
// exam (issue + fix per look). The server re-grades and pays (server/aura/routes/school.py):
// a lesson pays once, ever, and only 2 new lessons a day.

let ctx = { render: () => {}, transition: (fn) => fn(), refresh: async () => {}, showError: () => {}, rewardToast: () => {}, focus: () => {} };
const initSchool = (hooks) => { ctx = { ...ctx, ...hooks }; };

let loading = null;
function loadLessons({ quiet = false } = {}) {
  if (S.lessons || loading) return loading;
  loading = (isDemo ? loadDemoLessons() : api('/lessons'))
    .then((data) => { S.lessons = data; if (S.store) ctx.render(); })
    .catch((error) => { if (!quiet) ctx.showError(error); })
    .finally(() => { loading = null; });
  return loading;
}

const allLessons = () => (S.lessons?.units || []).flatMap((unit) => unit.lessons || []);
const findLesson = (id) => allLessons().find((lesson) => lesson.id === id);
const findUnit = (id) => (S.lessons?.units || []).find((unit) => unit.id === id);
const findUnitOfLesson = (id) => (S.lessons?.units || []).find((unit) => (unit.lessons || []).some((lesson) => lesson.id === id))?.id || null;
const answerable = (stage) => stage.mechanic !== 'concept';

// Same rule as aura/lessons.py stage_correct.
function stageCorrect(stage, given) {
  if (stage.mechanic === 'concept') return true;
  if (stage.mechanic === 'slider') { const value = Number(given); return given != null && Number.isFinite(value) && Math.abs(value - Number(stage.answer)) <= stage.params.tolerance + 1e-9; }
  return given === stage.answer;
}

// -- missed stages, kept on this device for practice ---------------------------
const MISS_KEY = 'aura.misses';
function misses() { try { return JSON.parse(localStorage.getItem(MISS_KEY) || '{}') || {}; } catch { return {}; } }
function saveMisses(map) { try { localStorage.setItem(MISS_KEY, JSON.stringify(map)); } catch { /* private mode: practice just stays empty */ } }
function rememberMiss(stageId, lessonId) { const map = misses(); map[stageId] = lessonId; saveMisses(map); }
function forgetMiss(stageId) { const map = misses(); if (stageId in map) { delete map[stageId]; saveMisses(map); } }
// The missed stages that still exist in the loaded lessons.
function practiceStages() {
  const map = misses();
  return allLessons().flatMap((lesson) => (lesson.stages || []).filter((stage) => map[stage.id] === lesson.id && answerable(stage)));
}

function newRun(lesson, practice = false) {
  return {
    lesson, practice, queue: lesson.stages.map((stage) => stage.id), total: lesson.stages.length,
    cleared: 0, picked: null, checked: false, correct: false, seen: new Set(), final: {}, firstRight: 0, round: 0, streakRun: 0,
    result: null, saving: false, error: '', stage: 'play',
  };
}

async function startLesson(id) {
  if (isZh()) await ensureLessonI18n();
  if (!S.lessons) await loadLessons();
  const lesson = findLesson(id);
  if (!lesson?.stages?.length) { ctx.showError(new Error(t('school.lessonNotReady', 'That lesson isn’t ready yet.'))); return; }
  await ctx.transition(() => {
    S.lesson = newRun(lesson);
    window.scrollTo({ top: 0, behavior: 'instant' });
    ctx.render();
  });
  ctx.focus('.focus-title');
}

async function startPractice() {
  if (!S.lessons) await loadLessons();
  const stages = practiceStages().slice(0, 8);
  if (!stages.length) return;
  await ctx.transition(() => {
    S.lesson = newRun({ id: 'practice', title: 'Practice', stages }, true);
    window.scrollTo({ top: 0, behavior: 'instant' });
    ctx.render();
  });
  ctx.focus('.focus-title');
}

const currentStage = (run) => run.lesson.stages.find((stage) => stage.id === run.queue[0]);

function check() {
  const run = S.lesson; if (!run || run.picked == null || run.checked) return;
  const stage = currentStage(run);
  const firstTry = !run.seen.has(stage.id);
  run.seen.add(stage.id);
  run.correct = stageCorrect(stage, run.picked);
  run.checked = true;
  if (run.correct) {
    playSfx('right');
    run.final[stage.id] = run.picked; run.cleared += 1; run.streakRun += 1;
    if (firstTry) run.firstRight += 1;
    if (run.practice) forgetMiss(stage.id);
  } else {
    playSfx('wrong');
    run.streakRun = 0;
    if (firstTry && !run.practice) rememberMiss(stage.id, run.lesson.id);
  }
  ctx.render();
}

function advance() {
  const run = S.lesson; if (!run) return;
  if (!run.queue.length) { run.stage = 'end'; saveLesson(); window.scrollTo({ top: 0, behavior: 'instant' }); return; }
  const stage = currentStage(run);
  if (stage.mechanic === 'slider') run.slider = stage.params.start; // the ruler starts where the author put it
  ctx.render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  ctx.focus('.focus-title');
}

// The concept plate: read it, then on to the puzzle.
function begin() {
  const run = S.lesson; if (!run) return;
  const stage = currentStage(run); if (!stage || answerable(stage)) return;
  run.queue.shift(); run.cleared += 1; run.round += 1;
  advance();
}

function next() {
  const run = S.lesson; if (!run?.checked) return;
  const current = run.queue.shift();
  if (!run.correct) run.queue.push(current); // a wrong answer comes back at the end
  run.picked = null; run.checked = false; run.correct = false; run.round += 1;
  advance();
}

async function saveLesson() {
  const run = S.lesson; if (!run) return;
  if (run.practice) {
    run.result = { paid: 0, streak: S.store.streak };
    playSfx('lessonDone');
    ctx.render(); ctx.focus('.focus-title'); return;
  }
  run.saving = true; run.error = ''; ctx.render(); ctx.focus('.focus-title');
  const prevLevel = S.store.level?.level || 0;
  try {
    if (isDemo) {
      const ref = `lesson:${run.lesson.id}`; const done = S.store.lessonRefs?.includes(ref);
      if (!done && !S.store.school?.newLeft) throw new Error('One chapter a day. More tomorrow.');
      const before = S.store.auraPoints || 0; const wasKept = S.store.today?.streakPaid;
      S.store = demoLearn(S.store, ref, done ? 0 : 10);
      const kept = !wasKept && S.store.today?.streakPaid ? S.store.today.streakReward : 0; // its own reward, not the lesson's
      run.result = { paid: (S.store.auraPoints || 0) - before - kept, streak: S.store.streak };
    } else {
      run.result = await api(`/lessons/${encodeURIComponent(run.lesson.id)}/complete`, { method: 'POST', json: { answers: run.final } });
      run.result.paid += run.result.bonus || 0; // the first lesson's one-time bonus
      await ctx.refresh();
    }
    const leveledUp = (S.store.level?.level || 0) > prevLevel;
    const asked = run.lesson.stages.filter(answerable).length;
    const perfect = asked > 0 && run.firstRight === asked;
    if (S.modal !== 'reward') playSfx(leveledUp ? 'fanfare' : perfect ? 'lessonPerfect' : 'lessonDone');
    if (run.result.paid) ctx.rewardToast(`+${run.result.paid} AURA · Plate ${run.lesson.plate?.no || ''}`.trim());
  } catch (error) { run.error = error.message || 'Could not save the lesson.'; }
  run.saving = false;
  if (S.lesson === run) ctx.render();
}

async function startExam(unitId) {
  if (!S.lessons) await loadLessons();
  const unit = findUnit(unitId);
  if (!unit?.exam?.items?.length) { ctx.showError(new Error('That exam isn’t ready yet.')); return; }
  const wasPassed = Boolean(S.store.school?.units?.find((row) => row.id === unitId)?.exam?.passed);
  await ctx.transition(() => {
    S.exam = { unitId, exam: unit.exam, wasPassed, index: 0, answers: {}, stage: 'q', result: null, error: '' };
    window.scrollTo(0, 0);
    ctx.render();
  });
  ctx.focus('.focus-title');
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
function gradeHere(exam, answers, whyZhMap = null) {
  const results = exam.items.map((item) => {
    const a = answers[item.id] || {};
    const issueOk = a.issue === item.issue;
    const fixOk = a.fix === item.fix;
    const whyZh = whyZhMap?.[item.id];
    return { id: item.id, issueOk, fixOk, ok: issueOk && fixOk, issue: item.issue, fix: item.fix, why: item.why, ...(whyZh ? { whyZh } : {}) };
  });
  const correct = results.filter((row) => row.ok).length;
  return { results, correct, total: results.length, passed: correct >= Math.min(4, results.length) };
}

async function submitExam() {
  const run = S.exam; if (!run) return;
  run.result = null; run.error = ''; ctx.render(); ctx.focus('.focus-title');
  const prevLevel = S.store.level?.level || 0;
  const answers = Object.fromEntries(Object.entries(run.answers).map(([id, a]) => [id, { issue: a.issue, fix: a.fix }]));
  // Chosen outside try so Rollup drops demo exam keys from production builds (mirrors calibration.js).
  const loadDemoKeys = isDemo ? loadDemoExamKeysZh : null;
  try {
    if (isDemo) {
      const whyZhMap = loadDemoKeys ? await loadDemoKeys().catch(() => null) : null;
      const graded = gradeHere(run.exam, answers, whyZhMap); const ref = `exam:${run.unitId}`;
      const paid = graded.passed && !S.store.lessonRefs?.includes(ref) ? 40 : 0;
      if (graded.passed) S.store = demoLearn(S.store, ref, paid);
      run.result = { ...graded, paid, streak: S.store.streak };
    } else {
      run.result = await api(`/exams/${encodeURIComponent(run.unitId)}/submit`, { method: 'POST', json: { answers } });
      if (run.result.passed) await ctx.refresh();
    }
    const leveledUp = (S.store.level?.level || 0) > prevLevel;
    if (S.modal !== 'reward') playSfx(run.result.passed ? (leveledUp ? 'fanfare' : 'chapterPass') : 'examRetry');
    if (run.result.paid) ctx.rewardToast(isZh() ? `+${run.result.paid} AURA · 通過測驗` : `+${run.result.paid} AURA · Exam passed`);
  } catch (error) { run.error = error.message || 'Could not grade the exam.'; }
  if (S.exam === run) { ctx.render(); ctx.focus('.focus-title'); }
}

// Every data-action that starts with lesson- or exam- lands here. Returns true when handled.
function schoolAction(action, id) {
  const run = S.lesson;
  const handlers = {
    'lesson-start': () => startLesson(id),
    'lesson-practice': startPractice,
    'lesson-begin': begin,
    'lesson-option': () => { if (run && !run.checked) { run.picked = id; ctx.render(); } },
    'lesson-check': check,
    'lesson-next': next,
    'lesson-save': saveLesson,
    'lesson-quit': () => {
      const unitId = run && !run.practice ? findUnitOfLesson(run.lesson?.id) : null;
      ctx.transition(() => { S.learnUnit = unitId; S.lesson = null; ctx.render(); });
    },
    'exam-start': () => startExam(id),
    'exam-issue': () => examAnswer('issue', id),
    'exam-fix': () => examAnswer('fix', id),
    'exam-next': examNext,
    'exam-submit': submitExam,
    'exam-retry': () => { if (S.exam) { S.exam = { ...S.exam, index: 0, answers: {}, stage: 'q', result: null, error: '' }; ctx.render(); ctx.focus('.focus-title'); } },
    'exam-quit': () => {
      const examRun = S.exam;
      const unitId = examRun?.result?.passed && !examRun?.wasPassed ? null : (examRun?.unitId || null);
      ctx.transition(() => { S.learnUnit = unitId; S.exam = null; ctx.render(); });
    },
  };
  const handler = handlers[action];
  if (!handler) return false;
  handler();
  return true;
}

// The Hem & Proportion slider swaps the drawn frame in place, so the range keeps focus while
// dragging. The exam note keeps what was typed across re-renders.
function schoolInput(event) {
  const target = event.target;
  if (target.classList?.contains('slider-range') && S.lesson && !S.lesson.checked) {
    const stage = currentStage(S.lesson); if (stage?.mechanic !== 'slider') return;
    const { min, step, frames } = stage.params;
    const value = Number(target.value);
    S.lesson.slider = value; S.lesson.picked = String(value);
    const index = Math.max(0, Math.min(frames.length - 1, Math.round((value - min) / step)));
    const frame = target.closest('.lesson-q')?.querySelector('.slider-frame');
    if (frame && frames[index]?.svg) frame.innerHTML = frames[index].svg;
    const button = document.getElementById(`lesson-check-${S.lesson.round}`);
    if (button) button.disabled = false;
    return;
  }
  if (target.id !== 'exam-note' || !S.exam) return;
  const item = S.exam.exam.items[S.exam.index];
  S.exam.answers[item.id] = { ...(S.exam.answers[item.id] || {}), note: target.value };
}

// Number keys pick an option, hotspot or rack piece; Enter checks, then continues. Not while typing.
function schoolKey(event) {
  if ((!S.lesson && !S.exam) || S.modal || event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.target.closest?.('textarea, input:not(.slider-range)')) return false;
  const run = S.lesson;
  if (run?.stage === 'play') {
    const stage = currentStage(run);
    if (stage && !answerable(stage)) { if (event.key === 'Enter' && !event.target.closest?.('button')) { begin(); return true; } return false; }
    const digit = Number(event.key);
    if (digit >= 1 && digit <= 9 && !run.checked && !event.target.classList?.contains('slider-range')) {
      // the keys follow the choices in the order they are on screen
      const option = [...document.querySelectorAll('[data-action="lesson-option"]')][digit - 1]?.dataset.id;
      if (option) { schoolAction('lesson-option', option); return true; }
    }
    if (event.key === 'Enter' && !event.target.closest?.('button')) { if (run.checked) next(); else check(); return true; }
  }
  return false;
}

export { initSchool, loadLessons, practiceStages, schoolAction, schoolInput, schoolKey };
