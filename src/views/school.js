import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';
import { confetti } from './guide.js';

// Style School: the Learn page. Units are a trail of lesson nodes ending in an exam;
// a lesson is a rule card then questions; the exam is issue + fix per outfit.
// Progress (done/unlocked/passed) comes from the server (aura/lessons.py school_progress);
// the questions come from GET /api/lessons (S.lessons). Controller: src/lib/school.js.

const RULE_NAMES = { color: 'Color', proportion: 'Proportion', silhouette: 'Silhouette', fit: 'Fit', occasion: 'Occasion' };

// A palette drawn in code: blocks sized by weight (60-30-10), or equal when no weights.
function swatchArt(image, label = '') {
  const weights = image.weights?.length === image.swatches.length ? image.weights : image.swatches.map(() => 1);
  return `<span class="swatch-art" role="img" aria-label="${e(label || `Colours ${image.swatches.join(', ')}`)}">${image.swatches.map((hex, index) => `<i style="--c:${e(hex)};--w:${Number(weights[index]) || 1}"></i>`).join('')}</span>`;
}

function art(image, label = '') {
  if (!image) return '';
  if (image.swatches) return swatchArt(image, label);
  return `<img class="lesson-photo" src="${e(image.url)}" alt="${e(label)}" draggable="false" decoding="async">`;
}

// -- the path ---------------------------------------------------------------

function lessonNode(lesson, index, current) {
  const state = !lesson.ready ? 'soon' : lesson.done ? 'done' : lesson.id === current ? 'now' : 'locked';
  const icon = state === 'done' ? I('Check', 20) : state === 'soon' ? '<b>…</b>' : `<b>${index + 1}</b>`;
  const label = `${lesson.title}: ${{ done: 'done, play again', now: 'start', locked: 'locked', soon: 'coming soon' }[state]}`;
  const playable = state === 'done' || state === 'now';
  return `<li class="trail-node is-${state}" style="--i:${index}">
    <button class="node-dot" ${playable ? `data-action="lesson-start" data-id="${e(lesson.id)}"` : 'disabled'} aria-label="${e(label)}">${icon}</button>
    <span class="node-label">${e(lesson.title)}${state === 'now' ? `<small>${sparkle()}Start</small>` : ''}</span>
  </li>`;
}

function examNode(unit, current) {
  const exam = unit.exam; if (!exam) return '';
  const state = exam.passed ? 'done' : !exam.ready ? 'soon' : exam.unlocked ? 'now' : 'locked';
  const playable = exam.ready && (exam.unlocked || exam.passed);
  const label = `${unit.title} exam: ${{ done: 'passed, take again', now: 'start', locked: 'finish the lessons first', soon: 'coming soon' }[state]}`;
  return `<li class="trail-node is-exam is-${state}${exam.id === current ? ' is-current' : ''}">
    <button class="node-dot" ${playable ? `data-action="exam-start" data-id="${e(unit.id)}"` : 'disabled'} aria-label="${e(label)}">${I('Crown', 22)}</button>
    <span class="node-label">Exam${exam.passed ? `<small>${I('Check', 12)} Judge</small>` : state === 'now' ? `<small>${sparkle()}Start</small>` : ''}</span>
  </li>`;
}

function learnPage() {
  if (S.lesson) return `<div class="page learn-page is-playing">${lessonPlayer()}</div>`;
  if (S.exam) return `<div class="page learn-page is-playing">${examPlayer()}</div>`;
  const school = S.store.school || { units: [] };
  const units = school.units || [];
  const head = `<header class="learn-head"><h1>Style <em>School</em></h1>${S.store.judge ? `<span class="judge-badge">${I('Crown', 15)} Judge</span>` : ''}<span class="learn-streak ${S.store.streak ? 'is-hot' : ''}" aria-label="${S.store.streak || 0} day streak">${I('Flame', 17)}<b>${S.store.streak || 0}</b></span></header>`;
  if (!units.length) return `<div class="page learn-page">${head}<p class="learn-empty">${sparkle()}Lessons are on the way.</p></div>`;
  return `<div class="page learn-page">${head}${units.map((unit, index) => `<section class="learn-unit" aria-labelledby="unit-${e(unit.id)}">
      <h2 id="unit-${e(unit.id)}"><span>Unit ${index + 1}</span>${e(unit.title)}</h2>
      <ol class="learn-trail">${unit.lessons.map((lesson, n) => lessonNode(lesson, n, school.current)).join('')}${examNode(unit, school.current)}</ol>
    </section>`).join('')}</div>`;
}

// -- the lesson player ------------------------------------------------------

