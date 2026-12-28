import { S } from '../state.js';
import { e, I, sparkle } from '../lib/ui.js';
import {
  isZh,
  t,
  tCount,
  tDynamic,
  tExamFix,
  tExamIssue,
  tExamItemPrompt,
  tExamTitle,
  tLessonTitle,
  tRule,
  tStage,
  tStageOption,
  tUnitTitle,
  tWeekday,
} from '../lib/i18n.js';
import { practiceStages } from '../lib/school.js';
import { keptToday } from '../lib/seal.js';
import { confetti } from './guide.js';
import { EXPRESSIONS, closet2dTag } from '../lib/closet2d.js';

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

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

function lessonTag(lesson, index, current, newLeft) {
  let state = !lesson.ready ? 'soon' : lesson.done ? 'done' : lesson.id === current ? 'now' : 'locked';
  if (state === 'now' && !newLeft) state = 'rest';
  const seal = { done: I('Check', 18), now: e(t('school.start', 'Start')), locked: I('Lock', 15), soon: '<b>…</b>', rest: I('Lock', 15) }[state];
  const stateCopy = {
    done: t('school.stateDone', 'done, play again'),
    now: t('school.stateNow', 'start'),
    locked: t('school.stateLocked', 'locked'),
    soon: t('school.stateSoon', 'coming soon'),
    rest: t('school.stateRest', 'opens tomorrow'),
  }[state];
  const title = tLessonTitle(lesson);
  const label = `${title}: ${stateCopy}`;
  const playable = state === 'done' || state === 'now';
  return `<li class="tag is-${state}" style="--i:${index}"><button type="button" class="tag-card" ${playable ? `data-action="lesson-start" data-id="${e(lesson.id)}"` : 'aria-disabled="true"'} aria-label="${e(label)}"><b class="tag-no">${String(index + 1).padStart(2, '0')}</b><span class="tag-title">${e(title)}</span>${state === 'rest' ? `<small class="tag-note">${e(t('school.tomorrow', 'Tomorrow'))}</small>` : ''}<span class="tag-state">${seal}</span></button></li>`;
}

function examTag(unit, current, newLeft) {
  const exam = unit.exam; if (!exam) return '';
  let state = exam.passed ? 'done' : !exam.ready ? 'soon' : exam.unlocked ? 'now' : 'locked';
  if (state === 'now' && !newLeft) state = 'rest';
  const playable = exam.ready && ((exam.unlocked && newLeft) || exam.passed);
  const title = tExamTitle(exam) || t('school.examDefault', 'Exam');
  const stateCopy = {
    done: t('school.examStateDone', 'passed, take again'),
    now: t('school.stateNow', 'start'),
    locked: t('school.examStateLocked', 'finish the lessons first'),
    soon: t('school.stateSoon', 'coming soon'),
    rest: t('school.stateRest', 'opens tomorrow'),
  }[state];
  const label = `${title}: ${stateCopy}`;
  const note = state === 'rest' ? t('school.tomorrow', 'Tomorrow') : '';
  const seal = { done: I('Check', 18), now: e(t('school.start', 'Start')), locked: I('Lock', 15), soon: '<b>…</b>', rest: I('Lock', 15) }[state];
  return `<li class="tag is-exam is-${state}${exam.id === current ? ' is-current' : ''}"><button type="button" class="tag-card" ${playable ? `data-action="exam-start" data-id="${e(unit.id)}"` : 'aria-disabled="true"'} aria-label="${e(label)}"><span class="tag-crown">${I('Crown', 28)}</span><span class="tag-title">${e(title)}</span>${note ? `<small class="tag-note">${e(note)}</small>` : ''}<span class="tag-state">${seal}</span></button></li>`;
}

export function streakWeek(streak, kept, now = new Date()) {
  const today = (now.getUTCDay() + 6) % 7;
  const end = kept ? today : today - 1;
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, day) => ({ name, today: day === today, lit: day <= end && day > end - streak }));
}

