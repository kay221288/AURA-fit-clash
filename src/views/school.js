import { S } from '../state.js';
import { e, I, sparkle, plural } from '../lib/ui.js';
import { practiceStages } from '../lib/school.js';
import { keptToday } from '../lib/seal.js';
import { confetti } from './guide.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';
import { COPY } from './calibration.js';

// Style Academy: the Learn page. Each chapter is a rail of swing tags ending in an exam; a
// lesson is a concept plate, then a diagnostic puzzle and a transfer check (choice, Tailor's
// Loupe, Proportion & Hem Slider or Fit Autopsy); the exam is issue + fix per look.
// Progress (done/unlocked/passed/newLeft) comes from the server (aura/lessons.py school_progress);
// the stages come from GET /api/lessons (S.lessons). Controller: src/lib/school.js.
// Drawn art ({svg}) is the lesson build's own output (aura/figures.py), checked by lessons._svg.

const RULE_NAMES = { color: 'Color', proportion: 'Proportion', silhouette: 'Silhouette', fit: 'Fit', occasion: 'Occasion' };
const TAG_NAMES = { ...RULE_NAMES, theme: 'Fits the theme' };
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

// A palette drawn in code: blocks sized by weight (60-30-10), or equal when no weights.
function swatchArt(image, label = '') {
  const weights = image.weights?.length === image.swatches.length ? image.weights : image.swatches.map(() => 1);
  return `<span class="swatch-art" role="img" aria-label="${e(label || `Colours ${image.swatches.join(', ')}`)}">${image.swatches.map((hex, index) => `<i style="--c:${e(hex)};--w:${Number(weights[index]) || 1}"></i>`).join('')}</span>`;
}

function art(image, label = '') {
  if (!image) return '';
  if (image.svg) return `<span class="drawn-art">${image.svg}</span>`;
  if (image.swatches) return swatchArt(image, label);
  return `<img class="lesson-photo" src="${e(image.url)}" alt="${e(label)}" draggable="false" decoding="async">`;
}

// -- the path ---------------------------------------------------------------

// A swing tag on the chapter's rail: one lesson.
function lessonTag(lesson, index, current, newLeft) {
  let state = !lesson.ready ? 'soon' : lesson.done ? 'done' : lesson.id === current ? 'now' : 'locked';
  if (state === 'now' && !newLeft) state = 'rest'; // today's two new lessons are taken
  const seal = { done: I('Check', 18), now: 'Start', locked: I('Lock', 15), soon: '<b>…</b>', rest: I('Lock', 15) }[state];
  const label = `${lesson.title}: ${{ done: 'done, play again', now: 'start', locked: 'locked', soon: 'coming soon', rest: 'opens tomorrow' }[state]}`;
  const playable = state === 'done' || state === 'now';
  return `<li class="tag is-${state}" style="--i:${index}"><button class="tag-card" ${playable ? `data-action="lesson-start" data-id="${e(lesson.id)}"` : 'disabled'} aria-label="${e(label)}"><b class="tag-no">${String(index + 1).padStart(2, '0')}</b><span class="tag-title">${e(lesson.title)}</span>${state === 'rest' ? '<small class="tag-note">Tomorrow</small>' : ''}<span class="tag-state">${seal}</span></button></li>`;
}

function examTag(unit, current, newLeft) {
  const exam = unit.exam; if (!exam) return '';
  let state = exam.passed ? 'done' : !exam.ready ? 'soon' : exam.unlocked ? 'now' : 'locked';
  if (state === 'now' && !newLeft) state = 'rest';
  const playable = exam.ready && ((exam.unlocked && newLeft) || exam.passed);
  const title = exam.title || 'Exam';
  const label = `${/\bexam$/i.test(title) ? title : `${title} exam`}: ${{ done: 'passed, take again', now: 'start', locked: 'finish the lessons first', soon: 'coming soon', rest: 'opens tomorrow' }[state]}`;
  const note = exam.passed ? 'Judge' : state === 'rest' ? 'Tomorrow' : '';
  const seal = { done: I('Check', 18), now: 'Start', locked: I('Lock', 15), soon: '<b>…</b>', rest: I('Lock', 15) }[state];
  return `<li class="tag is-exam is-${state}${exam.id === current ? ' is-current' : ''}"><button class="tag-card" ${playable ? `data-action="exam-start" data-id="${e(unit.id)}"` : 'disabled'} aria-label="${e(label)}"><span class="tag-crown">${I('Crown', 28)}</span><span class="tag-title">${e(title)}</span>${note ? `<small class="tag-note">${note}</small>` : ''}<span class="tag-state">${seal}</span></button></li>`;
}

