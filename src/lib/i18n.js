// Client-side i18n engine for English ('en') and Traditional Mandarin ('zh-Hant').
// Brand titles (AURA / AURA — Fit & Clash) and C.L.O.S.E.T. name + voice audio always stay English.
import { S } from '../state.js';
import UI_ZH from '../i18n/ui.zh-Hant.json';

export const LANG_KEY = 'aura-lang';
export const SUPPORTED_LANGS = ['en', 'zh-Hant'];

let lessonZh = null;
let lessonPromise = null;

function readSavedLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    return SUPPORTED_LANGS.includes(saved) ? saved : '';
  } catch {
    return '';
  }
}

export const hasStoredLang = () => Boolean(readSavedLang());
export const getLang = () => (SUPPORTED_LANGS.includes(S.lang) ? S.lang : 'en');
export const isZh = () => getLang() === 'zh-Hant';

function applyDocumentLang(lang) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  const portraitMsg = document.querySelector('.portrait-lock p');
  if (portraitMsg) {
    portraitMsg.textContent = lang === 'zh-Hant'
      ? UI_ZH.ui.shell.rotatePortrait
      : 'Please rotate your phone to vertical';
  }
}

export function ensureLessonI18n() {
  if (lessonZh) return Promise.resolve(lessonZh);
  if (!lessonPromise) {
    lessonPromise = import('../../lessons/zh-Hant.json')
      .then((mod) => {
        lessonZh = mod.default || mod;
        return lessonZh;
      })
      .catch(() => null)
      .finally(() => { lessonPromise = null; });
  }
  return lessonPromise;
}

export function initLang(onLessonReady = null) {
  const saved = readSavedLang();
  S.lang = saved || 'en';
  applyDocumentLang(S.lang);
  if (S.lang === 'zh-Hant') {
    ensureLessonI18n().then((loaded) => { if (loaded && isZh()) onLessonReady?.(); });
  }
  return S.lang;
}

export function setLang(code, { persist = true, onLessonReady = null } = {}) {
  const next = SUPPORTED_LANGS.includes(code) ? code : 'en';
  const changed = S.lang !== next;
  S.lang = next;
  if (persist) {
    try { localStorage.setItem(LANG_KEY, next); } catch { /* private mode */ }
  }
  applyDocumentLang(next);
  if (next === 'zh-Hant' && !lessonZh) {
    ensureLessonI18n().then((loaded) => { if (loaded && isZh()) onLessonReady?.(); });
  }
  return changed;
}

function interpolate(str, vars) {
  if (!vars || typeof str !== 'string') return str;
  return str.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : `{${k}}`));
}