function weekButtons(streak = S.store.streak || 0) {
  const days = tCount(streak, 'day', 'day');
  return `<ol class="week" aria-label="${e(t('school.streakInRow', '{days} in a row', { days }))}">${streakWeek(streak, keptToday()).map((day) => `<li class="${day.lit ? 'is-lit' : ''} ${day.today ? 'is-today' : ''}"><span>${e(tWeekday(day.name))}</span><i class="sew" aria-hidden="true">${day.lit ? I('Check', 16) : ''}</i><span class="sr-only">${e(day.lit ? t('school.kept', 'kept') : t('school.notKept', 'not kept'))}${day.today ? e(t('school.todayComma', ', today')) : ''}</span></li>`).join('')}</ol>`;
}

function streakPanel(newLeft, practice, capped) {
  const streak = S.store.streak || 0;
  return `<section class="streak-panel" aria-labelledby="streak-title"><h2 id="streak-title">${e(t('school.streak', 'Streak'))}${streak ? ` <span class="streak-count">${e(t('school.streakDays', '{n}d', { n: streak }))}</span>` : ''}</h2>
    ${weekButtons(streak)}
    <div class="streak-side">${capped ? `<span class="today-pips" role="img" aria-label="${e(t('school.lessonsLeftAria', '{left} of 2 new lessons left today', { left: newLeft }))}">${[0, 1].map((n) => `<i class="${n < 2 - newLeft ? 'is-used' : ''}"></i>`).join('')}</span>` : ''}${practice ? `<button class="button primary" data-action="lesson-practice">${I('Learn', 15)} ${e(t('school.practice', 'Practice'))} <b>${practice}</b></button>` : ''}</div></section>`;
}

function railDots(unit, current) {
  const items = [...unit.lessons.map((lesson) => ({ state: !lesson.ready ? 'soon' : lesson.done ? 'done' : lesson.id === current ? 'now' : 'locked', exam: false })),
    ...(unit.exam ? [{ state: unit.exam.passed ? 'done' : !unit.exam.ready ? 'soon' : unit.exam.unlocked ? 'now' : 'locked', exam: true }] : [])];
  return `<div class="rail-nav"><button type="button" class="rail-step" data-step="-1" aria-label="${e(t('school.prevLesson', 'Previous lesson'))}">‹</button><ol class="rail-dots" aria-hidden="true">${items.map((item, index) => `<li class="rail-dot is-${item.state}${item.exam ? ' is-exam' : ''}" data-dot="${index}"></li>`).join('')}</ol><button type="button" class="rail-step" data-step="1" aria-label="${e(t('school.nextLesson', 'Next lesson'))}">›</button></div>`;
}

function chapter(unit, current, newLeft, extra = '') {
  const roman = ROMAN[unit.no] || unit.no;
  return `<section class="chapter" aria-labelledby="unit-${e(unit.id)}">
    <header class="room-board"><span>${e(t('school.chapter', 'Chapter {roman}', { roman }))}</span><h2 id="unit-${e(unit.id)}">${e(tUnitTitle(unit))}</h2></header>
    ${unit.skipped ? `<p class="chapter-skipped">${I('Check', 12)} ${e(t('calibration.chapterSkipped', 'Skipped'))}</p>` : ''}
    <div class="tag-rail"><ol class="tags">${unit.lessons.map((lesson, n) => lessonTag(lesson, n, current, newLeft)).join('')}${examTag(unit, current, newLeft)}</ol></div>${railDots(unit, current)}${extra}</section>`;
}