// This week, Monday first, as sewing buttons. The game day is UTC (aura/state.py). There is no
// per-day history, so the days lit are the current streak's own, ending today once today is kept.
export function streakWeek(streak, kept, now = new Date()) {
  const today = (now.getUTCDay() + 6) % 7;
  const end = kept ? today : today - 1;
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, day) => ({ name, today: day === today, lit: day <= end && day > end - streak }));
}

function weekButtons(streak = S.store.streak || 0) {
  return `<ol class="week" aria-label="${plural(streak, 'day')} in a row">${streakWeek(streak, keptToday()).map((day) => `<li class="${day.lit ? 'is-lit' : ''} ${day.today ? 'is-today' : ''}"><span>${day.name}</span><i class="sew" aria-hidden="true">${day.lit ? I('Check', 16) : ''}</i><span class="sr-only">${day.lit ? 'kept' : 'not kept'}${day.today ? ', today' : ''}</span></li>`).join('')}</ol>`;
}

function streakPanel(newLeft, practice, capped) {
  const streak = S.store.streak || 0;
  return `<section class="streak-panel" aria-labelledby="streak-title"><h2 id="streak-title">Streak${streak ? ` <span class="streak-count">${streak}d</span>` : ''}</h2>
    ${weekButtons(streak)}
    <div class="streak-side">${capped ? `<span class="today-pips" role="img" aria-label="${newLeft} of 2 new lessons left today">${[0, 1].map((n) => `<i class="${n < 2 - newLeft ? 'is-used' : ''}"></i>`).join('')}</span>` : ''}${practice ? `<button class="button primary" data-action="lesson-practice">${I('Learn', 15)} Practice <b>${practice}</b></button>` : ''}</div></section>`;
}

function railDots(unit, current) {
  const items = [...unit.lessons.map((lesson) => ({ state: !lesson.ready ? 'soon' : lesson.done ? 'done' : lesson.id === current ? 'now' : 'locked', exam: false })),
    ...(unit.exam ? [{ state: unit.exam.passed ? 'done' : !unit.exam.ready ? 'soon' : unit.exam.unlocked ? 'now' : 'locked', exam: true }] : [])];
  return `<ol class="rail-dots" aria-hidden="true">${items.map((item, index) => `<li class="rail-dot is-${item.state}${item.exam ? ' is-exam' : ''}" data-dot="${index}"></li>`).join('')}</ol>`;
}

function chapter(unit, current, newLeft, extra = '') {
  return `<section class="chapter" aria-labelledby="unit-${e(unit.id)}">
    <header class="room-board"><span>Chapter ${ROMAN[unit.no] || unit.no}</span><h2 id="unit-${e(unit.id)}">${e(unit.title)}</h2></header>
    ${unit.skipped ? `<p class="chapter-skipped">${I('Check', 12)} ${e(COPY.chapterSkipped)}</p>` : ''}
    <div class="tag-rail"><ol class="tags">${unit.lessons.map((lesson, n) => lessonTag(lesson, n, current, newLeft)).join('')}${examTag(unit, current, newLeft)}</ol></div>${railDots(unit, current)}${extra}</section>`;
}

function learnPage() {
  if (S.lesson) return `<div class="page learn-page is-playing">${lessonPlayer()}</div>`;
  if (S.exam) return `<div class="page learn-page is-playing">${examPlayer()}</div>`;
  const school = S.store.school || { units: [] };
  const units = school.units || [];
  const newLeft = school.newLeft ?? 2;
  const practice = S.lessons ? practiceStages().length : 0;
  const head = `<h1 class="sr-only">Style Academy</h1>${S.store.judge ? `<p class="learn-judge"><span class="judge-badge">${I('Crown', 15)} Judge</span></p>` : ''}`;
  if (!units.length) return `<div class="page learn-page">${head}<p class="learn-empty">${closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' })}Lessons are on the way.</p></div>`;
  // A later chapter stays off the wall until the exam before it is passed (anything already done
  // stays up); the streak panel hangs under the chapter being studied.
  const found = units.findIndex((unit) => unit.lessons.some((lesson) => lesson.id === school.current) || unit.exam?.id === school.current);
  const shown = units.filter((unit) => unit.open !== false || unit.lessons.some((lesson) => lesson.done));
  const at = Math.max(0, found);
  const activeUnit = shown[at] || shown[0];
  const streak = streakPanel(newLeft, practice, Boolean(activeUnit && activeUnit.id !== 'c1'));
  return `<div class="page learn-page">${head}${shown.map((unit) => chapter(unit, school.current, newLeft)).join('')}${streak}</div>`;
}