function progressBar(done, total, onQuit = 'lesson-quit') {
  const share = total ? Math.min(1, done / total) : 0;
  return `<div class="lesson-top"><button class="lesson-quit" data-action="${onQuit}" aria-label="Leave">${I('Close', 20)}</button><span class="lesson-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><i style="--fill:${share.toFixed(3)}"></i></span>${S.lesson?.streakRun >= 2 ? `<span class="lesson-run" aria-label="${S.lesson.streakRun} right in a row">${I('Flame', 14)}${S.lesson.streakRun}</span>` : ''}</div>`;
}

function ruleCard(card) {
  return `<section class="rule-card rise" aria-labelledby="rule-title"><span class="rule-kicker">${sparkle()}The rule</span><h2 id="rule-title" class="focus-title" tabindex="-1">${e(card.title)}</h2>${card.swatches?.length ? swatchArt({ swatches: card.swatches }, card.title) : ''}<p>${e(card.body)}</p><button class="button primary" data-action="lesson-begin" autofocus>Got it ${I('Arrow', 16)}</button></section>`;
}

// Pick questions: the two images are the options (A, B). Their sides are swapped for some
// questions, fixed per question id so a re-render never moves them.
const flipped = (id) => [...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 2 === 1;
// Text options are shown in an order fixed per question id (authors tend to write the answer first).
function ordered(list, id) {
  let seed = [...id].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) { seed = (seed * 1103515245 + 12345) >>> 0; const j = seed % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

function optionButtons(question, run) {
  const chosen = run.picked; const checked = run.checked;
  const state = (option) => (!checked ? (option === chosen ? 'is-picked' : '') : option === question.answer ? 'is-right' : option === chosen ? 'is-wrong' : 'is-dim');
  if (question.type === 'pick') {
    const sides = question.options.map((option, index) => ({ option, image: question.images[index] }));
    if (flipped(question.id)) sides.reverse();
    return `<div class="pick-pair">${sides.map(({ option, image }, index) => `<button class="pick-card ${state(option)}" data-action="lesson-option" data-id="${e(option)}" aria-pressed="${option === chosen}" ${checked ? 'disabled' : ''} aria-label="Option ${index + 1}">${art(image, `Option ${index + 1}`)}<kbd aria-hidden="true">${index + 1}</kbd></button>`).join('')}</div>`;
  }
  return `<div class="lesson-art">${question.images.map((image) => art(image, question.prompt)).join('')}</div><div class="option-list">${ordered(question.options, question.id).map((option, index) => `<button class="option-button ${state(option)}" data-action="lesson-option" data-id="${e(option)}" aria-pressed="${option === chosen}" ${checked ? 'disabled' : ''}><kbd aria-hidden="true">${index + 1}</kbd>${e(option)}</button>`).join('')}</div>`;
}

function feedback(question, run) {
  if (!run.checked) return `<div class="lesson-foot"><button class="button primary" id="lesson-check-${run.round}" data-action="lesson-check" ${run.picked ? '' : 'disabled'}>Check</button></div>`;
  return `<div class="lesson-foot is-${run.correct ? 'right' : 'wrong'}" role="status"><div class="lesson-verdict"><strong>${run.correct ? `${I('Check', 18)} Right` : 'Not quite'}</strong><p><span class="rule-chip">${e(RULE_NAMES[question.rule] || question.rule)}</span>${e(question.why)}</p></div><button class="button primary" id="lesson-next-${run.round}" data-action="lesson-next" autofocus>${run.correct ? 'Continue' : 'Got it'} ${I('Arrow', 16)}</button></div>`;
}

function lessonEnd(run) {
  const result = run.result || {};
  const first = run.total ? Math.round((100 * run.firstRight) / run.total) : 0;
  return `<section class="lesson-end rise" aria-labelledby="end-title">${first === 100 ? confetti() : ''}<span class="end-seal" aria-hidden="true">${sparkle()}</span><h2 id="end-title" class="focus-title" tabindex="-1">${first === 100 ? 'Perfect' : 'Lesson done'}</h2>
    <dl class="end-stats"><div><dt>AURA</dt><dd>${result.paid ? `+${result.paid}` : '—'}</dd></div><div><dt>First try</dt><dd>${first}%</dd></div><div><dt>Streak</dt><dd>${I('Flame', 16)}${result.streak ?? S.store.streak ?? 0}</dd></div></dl>
    ${run.saving ? '<p class="end-note">Saving…</p>' : run.error ? `<p class="end-note is-error">${e(run.error)} <button class="link-button" data-action="lesson-save">Try again</button></p>` : ''}
    <button class="button primary" data-action="lesson-quit" ${run.saving ? 'disabled' : ''} autofocus>Continue ${I('Arrow', 16)}</button></section>`;
}

function lessonPlayer() {
  const run = S.lesson; const lesson = run.lesson;
  if (run.stage === 'card') return `${progressBar(0, run.total)}${ruleCard(lesson.card)}`;
  if (run.stage === 'end') return lessonEnd(run);
  const question = lesson.questions.find((row) => row.id === run.queue[0]);
  return `${progressBar(run.cleared, run.total)}<section class="lesson-q" id="q-${e(question.id)}-${run.round}" aria-labelledby="q-title-${run.round}"><h2 id="q-title-${run.round}" class="focus-title" tabindex="-1">${e(question.prompt)}</h2>${optionButtons(question, run)}</section>${feedback(question, run)}`;
}

// -- the exam ---------------------------------------------------------------

function examPlayer() {
  const run = S.exam; const exam = run.exam;
  if (run.stage === 'result') return examResult(run);
  const item = exam.items[run.index];
  const answer = run.answers[item.id] || {};
  const choice = (list, picked, action) => list.map((option, index) => `<button class="option-button ${option === picked ? 'is-picked' : ''}" data-action="${action}" data-id="${e(option)}" aria-pressed="${option === picked}"><kbd aria-hidden="true">${index + 1}</kbd>${e(option)}</button>`).join('');
  const step = answer.issue ? 'fix' : 'issue';
  return `${progressBar(run.index, exam.items.length, 'exam-quit')}<section class="lesson-q exam-q" id="x-${e(item.id)}" aria-labelledby="x-title-${run.index}">
    <h2 id="x-title-${run.index}" class="focus-title" tabindex="-1">${e(item.prompt || 'Judge this fit')}</h2>
    <div class="lesson-art">${art(item.image, 'The outfit to judge')}</div>
    <fieldset class="exam-step"><legend>What's off?</legend><div class="option-list">${choice(exam.issues, answer.issue, 'exam-issue')}</div></fieldset>
    ${step === 'fix' || answer.fix ? `<fieldset class="exam-step rise"><legend>Best fix?</legend><div class="option-list">${choice(ordered(item.fixes, item.id), answer.fix, 'exam-fix')}</div></fieldset>
    <label class="exam-note"><span>Your critique <small>(optional)</small></span><textarea id="exam-note" rows="2" maxlength="200" placeholder="e.g. Swap the green trousers for denim">${e(answer.note || '')}</textarea></label>` : ''}
  </section><div class="lesson-foot"><button class="button primary" id="exam-next-${run.index}" data-action="exam-next" ${answer.issue && answer.fix ? '' : 'disabled'}>${run.index + 1 < exam.items.length ? 'Next outfit' : 'Finish exam'} ${I('Arrow', 16)}</button></div>`;
}

function examResult(run) {
  const result = run.result;
  if (!result) return `<section class="lesson-end"><h2 id="grading-title" class="focus-title" tabindex="-1">Grading…</h2>${run.error ? `<p class="end-note is-error">${e(run.error)} <button class="link-button" data-action="exam-submit">Try again</button></p>` : ''}</section>`;
  const byId = new Map(run.exam.items.map((item) => [item.id, item]));
  const rows = result.results.map((row) => {
    const item = byId.get(row.id); const mine = run.answers[row.id] || {};
    return `<li class="${row.ok ? 'is-right' : 'is-wrong'}">${art(item.image, '')}<div><strong>${row.ok ? I('Check', 15) : '✕'} ${e(row.issue)}</strong><p>${e(row.why)}</p>${row.fixOk ? '' : `<p class="review-fix">Fix: ${e(row.fix)}</p>`}${mine.note ? `<p class="review-note"><span>You wrote</span>${e(mine.note)}</p>` : ''}</div></li>`;
  }).join('');
  return `<section class="lesson-end exam-end rise" aria-labelledby="exam-title">${result.passed ? confetti() : ''}<span class="end-seal" aria-hidden="true">${result.passed ? I('Crown', 30) : sparkle()}</span>
    <h2 id="exam-title" class="focus-title" tabindex="-1">${result.passed ? 'You’re a Judge' : `${result.correct} of ${result.total}`}</h2>
    ${result.passed ? `<p class="end-unlock">${I('Crown', 15)} Judge badge · Create clashes unlocked${result.paid ? ` · +${result.paid} AURA` : ''}</p>` : `<p class="end-unlock">${run.exam.pass || 4} of ${result.total} to pass</p>`}
    <ol class="exam-review">${rows}</ol>
    <div class="end-actions">${result.passed ? ((S.store.mirrors || []).length >= 2 ? `<button class="button ghost" data-view="Profile">Then vs Now ${I('Arrow', 16)}</button>` : '') : `<button class="button primary" data-action="exam-retry">Try again ${I('Arrow', 16)}</button>`}<button class="button ${result.passed ? 'primary' : 'ghost'}" data-action="exam-quit">${result.passed ? `Continue ${I('Arrow', 16)}` : 'Back to lessons'}</button></div></section>`;
}

export { learnPage, swatchArt };