function learnPage() {
  if (S.lesson) return `<div class="page learn-page is-playing">${lessonPlayer()}</div>`;
  if (S.exam) return `<div class="page learn-page is-playing">${examPlayer()}</div>`;
  const school = S.store.school || { units: [] };
  const units = school.units || [];
  const newLeft = school.newLeft ?? 2;
  const practice = S.lessons ? practiceStages().length : 0;
  const head = `<h1 class="sr-only">${e(t('school.srTitle', 'Style Academy'))}</h1>`;
  if (!units.length) return `<div class="page learn-page">${head}<p class="learn-empty">${closet2dTag(EXPRESSIONS.empty, { kind: 'c2-spot' })}${e(t('school.empty', 'Lessons are on the way.'))}</p></div>`;
  const shown = units.filter((unit) => unit.open !== false || unit.lessons.some((lesson) => lesson.done));
  return `<div class="page learn-page">${head}${shown.map((unit) => chapter(unit, school.current, newLeft)).join('')}</div>`;
}

// -- the lesson player ------------------------------------------------------

function progressBar(done, total, onQuit = 'lesson-quit') {
  const share = total ? Math.min(1, done / total) : 0;
  return `<div class="lesson-top"><button class="lesson-quit" data-action="${onQuit}" aria-label="${e(t('school.leave', 'Leave'))}">${I('Close', 20)}</button><span class="lesson-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><i style="--fill:${share.toFixed(3)}"></i></span>${S.lesson?.streakRun >= 2 ? `<span class="lesson-run" aria-label="${e(t('school.rightInRow', '{n} right in a row', { n: S.lesson.streakRun }))}">${I('Flame', 14)}${S.lesson.streakRun}</span>` : ''}</div>`;
}

function platePanels(panels, title) {
  const mark = (kind) => (kind ? `<i class="plate-mark is-${kind}" role="img" aria-label="${e(kind === 'yes' ? t('school.works', 'Works') : t('school.doesNotWork', 'Does not work'))}">${kind === 'yes' ? I('Check', 13) : '✕'}</i>` : '');
  return `<div class="plate-panels ${panels.length > 3 ? 'is-quad' : ''}" style="--cols:${panels.length > 3 ? 2 : panels.length}">${panels.map((panel) => `<figure>${art(panel.image, [title, panel.label].filter(Boolean).join(': '))}<figcaption>${panel.label ? `<span>${e(panel.label)}</span>` : ''}${mark(panel.mark)}</figcaption></figure>`).join('')}</div>`;
}

function conceptPlate(stage, lesson) {
  const plateNo = lesson.plate?.no;
  return `<section class="plate-card rise" aria-labelledby="plate-title">
    <span class="rule-kicker">${plateNo ? e(t('school.plate', 'Plate {no}', { no: plateNo })) : `${sparkle()}${e(t('school.theRule', 'The rule'))}`}</span>
    <h2 id="plate-title" class="focus-title" tabindex="-1">${e(stage.title)}</h2>
    ${stage.params.art ? `<div class="plate-art">${art(stage.params.art, stage.title)}</div>` : ''}
    ${stage.params.panels ? `<div class="plate-art">${platePanels(stage.params.panels, stage.title)}</div>` : ''}
    <p>${e(stage.params.caption)}</p>
    <button class="button primary" data-action="lesson-begin">${e(t('school.gotIt', 'Got it'))} ${I('Arrow', 16)}</button></section>`;
}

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
    return `<div class="pick-pair" style="--cols:${sides.length}">${sides.map(({ option, image }, index) => {
      const optAria = t('school.optionN', 'Option {n}', { n: index + 1 });
      return `<button class="pick-card ${markState(option, stage.answer, run)}" data-action="lesson-option" data-id="${e(option)}" aria-pressed="${option === run.picked}" ${checked ? 'disabled' : ''} aria-label="${e(optAria)}">${art(image, optAria)}<kbd aria-hidden="true">${index + 1}</kbd></button>`;
    }).join('')}</div>`;
  }
  return `<div class="lesson-art">${params.images.map((image) => art(image, stage.prompt)).join('')}</div><div class="option-list">${ordered(params.options, stage.id).map((option, index) => `<button class="option-button ${markState(option, stage.answer, run)}" data-action="lesson-option" data-id="${e(option)}" aria-pressed="${option === run.picked}" ${checked ? 'disabled' : ''}><kbd aria-hidden="true">${index + 1}</kbd>${e(tStageOption(stage.id, option))}</button>`).join('')}</div>`;
}