// -- the lesson player ------------------------------------------------------

function progressBar(done, total, onQuit = 'lesson-quit') {
  const share = total ? Math.min(1, done / total) : 0;
  return `<div class="lesson-top"><button class="lesson-quit" data-action="${onQuit}" aria-label="Leave">${I('Close', 20)}</button><span class="lesson-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><i style="--fill:${share.toFixed(3)}"></i></span>${S.lesson?.streakRun >= 2 ? `<span class="lesson-run" aria-label="${S.lesson.streakRun} right in a row">${I('Flame', 14)}${S.lesson.streakRun}</span>` : ''}</div>`;
}

// A photo plate: pictures side by side, each labelled and marked (four sit two by two).
function platePanels(panels, title) {
  const mark = (kind) => (kind ? `<i class="plate-mark is-${kind}" role="img" aria-label="${kind === 'yes' ? 'Works' : 'Does not work'}">${kind === 'yes' ? I('Check', 13) : '✕'}</i>` : '');
  return `<div class="plate-panels ${panels.length > 3 ? 'is-quad' : ''}" style="--cols:${panels.length > 3 ? 2 : panels.length}">${panels.map((panel) => `<figure>${art(panel.image, [title, panel.label].filter(Boolean).join(': '))}<figcaption>${panel.label ? `<span>${e(panel.label)}</span>` : ''}${mark(panel.mark)}</figcaption></figure>`).join('')}</div>`;
}

// Stage 1: the editorial plate.
function conceptPlate(stage, lesson) {
  const plateNo = lesson.plate?.no;
  return `<section class="plate-card rise" aria-labelledby="plate-title">
    <span class="rule-kicker">${plateNo ? `Plate ${e(plateNo)}` : `${sparkle()}The rule`}</span>
    <h2 id="plate-title" class="focus-title" tabindex="-1">${e(stage.title)}</h2>
    ${stage.params.art ? `<div class="plate-art">${art(stage.params.art, stage.title)}</div>` : ''}
    ${stage.params.panels ? `<div class="plate-art">${platePanels(stage.params.panels, stage.title)}</div>` : ''}
    <p>${e(stage.params.caption)}</p>
    <button class="button primary" data-action="lesson-begin" autofocus>Got it ${I('Arrow', 16)}</button></section>`;
}