function lookupUi(key) {
  const parts = String(key).split('.');
  let node = UI_ZH.ui;
  for (const part of parts) {
    if (!node || typeof node !== 'object') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

// Primary UI lookup: t('profile.editProfile', 'Edit profile') or t('profile.levelLabel', 'Level {level}', { level: 3 })
export function t(key, fallback = '', vars = null) {
  const raw = isZh() ? (lookupUi(key) ?? fallback) : fallback;
  return interpolate(raw, vars);
}

// Exact lookup across server/stylist/practice/fallback/error strings (case-insensitive fallback for theme labels)
const EXACT_LOWER = Object.fromEntries(
  Object.entries(UI_ZH.exact || {}).map(([k, v]) => [k.toLowerCase(), v]),
);

export function tText(str) {
  if (!isZh() || !str || typeof str !== 'string') return str ?? '';
  if (Object.prototype.hasOwnProperty.call(UI_ZH.exact, str)) return UI_ZH.exact[str];
  const trimmed = str.trim();
  if (Object.prototype.hasOwnProperty.call(UI_ZH.exact, trimmed)) return UI_ZH.exact[trimmed];
  const low = trimmed.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(EXACT_LOWER, low)) return EXACT_LOWER[low];
  return str;
}

const GAP_NAMES_ZH = {
  top: '上衣',
  bottom: '下身單品',
  dress: '洋裝',
  shoes: '鞋履',
  outerwear: '外套',
  accessory: '配件',
  'pair of trousers or skirt': '長褲或裙子',
  'pair of shoes': '鞋履',
};

const SCOPE_ZH = { male: '男性', female: '女性', all: '不限性別' };

export function tCategory(cat) {
  if (!cat) return '';
  if (!isZh()) return String(cat);
  const key = String(cat).trim().toLowerCase();
  return UI_ZH.categories?.[key] || GAP_NAMES_ZH[key] || String(cat);
}

export function tRule(key) {
  const low = String(key || '').toLowerCase();
  const en = { color: 'Color', proportion: 'Proportion', silhouette: 'Silhouette', fit: 'Fit', occasion: 'Occasion', theme: 'Fits the theme' };
  if (!isZh()) return en[low] || String(key || '');
  return UI_ZH.rules?.[low] || en[low] || String(key || '');
}

export function tWeekday(shortEn) {
  if (!isZh()) return shortEn;
  return UI_ZH.weekdays?.[shortEn] || shortEn;
}

export function tCount(count, unitKey, enSingular, enPlural = `${enSingular}s`) {
  const n = Number(count) || 0;
  if (!isZh()) return `${n} ${n === 1 ? enSingular : enPlural}`;
  const tpl = UI_ZH.counts?.[unitKey];
  return tpl ? interpolate(tpl, { n }) : `${n}`;
}

export function formatShortDay(iso) {
  if (!iso) return '';
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(isZh() ? 'zh-Hant' : 'en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatMonthDay(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleDateString(isZh() ? 'zh-Hant' : 'en-US', { month: 'short', day: 'numeric' });
}

const agoEn = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const agoZh = new Intl.RelativeTimeFormat('zh-Hant', { numeric: 'auto' });

export function formatRelativeTime(ms) {
  const fmt = isZh() ? agoZh : agoEn;
  const days = Math.round((ms - Date.now()) / 86400000);
  if (days !== 0) return fmt.format(days, 'day');
  const hours = Math.round((ms - Date.now()) / 3600000);
  if (hours) return fmt.format(hours, 'hour');
  return isZh() ? '剛剛' : 'just now';
}

export function tNavLabel(view) {
  const en = { Learn: 'Learn', Battle: 'Clash', Wardrobe: 'Wardrobe', Profile: 'Me' };
  if (!isZh()) return en[view] || view;
  return {
    Learn: UI_ZH.ui.shell.navLearn,
    Battle: UI_ZH.ui.shell.navClash,
    Wardrobe: UI_ZH.ui.shell.navWardrobe,
    Profile: UI_ZH.ui.shell.navMe,
  }[view] || view;
}

// Dynamic / parameterized string translator (server times, stylist templates, closet/colors verdicts, practice titles, errors)
const DYNAMIC_RULES = [
  [/^Ends in (\d+) days?$/i, (_, n) => `${n} 天後結束`],
  [/^Ends in (\d+) h$/i, (_, n) => `${n} 小時後結束`],
  [/^Ends in (\d+) min$/i, (_, n) => `${n} 分鐘後結束`],
  [/^Runs (\d+)h once full$/i, (_, n) => `滿員後進行 ${n} 小時`],
  [/^Runs (\d+) days? once full$/i, (_, n) => `滿員後進行 ${n} 天`],
  [/^(\d+) \/ (\d+) looks?$/i, (_, a, b) => `${a} / ${b} 套穿搭`],
  [/^(\d+) of (\d+) looks?$/i, (_, a, b) => `${a} / ${b} 套穿搭`],
  [/^(\d+) looks?$/i, (_, n) => `${n} 套穿搭`],
  [/^(\d+) pieces?$/i, (_, n) => `${n} 件單品`],
  [/^I see (.+) in that mirror\. Not on my rack\.$/, (_, p) => `我在鏡子裡看到 ${p}，但它不在我的衣架上。`],
  [/^Who invited (.+)\? Hang it or lose it\.$/, (_, p) => `是誰邀請 ${p} 進來的？要嘛掛上衣架，要嘛別穿。`],
  [/^(.+)\? Not in the archive, darling\. Busted\.$/, (_, p) => `${p}？典藏室裡可沒有這件，親愛的，抓包了。`],
  [/^(.+) misses you\. Tragically\.$/, (_, p) => `${p} 可是想念你想得快發瘋了。`],
  [/^Remember (.+)\? It remembers you\.$/, (_, p) => `還記得 ${p} 嗎？它可是還惦記著你呢。`],
  [/^(.+) again\? Third time this week\.$/, (_, p) => `又是 ${p}？這已經是這週第三次了。`],
  [/^(.+), again\. We're in a relationship now\?$/, (_, p) => `又是 ${p}。你們現在是在穩定交往中嗎？`],
  [/^One more (.+) would unlock (\d+) outfits?\.$/, (_, p, c) => `再多添一件${GAP_NAMES_ZH[p.toLowerCase()] || p}，就能解鎖 ${c} 套全新穿搭。`],
  [/^Rainy day with zero (.+)\? Couture does not survive soggy, darling\.$/, (_, m) => `下雨天卻沒有${m.split(' or ').map((x) => GAP_NAMES_ZH[x.toLowerCase()] || x).join('或')}？高訂可經不起淋成落湯雞，親愛的。`],
  [/^Not a single piece for (.+) in your archive, darling\. Upload one and I'll work miracles\.$/, (_, l) => `你的衣櫥裡沒有任何適合「${tText(l)}」的單品呢，親愛的。上傳一件，我來施展奇蹟。`],
  [/^Pulled (.+) for (.+), though you're missing (.+)—we can't leave the atelier half-dressed\.$/, (_, names, mood, miss) => `為「${tText(mood)}」挑了 ${names}，但還缺少${GAP_NAMES_ZH[miss.toLowerCase()] || miss}——我們可不能半成品就踏出工坊。`],
  [/^(.+): (.+)\. ([^(]+) \((\d+)\/100\)—wear it like you own the block\.$/, (_, mood, names, label, score) => `${tText(mood)}：${names}。${tText(label.trim())}（${score}/100）——穿出稱霸街頭的氣場吧。`],
  [/^Pulled (.+) for your (.+) mood, darling\. You're welcome\.$/, (_, names, mood) => `替你的「${tText(mood)}」氛圍挑好了 ${names}，親愛的，不客氣。`],
  [/^(\d+) tops and zero trousers or skirts—we're building a house with no foundation, darling\.$/, (_, n) => `${n} 件上衣卻一件褲子或裙子都沒有——沒打地基怎麼蓋房子呢，親愛的。`],
  [/^(\d+) statement shades and barely any neutrals—anchor the drama with black or cream trousers\.$/, (_, n) => `${n} 件搶眼亮色卻幾乎沒有中性色——用黑色或奶油白長褲穩住這場大戲吧。`],
  [/^All (\d+) neutrals and zero accents\? Safe, darling, but a little crimson or olive wouldn't kill you\.$/, (_, n) => `全部 ${n} 件都是中性色、零點綴色？是很安全啦親愛的，但加一點酒紅或橄欖綠也不會怎樣。`],
  [/^Missing (.+) in this capsule—add one to multiply your looks\.$/, (_, m) => `這個膠囊衣櫥還缺${GAP_NAMES_ZH[m.toLowerCase()] || m}——補上一件就能讓穿搭組合翻倍。`],
  [/^Balanced capsule, darling: (\d+) neutrals, (\d+) accents across (\d+) pieces\. The foundation holds\.$/, (_, n, a, t) => `非常均衡的膠囊衣櫥，親愛的：共 ${t} 件單品，包含 ${n} 件中性色與 ${a} 件點綴色，基底穩固。`],
  [/^Comeback tour for (.+)—it's been gathering dust in the back row\.$/, (_, name) => `是時候讓 ${name} 華麗回歸了——它在後排積灰塵太久了。`],
  [/^(\d+)\/100 — (.+)\. Effortless cohesion, darling\. Wear it before someone copies you\.$/, (_, s, l) => `${s}/100 — ${tText(l)}。毫不費力的完美協調，親愛的，趁別人抄走前快穿出門。`],
  [/^(\d+)\/100 — (.+)\. Clean balance; the proportions can carry the room\.$/, (_, s, l) => `${s}/100 — ${tText(l)}。乾淨平衡，整體比例足以撐起全場。`],
  [/^(\d+)\/100 — (.+) and (.+) are fighting\. Swap (.+) for (.+) and thank me later\.$/, (_, s, a, b, r, w) => `${s}/100 — ${a} 與 ${b} 正在互搶。把 ${r} 換成 ${w}，之後再謝我吧。`],
  [/^(\d+)\/100 — (.+) and (.+) are in a turf war, darling\. Anchor one of them with a neutral\.$/, (_, s, a, b) => `${s}/100 — ${a} 與 ${b} 陷入地盤大戰了，親愛的。用一件中性色替其中一方降溫定錨吧。`],
  [/^Judge the look you[’']d wear — tap twice to choose\. (\d+) of (\d+)\.$/, (_, r, tot) => `選出你更想穿的造型——雙擊即可投票。第 ${r} / ${tot} 輪。`],
  [/^This clash is for (\w+) looks only\.$/, (_, scope) => `這場對決僅限${SCOPE_ZH[scope.toLowerCase()] || scope}穿搭參加。`],
  [/^Images must be smaller than (\d+) MB\.$/, (_, mb) => `圖片檔案必須小於 ${mb} MB。`],
  [/^Reach level (\d+) to (.+)\.$/, (_, lv, what) => `升到等級 ${lv} 即可解鎖此功能（${what}）。`],
  [/^Finish Chapter I to (.+)\.$/, (_, what) => `完成第一章即可解鎖此功能（${what}）。`],
  [/^A fit needs at least (\d+) pieces from your wardrobe\.$/, (_, n) => `一套穿搭至少需要選擇 ${n} 件衣櫥單品。`],
  [/^That (.+) is not valid\.$/, () => '提供的資料格式無效。'],
  [/^\+(\d+) AURA · Day (\d+)$/, (_, r, d) => `+${r} AURA · 連續第 ${d} 天`],
  [/^Day (\d+)$/, (_, d) => `連續第 ${d} 天`],
  [/^Adding the first (\d+) photos\. Add the rest in another go\.$/, (_, n) => `本次先加入前 ${n} 張照片，其餘可稍後再補。`],
  [/^Saving (\d+) pieces in the background…$/, (_, n) => `正在背景儲存 ${n} 件單品…`],
  [/^Pausing (\d+) s to stay under the upload limit…$/, (_, s) => `為配合上傳頻率限制，暫停 ${s} 秒…`],
  [/^(\d+) pieces? didn't save\. Tap Retry on the card\.$/, (_, n) => `有 ${n} 件單品儲存失敗，請點擊卡片上的「重試」。`],
  [/^\+(\d+) Clean Fit coins? added \(demo preview\)\.$/, (_, n) => `已加入 +${n} 枚 Clean Fit 金幣（預覽模式）。`],
  [/^Kept (.+)\.$/, (_, name) => `已保留「${name}」。`],
  [/^Removed (.+)\.$/, (_, name) => `已移除「${name}」。`],
  [/^Share this link: (.+)$/, (_, url) => `分享此連結：${url}`],
  [/^(Campus|Daily Casual|Date|Formal Gala|Homewear|Office|Party|Sports|Traveling|Wedding|Winter) #(\d+)$/, (_, ev, n) => `${tText(ev)} #${n}`],
];

export function tDynamic(str) {
  if (!isZh() || !str || typeof str !== 'string') return str ?? '';
  const exact = tText(str);
  if (exact !== str) return exact;
  const trimmed = str.trim();
  for (const [re, fn] of DYNAMIC_RULES) {
    const m = trimmed.match(re);
    if (m) return fn(...m);
  }
  return str;
}

// Style Academy lesson/exam/placement overlay helpers (keyed by canonical IDs)
export function tUnitTitle(unit) {
  if (!unit) return '';
  if (!isZh()) return unit.title || '';
  return lessonZh?.units?.[unit.id]?.title || unit.title || '';
}

export function tLessonTitle(lesson) {
  if (!lesson) return '';
  if (!isZh()) return lesson.title || '';
  if (lesson.id === 'practice') return t('school.practice', 'Practice');
  return lessonZh?.lessons?.[lesson.id]?.title || lesson.title || '';
}

export function tStage(stage) {
  if (!stage || !isZh()) return stage;
  const ov = lessonZh?.stages?.[stage.id];
  if (!ov) return stage;
  return {
    ...stage,
    title: ov.title || stage.title,
    prompt: ov.prompt || stage.prompt,
    why: ov.why || stage.why,
    params: stage.params ? {
      ...stage.params,
      ...(ov.caption ? { caption: ov.caption } : {}),
      ...(ov.panels && stage.params.panels
        ? { panels: stage.params.panels.map((p, i) => ({ ...p, label: ov.panels[i] || p.label })) }
        : {}),
      ...(ov.hotspots && stage.params.hotspots
        ? { hotspots: stage.params.hotspots.map((h) => ({ ...h, label: ov.hotspots[h.id] || h.label })) }
        : {}),
      ...(ov.rack && stage.params.rack
        ? { rack: stage.params.rack.map((r) => ({ ...r, label: ov.rack[r.id] || r.label })) }
        : {}),
    } : stage.params,
  };
}

export function tStageOption(stage, option) {
  if (!isZh() || !stage) return option;
  const opts = lessonZh?.stages?.[stage.id]?.options;
  if (Array.isArray(opts)) {
    const idx = (stage.params?.options || []).indexOf(option);
    return (idx >= 0 && opts[idx]) || option;
  }
  return opts?.[option] || option;
}

export function tExamTitle(exam) {
  if (!exam) return '';
  if (!isZh()) return exam.title || '';
  return lessonZh?.exams?.[exam.id]?.title || exam.title || '';
}

export function tExamIssue(examId, issue) {
  if (!isZh()) return issue;
  return lessonZh?.exams?.[examId]?.issues?.[issue] || issue;
}

export function tExamItemPrompt(item) {
  if (!item) return t('school.judgeFit', 'Judge this fit');
  if (!isZh()) return item.prompt || 'Judge this fit';
  return lessonZh?.examItems?.[item.id]?.prompt || item.prompt || '評斷這套穿搭';
}

export function tExamFix(itemId, fix) {
  if (!isZh()) return fix;
  return lessonZh?.examItems?.[itemId]?.fixes?.[fix] || fix;
}

export function tPlacementPrompt(fallback = 'Which works?') {
  if (!isZh()) return fallback;
  return lessonZh?.placement?.prompt || t('calibration.checkPrompt', fallback);
}

// UI Controls: Profile language dropdown + Auth subtle corner switcher
const GLOBE_ICON = '<svg class="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"/></svg>';

export function profileLangMenuHtml() {
  const cur = getLang();
  const aria = t('lang.switchAria', 'Language');
  return `<label class="lang-picker" title="${aria}">${GLOBE_ICON}<span class="sr-only">${aria}</span><select class="lang-select" data-action="set-lang" aria-label="${aria}"><option value="en" ${cur === 'en' ? 'selected' : ''}>English</option><option value="zh-Hant" ${cur === 'zh-Hant' ? 'selected' : ''}>繁體中文</option></select></label>`;
}

export function authLangToggleHtml() {
  const zh = isZh();
  const next = zh ? 'en' : 'zh-Hant';
  const label = zh ? 'EN' : '繁中';
  const aria = zh ? 'Switch language to English' : '切換語言為繁體中文';
  return `<button type="button" class="auth-lang-toggle" data-action="toggle-lang" data-lang="${next}" aria-label="${aria}" title="${aria}">${GLOBE_ICON}<span>${label}</span></button>`;
}