function loupeStage(stage, run) {
  const [lookA, lookB] = stage.params.looks;
  const spots = stage.params.hotspots.map((spot, index) => `<button class="loupe-spot ${markState(spot.id, stage.answer, run)}" style="--x:${spot.x};--y:${spot.y};--r:${spot.r}" data-action="lesson-option" data-id="${e(spot.id)}" aria-pressed="${spot.id === run.picked}" ${run.checked ? 'disabled' : ''} aria-label="${index + 1}: ${e(spot.label)}"><span class="loupe-ring" aria-hidden="true"></span>${run.checked && spot.id === stage.answer ? `<span class="loupe-tag">${e(spot.label)}</span>` : ''}</button>`).join('');
  return `<div class="loupe-pair"><figure class="loupe-look is-a"><span class="look-chip">A</span>${art(lookA, t('school.lookA', 'Look A'))}${spots}</figure><figure class="loupe-look"><span class="look-chip">B</span>${art(lookB, t('school.lookB', 'Look B'))}</figure></div>`;
}

function sliderStage(stage, run) {
  const { min, max, step, frames } = stage.params;
  const value = run.picked != null ? Number(run.picked) : (run.slider ?? stage.params.start);
  const index = Math.max(0, Math.min(frames.length - 1, Math.round((value - min) / step)));
  const verdict = run.checked ? (run.correct ? 'is-right' : 'is-wrong') : '';
  return `<div class="slider-stage ${verdict}"><div class="slider-frame">${frames[index]?.svg || ''}</div>
    <label class="slider-ruler"><span class="sr-only">${e(stage.prompt)}</span><input class="slider-range" type="range" min="${min}" max="${max}" step="${step}" value="${value}" ${run.checked ? 'disabled' : ''}></label></div>`;
}

function autopsyStage(stage, run) {
  const { card, tag, rack } = stage.params;
  const picked = rack.find((piece) => piece.id === run.picked);
  return `<div class="autopsy"><figure class="autopsy-card ${picked ? 'is-swapped' : ''}"><span class="lost-stamp">${e(t('school.lostStamp', 'Lost'))}</span>${art(picked ? picked.after : card, picked ? picked.label : t('school.lostAlt', 'The look that lost'))}<figcaption><span class="critique-chip">${e(tRule(tag))}</span></figcaption></figure>
    <div class="autopsy-rack" role="group" aria-label="${e(t('school.rackAria', 'The rack'))}">${rack.map((piece, index) => `<button class="rack-piece ${markState(piece.id, stage.answer, run)}" data-action="lesson-option" data-id="${e(piece.id)}" aria-pressed="${piece.id === run.picked}" ${run.checked ? 'disabled' : ''}>${art(piece.thumb, piece.label)}<span><kbd aria-hidden="true">${index + 1}</kbd>${e(piece.label)}</span></button>`).join('')}</div></div>`;
}

const MECHANICS = { choice: choiceStage, loupe: loupeStage, slider: sliderStage, autopsy: autopsyStage };

function feedback(stage, run) {
  if (!run.checked) return `<div class="lesson-foot"><button class="button primary" id="lesson-check-${run.round}" data-action="lesson-check" ${run.picked != null ? '' : 'disabled'}>${e(t('school.check', 'Check'))}</button></div>`;
  return `<div class="lesson-foot is-${run.correct ? 'right' : 'wrong'}" role="status">${run.correct ? closet2dTag(EXPRESSIONS.correct, { play: true, who: `right-${run.round}`, kind: 'c2-verdict' }) : ''}<div class="lesson-verdict"><strong>${run.correct ? `${I('Check', 18)} ${e(t('school.right', 'Right'))}` : e(t('school.notQuite', 'Not quite'))}</strong><p><span class="rule-chip">${e(tRule(stage.rule))}</span>${e(stage.why)}</p></div><button class="button primary" id="lesson-next-${run.round}" data-action="lesson-next">${e(run.correct ? t('school.continue', 'Continue') : t('school.gotIt', 'Got it'))} ${I('Arrow', 16)}</button></div>`;
}