// Pick questions: the images are the options. Their order is fixed per stage id (authors tend
// to put the answer first), so a re-render never moves them.
const flipped = (id) => [...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 2 === 1;
function ordered(list, id) {
  let seed = [...id].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) { seed = (seed * 1103515245 + 12345) >>> 0; const j = seed % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

const markState = (option, answer, run) => (!run.checked ? (option === run.picked ? 'is-picked' : '') : option === answer ? 'is-right' : option === run.picked ? 'is-wrong' : 'is-dim');

function choiceStage(stage, run) {
  const { params } = stage; const checked = run.checked;
  if (params.type === 'pick') {
    let sides = params.options.map((option, index) => ({ option, image: params.images[index] }));
    sides = sides.length === 2 ? (flipped(stage.id) ? sides.reverse() : sides) : ordered(sides, stage.id);
    return `<div class="pick-pair" style="--cols:${sides.length}">${sides.map(({ option, image }, index) => `<button class="pick-card ${markState(option, stage.answer, run)}" data-action="lesson-option" data-id="${e(option)}" aria-pressed="${option === run.picked}" ${checked ? 'disabled' : ''} aria-label="Option ${index + 1}">${art(image, `Option ${index + 1}`)}<kbd aria-hidden="true">${index + 1}</kbd></button>`).join('')}</div>`;
  }
  return `<div class="lesson-art">${params.images.map((image) => art(image, stage.prompt)).join('')}</div><div class="option-list">${ordered(params.options, stage.id).map((option, index) => `<button class="option-button ${markState(option, stage.answer, run)}" data-action="lesson-option" data-id="${e(option)}" aria-pressed="${option === run.picked}" ${checked ? 'disabled' : ''}><kbd aria-hidden="true">${index + 1}</kbd>${e(option)}</button>`).join('')}</div>`;
}

// The Tailor's Loupe: tap the detail on look A that makes it win.
function loupeStage(stage, run) {
  const [lookA, lookB] = stage.params.looks;
  const spots = stage.params.hotspots.map((spot, index) => `<button class="loupe-spot ${markState(spot.id, stage.answer, run)}" style="--x:${spot.x};--y:${spot.y};--r:${spot.r}" data-action="lesson-option" data-id="${e(spot.id)}" aria-pressed="${spot.id === run.picked}" ${run.checked ? 'disabled' : ''} aria-label="${index + 1}: ${e(spot.label)}"><span class="loupe-ring" aria-hidden="true"></span>${run.checked && spot.id === stage.answer ? `<span class="loupe-tag">${e(spot.label)}</span>` : ''}</button>`).join('');
  return `<div class="loupe-pair"><figure class="loupe-look is-a"><span class="look-chip">A</span>${art(lookA, 'Look A')}${spots}</figure><figure class="loupe-look"><span class="look-chip">B</span>${art(lookB, 'Look B')}</figure></div>`;
}

// The Proportion & Hem Slider: a tailor's ruler next to the drawn look.
function sliderStage(stage, run) {
  const { min, max, step, frames } = stage.params;
  const value = run.picked != null ? Number(run.picked) : (run.slider ?? stage.params.start);
  const index = Math.max(0, Math.min(frames.length - 1, Math.round((value - min) / step)));
  const verdict = run.checked ? (run.correct ? 'is-right' : 'is-wrong') : '';
  return `<div class="slider-stage ${verdict}"><div class="slider-frame">${frames[index]?.svg || ''}</div>
    <label class="slider-ruler"><span class="sr-only">${e(stage.prompt)}</span><input class="slider-range" type="range" min="${min}" max="${max}" step="${step}" value="${value}" ${run.checked ? 'disabled' : ''} autofocus></label></div>`;
}

// The Fit Autopsy: a look that lost, its critique chip, and a rack of three swaps.
function autopsyStage(stage, run) {
  const { card, tag, rack } = stage.params;
  const picked = rack.find((piece) => piece.id === run.picked);
  return `<div class="autopsy"><figure class="autopsy-card ${picked ? 'is-swapped' : ''}"><span class="lost-stamp">Lost</span>${art(picked ? picked.after : card, picked ? picked.label : 'The look that lost')}<figcaption><span class="critique-chip">${e(TAG_NAMES[tag] || tag)}</span></figcaption></figure>
    <div class="autopsy-rack" role="group" aria-label="The rack">${rack.map((piece, index) => `<button class="rack-piece ${markState(piece.id, stage.answer, run)}" data-action="lesson-option" data-id="${e(piece.id)}" aria-pressed="${piece.id === run.picked}" ${run.checked ? 'disabled' : ''}>${art(piece.thumb, piece.label)}<span><kbd aria-hidden="true">${index + 1}</kbd>${e(piece.label)}</span></button>`).join('')}</div></div>`;
}

const MECHANICS = { choice: choiceStage, loupe: loupeStage, slider: sliderStage, autopsy: autopsyStage };

function feedback(stage, run) {
  if (!run.checked) return `<div class="lesson-foot"><button class="button primary" id="lesson-check-${run.round}" data-action="lesson-check" ${run.picked != null ? '' : 'disabled'}>Check</button></div>`;
  return `<div class="lesson-foot is-${run.correct ? 'right' : 'wrong'}" role="status">${run.correct ? closet2dTag(EXPRESSIONS.correct, { play: true, who: `right-${run.round}`, kind: 'c2-verdict' }) : ''}<div class="lesson-verdict"><strong>${run.correct ? `${I('Check', 18)} Right` : 'Not quite'}</strong><p><span class="rule-chip">${e(RULE_NAMES[stage.rule] || stage.rule)}</span>${e(stage.why)}</p></div><button class="button primary" id="lesson-next-${run.round}" data-action="lesson-next" autofocus>${run.correct ? 'Continue' : 'Got it'} ${I('Arrow', 16)}</button></div>`;
}

function lessonEnd(run) {
  const result = run.result || {};
  const asked = run.lesson.stages.filter((stage) => stage.mechanic !== 'concept').length;
  const first = asked ? Math.round((100 * run.firstRight) / asked) : 0;
  const plate = run.lesson.plate;
  return `<section class="lesson-end rise" aria-labelledby="end-title">${first === 100 ? confetti() : ''}${closet2dTag(first === 100 ? EXPRESSIONS.perfect : EXPRESSIONS.correct, { play: true, who: 'lesson-end', kind: 'c2-result' })}
    ${plate?.no && !run.practice ? `<span class="rule-kicker">Plate ${e(plate.no)}</span>` : ''}
    <h2 id="end-title" class="focus-title" tabindex="-1">${run.practice ? 'Practice done' : first === 100 ? 'Perfect' : 'Lesson done'}</h2>
    <dl class="end-stats"><div><dt>AURA</dt><dd>${result.paid ? `+${result.paid}` : '—'}</dd></div><div><dt>First try</dt><dd>${first}%</dd></div><div><dt>Streak</dt><dd>${I('Flame', 16)}${result.streak ?? S.store.streak ?? 0}</dd></div></dl>
    ${run.saving ? '<p class="end-note">Saving…</p>' : run.error ? `<p class="end-note is-error">${e(run.error)} <button class="link-button" data-action="lesson-save">Try again</button></p>` : ''}
    <button class="button primary" data-action="lesson-quit" ${run.saving ? 'disabled' : ''} autofocus>Continue ${I('Arrow', 16)}</button></section>`;
}

function lessonPlayer() {
  const run = S.lesson; const lesson = run.lesson;
  if (run.stage === 'end') return lessonEnd(run);
  const stage = lesson.stages.find((row) => row.id === run.queue[0]);
  if (stage.mechanic === 'concept') return `${progressBar(run.cleared, run.total)}${conceptPlate(stage, lesson)}`;
  const body = (MECHANICS[stage.mechanic] || choiceStage)(stage, run);
  return `${progressBar(run.cleared, run.total)}<section class="lesson-q is-${e(stage.mechanic)}" id="q-${e(stage.id)}-${run.round}" aria-labelledby="q-title-${run.round}"><h2 id="q-title-${run.round}" class="focus-title" tabindex="-1">${e(stage.prompt)}</h2>${body}</section>${feedback(stage, run)}`;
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
  if (!result) return `<section class="lesson-end">${closet2dTag(EXPRESSIONS.scanning, { kind: 'c2-result' })}<h2 id="grading-title" class="focus-title" tabindex="-1">Grading…</h2>${run.error ? `<p class="end-note is-error">${e(run.error)} <button class="link-button" data-action="exam-submit">Try again</button></p>` : ''}</section>`;
  const byId = new Map(run.exam.items.map((item) => [item.id, item]));
  const rows = result.results.map((row) => {
    const item = byId.get(row.id); const mine = run.answers[row.id] || {};
    return `<li class="${row.ok ? 'is-right' : 'is-wrong'}">${art(item.image, '')}<div><strong>${row.ok ? I('Check', 15) : '✕'} ${e(row.issue)}</strong><p>${e(row.why)}</p>${row.fixOk ? '' : `<p class="review-fix">Fix: ${e(row.fix)}</p>`}${mine.note ? `<p class="review-note"><span>You wrote</span>${e(mine.note)}</p>` : ''}</div></li>`;
  }).join('');
  return `<section class="lesson-end exam-end rise" aria-labelledby="exam-title">${result.passed ? confetti() : ''}${closet2dTag(result.passed ? EXPRESSIONS.perfect : EXPRESSIONS.wrong, { play: true, who: 'exam-end', kind: 'c2-result' })}
    <h2 id="exam-title" class="focus-title" tabindex="-1">${result.passed ? 'You’re a Judge' : `${result.correct} of ${result.total}`}</h2>
    ${result.passed ? `<p class="end-unlock">${I('Crown', 15)} Judge badge${result.paid ? ` · +${result.paid} AURA` : ''}</p>` : `<p class="end-unlock">${run.exam.pass || 4} of ${result.total} to pass</p>`}
    <ol class="exam-review">${rows}</ol>
    <div class="end-actions">${result.passed ? ((S.store.mirrors || []).length >= 10 ? `<button class="button ghost" data-view="Profile">Then vs Now ${I('Arrow', 16)}</button>` : '') : `<button class="button primary" data-action="exam-retry">Try again ${I('Arrow', 16)}</button>`}<button class="button ${result.passed ? 'primary' : 'ghost'}" data-action="exam-quit">${result.passed ? `Continue ${I('Arrow', 16)}` : 'Back to lessons'}</button></div></section>`;
}

export { art, learnPage, swatchArt, weekButtons };