function lessonEnd(run) {
  const result = run.result || {};
  const asked = run.lesson.stages.filter((stage) => stage.mechanic !== 'concept').length;
  const first = asked ? Math.round((100 * run.firstRight) / asked) : 0;
  const plate = run.lesson.plate;
  const endHeading = run.practice
    ? t('school.practiceDone', 'Practice done')
    : first === 100
      ? t('school.perfect', 'Perfect')
      : t('school.lessonDone', 'Lesson done');
  return `<section class="lesson-end rise" aria-labelledby="end-title">${first === 100 ? confetti() : ''}${closet2dTag(first === 100 ? EXPRESSIONS.perfect : EXPRESSIONS.correct, { play: true, who: 'lesson-end', kind: 'c2-result' })}
    ${plate?.no && !run.practice ? `<span class="rule-kicker">${e(t('school.plate', 'Plate {no}', { no: plate.no }))}</span>` : ''}
    <h2 id="end-title" class="focus-title" tabindex="-1">${e(endHeading)}</h2>
    <dl class="end-stats"><div><dt>AURA</dt><dd>${result.paid ? `+${result.paid}` : '—'}</dd></div><div><dt>${e(t('school.firstTry', 'First try'))}</dt><dd>${first}%</dd></div><div><dt>${e(t('school.streak', 'Streak'))}</dt><dd>${I('Flame', 16)}${result.streak ?? S.store.streak ?? 0}</dd></div></dl>
    ${run.saving ? `<p class="end-note">${e(t('school.saving', 'Saving…'))}</p>` : run.error ? `<p class="end-note is-error">${e(tDynamic(run.error))} <button class="link-button" data-action="lesson-save">${e(t('school.tryAgain', 'Try again'))}</button></p>` : ''}
    <button class="button primary" data-action="lesson-quit" ${run.saving ? 'disabled' : ''}>${e(t('school.continue', 'Continue'))} ${I('Arrow', 16)}</button></section>`;
}

function lessonPlayer() {
  const run = S.lesson; const lesson = run.lesson;
  if (run.stage === 'end') return lessonEnd(run);
  const rawStage = lesson.stages.find((row) => row.id === run.queue[0]);
  const stage = tStage(rawStage);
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
  // Keep canonical English option values in data-id for server grading; display localized label.
  const choice = (list, picked, action, labelOf) => list.map((option, index) => `<button class="option-button ${option === picked ? 'is-picked' : ''}" data-action="${action}" data-id="${e(option)}" aria-pressed="${option === picked}"><kbd aria-hidden="true">${index + 1}</kbd>${e(labelOf(option))}</button>`).join('');
  const step = answer.issue ? 'fix' : 'issue';
  return `${progressBar(run.index, exam.items.length, 'exam-quit')}<section class="lesson-q exam-q" id="x-${e(item.id)}" aria-labelledby="x-title-${run.index}">
    <h2 id="x-title-${run.index}" class="focus-title" tabindex="-1">${e(tExamItemPrompt(item))}</h2>
    <div class="lesson-art">${art(item.image, t('school.outfitToJudge', 'The outfit to judge'))}</div>
    <fieldset class="exam-step"><legend>${e(t('school.whatsOff', "What's off?"))}</legend><div class="option-list">${choice(exam.issues, answer.issue, 'exam-issue', (opt) => tExamIssue(exam.id, opt))}</div></fieldset>
    ${step === 'fix' || answer.fix ? `<fieldset class="exam-step rise"><legend>${e(t('school.bestFix', 'Best fix?'))}</legend><div class="option-list">${choice(ordered(item.fixes, item.id), answer.fix, 'exam-fix', (opt) => tExamFix(item.id, opt))}</div></fieldset>
    <label class="exam-note"><span>${e(t('school.yourCritique', 'Your critique'))} <small>${e(t('auth.optional', '(optional)'))}</small></span><textarea id="exam-note" rows="2" maxlength="200" placeholder="${e(t('school.critiquePlaceholder', 'e.g. Swap the green trousers for denim'))}">${e(answer.note || '')}</textarea></label>` : ''}
  </section><div class="lesson-foot"><button class="button primary" id="exam-next-${run.index}" data-action="exam-next" ${answer.issue && answer.fix ? '' : 'disabled'}>${e(run.index + 1 < exam.items.length ? t('school.nextOutfit', 'Next outfit') : t('school.finishExam', 'Finish exam'))} ${I('Arrow', 16)}</button></div>`;
}

function examResult(run) {
  const result = run.result;
  if (!result) return `<section class="lesson-end">${closet2dTag(EXPRESSIONS.scanning, { kind: 'c2-result' })}<h2 id="grading-title" class="focus-title" tabindex="-1">${e(t('school.grading', 'Grading…'))}</h2>${run.error ? `<p class="end-note is-error">${e(tDynamic(run.error))} <button class="link-button" data-action="exam-submit">${e(t('school.tryAgain', 'Try again'))}</button></p>` : ''}</section>`;
  const byId = new Map(run.exam.items.map((item) => [item.id, item]));
  const rows = result.results.map((row) => {
    const item = byId.get(row.id); const mine = run.answers[row.id] || {};
    const issueLabel = tExamIssue(run.exam.id, row.issue);
    const fixLabel = tExamFix(row.id, row.fix);
    const whyLabel = isZh() && row.whyZh ? row.whyZh : row.why;
    return `<li class="${row.ok ? 'is-right' : 'is-wrong'}">${art(item.image, '')}<div><strong>${row.ok ? I('Check', 15) : '✕'} ${e(issueLabel)}</strong><p>${e(whyLabel)}</p>${row.fixOk ? '' : `<p class="review-fix">${e(t('school.fixPrefix', 'Fix: {fix}', { fix: fixLabel }))}</p>`}${mine.note ? `<p class="review-note"><span>${e(t('school.youWrote', 'You wrote'))}</span>${e(mine.note)}</p>` : ''}</div></li>`;
  }).join('');
  return `<section class="lesson-end exam-end rise" aria-labelledby="exam-title">${result.passed ? confetti() : ''}${closet2dTag(result.passed ? EXPRESSIONS.perfect : EXPRESSIONS.wrong, { play: true, who: 'exam-end', kind: 'c2-result' })}
    <h2 id="exam-title" class="focus-title" tabindex="-1">${e(result.passed ? t('school.youreJudge', 'You’re a Judge') : t('school.scoreOf', '{correct} of {total}', { correct: result.correct, total: result.total }))}</h2>
    ${result.passed ? `<p class="end-unlock">${I('Crown', 15)} ${e(t('school.judgeBadge', 'Judge badge'))}${result.paid ? ` · +${result.paid} AURA` : ''}</p>` : `<p class="end-unlock">${e(t('school.toPass', '{pass} of {total} to pass', { pass: run.exam.pass || 4, total: result.total }))}</p>`}
    <ol class="exam-review">${rows}</ol>
    <div class="end-actions">${result.passed ? ((S.store.mirrors || []).length >= 10 ? `<button class="button ghost" data-view="Profile">${t('profile.thenVsNow', 'Then vs Now')} ${I('Arrow', 16)}</button>` : '') : `<button class="button primary" data-action="exam-retry">${e(t('school.tryAgain', 'Try again'))} ${I('Arrow', 16)}</button>`}<button class="button ${result.passed ? 'primary' : 'ghost'}" data-action="exam-quit">${result.passed ? `${e(t('school.continue', 'Continue'))} ${I('Arrow', 16)}` : e(t('school.backToLessons', 'Back to lessons'))}</button></div></section>`;
}

export { art, learnPage, swatchArt, weekButtons };
