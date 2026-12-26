// Local design preview: VITE_DEMO=1 renders the app without a Supabase project.
// It starts deliberately empty — no sample wardrobe, looks, challenges, votes or
// streak — so every number on screen comes from what the player adds themselves.
// Add `?seed` to the URL to preview the game with sample looks instead.
import { DEMO_OUTLINE, schoolProgress } from './demoLessons.js';

export const isDemo = import.meta.env.VITE_DEMO === '1';

// Preview copy of rules.LEVELS in server/aura/rules.py: [floor Aura, rank], the level being the index.
// (server/tests/test_parity.py parses this literal, so keep its exact shape.)
export const DEMO_LEVELS = [[0, 'Observer'], [100, 'Stylist'], [500, 'Curator'], [1300, 'Contender'], [2500, 'Editorialist'], [4500, 'Style Icon']];
// Preview copy of rules.COIN_PACKS in server/aura/rules.py (Polar.sh Merchant-of-Record packs).
export const DEMO_COIN_PACKS = [
  { id: 'coin-5', name: 'Capsule Pack', coins: 5, priceCents: 199, price: '$1.99', perCoin: '$0.40/coin', currency: 'usd', badge: 'Starter' },
  { id: 'coin-15', name: 'Closet Refresh', coins: 15, priceCents: 499, price: '$4.99', perCoin: '$0.33/coin', currency: 'usd', badge: 'Most Popular' },
  { id: 'coin-40', name: 'Full Atelier', coins: 40, priceCents: 999, price: '$9.99', perCoin: '$0.25/coin', currency: 'usd', badge: 'Best Value' },
  { id: 'coin-100', name: 'Runway Vault', coins: 100, priceCents: 1999, price: '$19.99', perCoin: '$0.20/coin', currency: 'usd', badge: '' },
];
const CLOSET_MIN_LEVEL = 1; const DUEL_MIN_LEVEL = 2; const LAYERED_MIN_LEVEL = 3;
const PLACEMENT_REWARD = 100;
const FIRST_LESSON_BONUS = 90; // server/aura/rules.py FIRST_LESSON_BONUS

const seeded = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('seed');

export function demoStore() {
  const base = {
    name: 'AURA member',
    gender: 'female',
    userId: 'demo-user',
    aura: 0,
    auraPoints: 0,
    level: demoLevel(0),
    today: { earned: 0, votes: 0, voteCap: 15, voteReward: 2, practiceVotes: 0, practiceVoteCap: 3, critiques: 0, critiqueCap: 10, critiqueReward: 1, entries: 0, entryCap: 3, entryReward: 10, streakPaid: false, streakReward: 0 },
    recentRewards: [],
    earn: [
      { label: 'Finish a lesson', amount: '+10', note: 'once per lesson, 2 new a day after Chapter I' },
      { label: 'Pass the placement check', amount: '+100', note: 'once, 3 of 3; skips Chapter I' },
      { label: 'Pass a unit exam', amount: '+40', note: 'once per unit' },
      { label: 'Keep your streak', amount: '+5–35', note: 'a lesson or a mirror photo a day; grows each streak day for a week' },
      { label: "Post today's fit", amount: '+5', note: 'a mirror photo, once a day' },
      { label: 'Vote in a clash', amount: '+2', note: 'first 15 a day' },
      { label: 'Leave a critique', amount: '+1', note: 'first 10 a day' },
      { label: 'Enter a clash', amount: '+10', note: 'first 3 a day' },
      { label: 'Unlock Taste Match', amount: '+25', note: 'after 20 votes, once' },
      { label: 'Win a clash', amount: '+40–80', note: 'more looks, bigger prize; needs 2+ votes' },
    ],
    rankedMatches: 5,
    ranks: DEMO_LEVELS.map(([floor, name], level) => ({ level, name, floor })),
    streak: 0,
    mirrorToday: false,
    mirrors: [],
    coins: {
      freeToday: 1,
      dailyAllowance: 1,
      costPerTidy: 1,
      paid: 0,
      total: 1,
      resetsAt: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1)).toISOString(),
      packs: DEMO_COIN_PACKS,
      checkoutEnabled: true,
      aiEnabled: true,
    },
    duelMinLevel: DUEL_MIN_LEVEL,
    calibration: { done: false, skill: null, motivation: null, aesthetic: null, goal: null },
    minPieces: 2,
    avatarPath: '',
    wardrobe: [],
    outfits: [],
    entries: [],
    challenges: [],
    votes: [],
    voteHistory: [],
    settledResults: [],
    tasteMatch: { unlocked: false, votes: 0, match_percent: null },
    weekActivity: [],
    matchups: [],
    leaderboard: [],
    leaderboardThemes: [],
    topPicks: [],
    lobby: {},
  };
  const asked = new URLSearchParams(location.search).get('aura'); // ?aura=600: start at that much AURA (preview only)
  const forced = asked ? Number(asked) : null;
  // a preview that starts at level 1 or above had Clash before the Chapter I rule (profiles.clash_grandfathered)
  if (forced != null && forced >= 0) Object.assign(base, { auraPoints: forced, level: demoLevel(forced), aura: ringPct(demoLevel(forced)), clashGrandfathered: forced >= DEMO_LEVELS[1][0] });
  if (!seeded()) return withGuide(base);
  const game = { ...base, ...sampleGame(), calibration: { done: true, skill: 2, motivation: 'eye', aesthetic: 'editorial', goal: 'regular' } };
  // ?seed=waiting: your own look is in a duel nobody has joined yet
  if (new URLSearchParams(location.search).get('seed') === 'waiting') {
    game.matchups = [];
    game.entries = [{ ...game.entries[0], user_id: 'demo-user' }, ...game.entries.slice(1)];
    const mine = game.entries[0].challenge_id;
    game.lobby = { ...game.lobby, [mine]: { ...game.lobby[mine], entered: true, looks: 1, needed: 1 } };
    game.challenges = game.challenges.map((row) => (row.id === mine ? { ...row, entries_close_at: new Date(Date.now() + 2 * 86400000).toISOString() } : row));
  }
  // ?seed=won: your look just won a duel, so the win celebration plays (and Lesson 1 + settled clash milestones are met)
  if (new URLSearchParams(location.search).get('seed') === 'won') {
    game.settledResults = game.settledResults.map((row) => ({ ...row, mine: true, winner: game.name || row.winner }));
    game.lessonRefs = ['lesson:c1-l1'];
  }
  // ?seed=enter: first duel judged and a piece added, so the next move is entering this week's challenge
  if (new URLSearchParams(location.search).get('seed') === 'enter') game.votes = ['e0:e1'];
  // ?seed=duel: level 2 with no duel of their own yet, so the clash tutorial is offered
  if (new URLSearchParams(location.search).get('seed') === 'duel') game.auraPoints = 520;
  // ?seed=new: a brand-new player on a quiet runway, warming up on practice looks
  if (new URLSearchParams(location.search).get('seed') === 'new') {
    Object.assign(game, { calibration: base.calibration, auraPoints: forced ?? 0, closet: null, streak: 0, mirrorToday: false, mirrors: [], wardrobe: [], outfits: [], entries: [], matchups: [], leaderboard: [], topPicks: [], weekActivity: [], settledResults: [], practiceVotes: [] });
    const photo = ['/media/hero.webp', '/media/hero-inset.webp'];
    game.practiceLooks = Object.fromEntries([['campus-001', 'Campus #1', 'Campus'], ['campus-002', 'Campus #2', 'Campus'], ['date-001', 'Date #1', 'Date'], ['date-002', 'Date #2', 'Date']]
      .map(([id, title, event], index) => [id, { image: photo[index % 2], title, event }]));
    game.practice = [
      { left: 'campus-001', right: 'campus-002', pairKey: 'campus-001:campus-002', theme: 'Quad Walk' },
      { left: 'date-001', right: 'date-002', pairKey: 'date-001:date-002', theme: 'Candlelight Table' },
    ];
    game.lobby = { c0: { canEnter: true, label: 'Enter a look', looks: 0, needed: 2 }, c1: { canEnter: true, label: 'Take the clash', looks: 1, needed: 1 } };
  }
  if (forced != null && forced >= 0 && new URLSearchParams(location.search).get('seed') !== 'new') game.auraPoints = forced;
  const level = demoLevel(game.auraPoints);
  // a brand-new player has kept no day yet
  const today = game.streak ? { ...base.today, earned: 15, streakPaid: true, streakReward: 15 } : base.today;
  return withGuide({ ...game, level, aura: ringPct(level), today, clashGrandfathered: level.level >= 1 });
}

// Preview copy of rules.level_for: {level, rank, floor, next, into, cost}; next and cost are null at the top.
export function demoLevel(total) {
  const points = Math.max(0, total || 0);
  const level = DEMO_LEVELS.reduce((best, [floor], index) => (points >= floor ? index : best), 0);
  const floor = DEMO_LEVELS[level][0]; const next = DEMO_LEVELS[level + 1]?.[0] ?? null;
  return { level, rank: DEMO_LEVELS[level][1], floor, next, into: points - floor, cost: next == null ? null : next - floor };
}
// The sidebar ring's fill (state.py `aura`): percent of the level, full at the top.
export const ringPct = (level) => (level.cost == null ? 100 : Math.round((100 * level.into) / level.cost));

// Pay a preview reward the way the database would, daily cap included.
export function demoGrant(store, kind, amount, ref) {
  const today = { ...store.today };
  if ((store.recentRewards || []).some((reward) => reward.ref === ref)) return store; // paid once, like the ledger
  if (kind === 'vote') { if (today.votes >= today.voteCap) return store; today.votes += 1; }
  if (kind === 'critique') today.critiques += 1;
  today.earned += amount;
  const auraPoints = (store.auraPoints || 0) + amount;
  const level = demoLevel(auraPoints);
  return withGuide({ ...store, auraPoints, level, aura: ringPct(level), today, recentRewards: [{ kind, amount, ref }, ...(store.recentRewards || [])].slice(0, 8) });
}

// A finished lesson or a passed exam: pay it once (the ledger ref), and count today as a streak day.
export function demoLearn(store, ref, amount) {
  const refs = store.lessonRefs || [];
  const fresh = !refs.includes(ref);
  const today = new Date().toISOString().slice(0, 10);
  const streak = store.streakDay === today ? (store.streak || 1) : (store.streak || 0) + 1;
  if (!fresh) return withGuide(store); // a replay pays nothing and is not a streak day (aura_grant_lesson)
  const log = [...(store.lessonLog || []), { ref, day: today }];
  const next = { ...store, lessonRefs: [...refs, ref], lessonLog: log, streak, streakDay: today };
  // as on the server, the day's first new lesson also pays the streak reward, which marks today kept
  const reward = 5 * Math.min(Math.max(streak, 1), 7);
  const kept = store.today?.streakPaid ? next : { ...demoGrant(next, 'streak', reward, `streak:${today}`), today: { ...next.today, streakPaid: true, streakReward: reward } };
  if (!amount) return withGuide(kept);
  const paid = demoGrant(kept, ref.split(':')[0], amount, ref);
  const first = !refs.length && ref.startsWith('lesson:'); // aura_grant_lesson's one-time bonus
  return first ? demoGrant(paid, 'starter', FIRST_LESSON_BONUS, 'starter:lesson') : paid;
}

// Preview-only copy of server/aura/guide.py: the starter quests and the first few next moves.
function withGuide(store) {
  const paid = new Set((store.recentRewards || []).map((reward) => reward.ref));
  const judged = (store.votes || []).length + (store.practiceVotes || []).length;
  const mine = (store.entries || []).some((entry) => entry.user_id === store.userId);
  const quest = (key, label, note, reward, already) => ({ key, label, note, reward, done: paid.has(`starter:${key}`) || already });
  const starter = [
    quest('vote', 'Judge your first clash', "Two looks, one pick. Choose the one you'd wear.", 10, judged > 0),
    quest('piece', 'Add your first piece', 'Photograph something you own. It joins your wardrobe.', 15, (store.wardrobe || []).length > 0),
    quest('look', 'Enter your first look', 'Wear your pieces, add a mirror photo and join a challenge.', 25, mine),
  ];
  const todo = Object.fromEntries(starter.filter((row) => !row.done).map((row) => [row.key, row]));
  const duels = (store.matchups || []).filter((pair) => !(store.votes || []).includes(pair.pairKey)).length
    + (store.practice || []).filter((pair) => !(store.practiceVotes || []).includes(pair.pairKey)).length;
  const open = (store.challenges || []).find((row) => store.lobby?.[row.id]?.canEnter);
  const step = (row, cta, target) => ({ key: `first-${row.key}`, title: row.label, body: row.note, cta, reward: `+${row.reward} AURA`, ...target });
  const level = store.level?.level ?? 0;
  // server/aura/rules.py: live voting and entering open after Chapter I; creating opens after Chapter II
  const vote = Boolean(store.clashGrandfathered || store.placementPassed || (store.lessonRefs || []).includes('exam:c1'));
  const clash = vote;
  const createClash = Boolean(store.clashGrandfathered || (store.lessonRefs || []).includes('exam:c2'));
  const unlocks = { closet: level >= CLOSET_MIN_LEVEL, vote, clash, createClash, duel: level >= DUEL_MIN_LEVEL, layered: level >= LAYERED_MIN_LEVEL };
  const canEnter = unlocks.closet && unlocks.clash;
  const lessonMove = { key: 'lesson', title: 'Take a lesson', body: 'Two minutes. Tap the glowing tag.', cta: 'Start', reward: store.lessonRefs?.length ? '+10 AURA' : `+${10 + FIRST_LESSON_BONUS} AURA`, view: 'Learn' };
  const judge = { key: 'judge', title: 'Judge clashes', body: `${duels} waiting for a judge. ${store.today.voteCap - store.today.votes} of your votes still pay today.`, cta: 'Judge now', reward: '+2 AURA each', view: 'Battle' };
  const nextMove = !unlocks.closet ? (!store.lessonRefs?.length ? lessonMove : duels ? judge : { key: 'return', title: "That's today done", body: 'Come back tomorrow for your streak bonus.', cta: 'See your lessons', reward: '', view: 'Learn' })
    : todo.vote && duels ? step(todo.vote, 'Judge a clash', { view: 'Battle' })
    : todo.piece ? step(todo.piece, 'Add a piece', { modal: 'add-item' })
      : todo.look && open && canEnter ? step(todo.look, 'Enter a look', { enter: open.id })
        : duels ? judge
          : { key: 'return', title: "That's today done", body: 'Come back tomorrow for your streak bonus.', cta: 'See your wardrobe', reward: '', view: 'Wardrobe' };
  // server/aura/guide.py tutorial(): a lesson, a wardrobe piece, a vote, then a clash entry.
  const entered = mine || Object.values(store.lobby || {}).some((row) => row?.entered);
  const openNow = (store.challenges || []).filter((row) => store.lobby?.[row.id]?.canEnter).sort((a, b) => (store.lobby[b.id].looks || 0) - (store.lobby[a.id].looks || 0));
  const todayIso = new Date().toISOString().slice(0, 10);
  const school = schoolProgress(DEMO_OUTLINE, store.lessonRefs || [], (store.lessonLog || []).filter((row) => row.day === todayIso).map((row) => row.ref), store.placementPassed);
  const steps = [
    { key: 'calibrate', done: store.calibration?.done ?? true },
    { key: 'lesson', done: school.lessonsDone >= 1, ready: true },
    ...(unlocks.closet ? [{ key: 'piece', done: starter[1].done, ready: false }] : []), // the preview can't save pieces: the coach offers Next step
    { key: 'vote', done: starter[0].done, ready: true },
    ...(canEnter ? [{ key: 'enter', done: starter[2].done || entered, enter: openNow[0]?.id || null, create: !openNow.length && unlocks.duel }] : []),
  ];
  const current = steps.find((row) => !row.done)?.key || null;
  const uid = store.userId;
  const myEntries = (store.entries || []).filter((row) => (uid && row.user_id === uid) || row.isOwn);
  const byId = new Map((store.challenges || []).map((row) => [row.id, row]));
  const milestones = {
    lessonDone: school.lessonsDone >= 1,
    examReady: (school.units || []).some((u) => u.exam?.unlocked && u.exam?.ready && !u.exam?.passed),
    wardrobeReady: unlocks.closet && Boolean((store.wardrobe || []).length),
    clashSettled: myEntries.some((row) => row.challenge_status === 'settled') || (store.settledResults || []).some((row) => row.mine),
    clashPending: myEntries.some((row) => row.challenge_status !== 'settled' && !byId.get(row.challenge_id)?.live),
    hasOwnWin: (store.settledResults || []).some((row) => row.mine),
  };
  const tutorial = { steps, current, milestones };
  // server/aura/guide.py duel_tutorial(): from the duel level, create a duel, then enter it.
  const made = (store.challenges || []).filter((row) => row.mine);
  const duelSteps = [
    { key: 'create', done: made.length > 0 },
    { key: 'own', done: made.some((row) => store.lobby?.[row.id]?.entered), enter: made.find((row) => store.lobby?.[row.id]?.canEnter)?.id || null },
  ];
  const duelTutorial = { unlocked: unlocks.duel && canEnter, steps: duelSteps, current: duelSteps.find((row) => !row.done)?.key || null };
  // server/aura/onboarding.py placement_state: a level-3+ skill answer, one attempt, and no Chapter I lesson yet.
  const chapter1 = (store.lessonRefs || []).some((ref) => /^(lesson|exam):c1/.test(ref));
  const placement = { eligible: Boolean(store.calibration?.done) && (store.calibration.skill || 0) >= 3 && !store.placementTaken && !chapter1, taken: Boolean(store.placementTaken), passed: Boolean(store.placementPassed) };
  return { ...store, starter, nextMove, tutorial, duelTutorial, school, judge: school.judge, canCreate: unlocks.duel && canEnter, unlocks, clashUnlocked: unlocks.clash, placement };
}

// Preview of POST /api/calibration: the four answers are saved and the store comes back.
export function demoCalibrate(store, answers) {
  return withGuide({ ...store, calibration: { done: true, skill: answers.skill, motivation: answers.motivation, aesthetic: answers.aesthetic, goal: answers.goal } });
}

// Preview of POST /api/placement. The preview carries no answer key (the real one never leaves the server):
// a preview "pass" is all three picks made. A pass pays once and counts Chapter I as done.
export function demoPlacement(store, picks, total) {
  const score = Math.min(total, Object.keys(picks).length); const passed = score >= total;
  let next = { ...store, placementTaken: true, placementPassed: passed };
  // Like the server: Chapter I shows as skipped (schoolProgress), with no lesson or exam rows paid.
  next = passed ? demoGrant(next, 'placement', PLACEMENT_REWARD, 'placement:placement') : withGuide(next);
  return { score, total, passed, paid: passed ? PLACEMENT_REWARD : 0, store: next };
}

// A sample crowd for the preview, leaning the way the ratings do.
export function demoSplit(odds, seed) {
  const total = 4 + (seed % 5);
  const picked = Math.max(1, Math.min(total, Math.round((total * odds) / 100)));
  const verdict = picked * 2 > total ? 'with' : picked * 2 === total ? 'split' : 'against';
  return { picked, total, percent: Math.round((100 * picked) / total), verdict };
}

function sampleGame() {
  const photo = ['/media/hero.webp', '/media/hero-inset.webp'];
  const piece = (name, index) => ({ name, image_url: photo[index % 2] });
  const looks = [
    ['Mira', 'Velvet after dark', 'Night out', ['Velvet blazer', 'Silk slip', 'Pointed heels'], 'female', 'all'],
    ['Jonah', 'Tailored noir', 'Night out', ['Wool coat', 'Fedora'], 'male', 'all'],
    ['Ines', 'Soft power', 'Office', ['Cream shirt', 'Pleated trousers', 'Loafers', 'Gold cuff'], 'female', 'female'],
    ['Ama', 'Red on red', 'Office', ['Crimson knit', 'Wide-leg pants'], 'female', 'female'],
    ['Theo', 'Borrowed classics', 'Street style', ['Grey suit'], 'male', 'male'],
    ['Kai', 'Street ceremony', 'Street style', ['Bomber', 'Cargo', 'High-tops'], 'male', 'male'],
  ];
  const entries = looks.map(([name, outfit, theme, pieces, gender, gender_scope], index) => ({
    id: `e${index}`, user_id: `u${index}`, challenge_id: `c${index >> 1}`, name, outfit, theme, gender, gender_scope,
    number: `#${String(index + 1).padStart(2, '0')}`, elo: 1040 - index * 18, matches: 6 - (index % 3),
    image: photo[index % 2], pieces: pieces.map(piece),
  }));
  const day = (offset) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
  return {
    auraPoints: 95, streak: 3, mirrorToday: true,
    closet: { mood: 'smug', line: 'A streak? I take full credit.' },
    wardrobe: [
      ['Velvet blazer', 'outerwear', 'Burgundy'],
      ['Silk slip', 'dress', 'Ivory'],
      ['Wool coat', 'outerwear', 'Charcoal'],
      ['Pleated trousers', 'bottom', 'Black'],
      ['Crimson knit', 'top', 'Crimson'],
      ['Leather loafers', 'shoes', 'Espresso'],
      ['Chelsea boots', 'shoes', 'Black'],
      ['Silk scarf', 'accessory', 'Ivory'],
      ['Brass belt', 'accessory', 'Gold'],
      ['Leather tote', 'accessory', 'Black'],
    ].map(([name, category, color], index) => ({
      id: `w${index}`, name, category, color, image_url: photo[index % 2], count: index % 3, ai_tidy: index === 0,
    })),
    outfits: [{ id: 'o0', name: 'Burgundy after hours', pieces: ['w0', 'w3', 'w4'], savedAt: Date.now() }],
    entries,
    matchups: [['e0', 'e1'], ['e2', 'e3'], ['e4', 'e5']].map(([left, right]) => ({ left, right, pairKey: `${left}:${right}` })),
    practiceLooks: Object.fromEntries([['campus-001', 'Campus #1', 'Campus'], ['campus-002', 'Campus #2', 'Campus'], ['date-001', 'Date #1', 'Date'], ['date-002', 'Date #2', 'Date']]
      .map(([id, title, event], index) => [id, { image: photo[index % 2], title, event }])),
    practice: [
      { left: 'campus-001', right: 'campus-002', pairKey: 'campus-001:campus-002', theme: 'Quad Walk' },
      { left: 'date-001', right: 'date-002', pairKey: 'date-001:date-002', theme: 'Candlelight Table' },
    ],
    practiceVotes: [],
    leaderboard: entries.map((entry) => entry.id),
    leaderboardThemes: ['Night out', 'Office', 'Color story', 'Street style'],
    topPicks: ['e0', 'e2', 'e4'],
    tasteMatch: { unlocked: false, votes: 17, match_percent: 72 },
    weekActivity: [day(0), day(1), day(2)].map((date, index) => ({ id: `m${index}`, date, image: photo[index % 2] })),
    mirrors: [day(0), day(1), day(2)].map((date, index) => ({ id: `m${index}`, date, image: photo[index % 2] })),
    challenges: [
      { id: 'c0', title: 'Night out', theme: 'Night out', type: 'theme', status: 'open', gender_scope: 'all', featured: true, prize: '+50 AURA', entries: '4 of 24 looks', time: 'Ends in 3 days' },
      { id: 'c1', title: 'Office, But Make It Fun', theme: 'Office', type: 'duel', status: 'open', gender_scope: 'female', prize: '+40 AURA', entries: '2 of 2 looks', time: 'Runs 24h once full' },
      { id: 'c2', title: 'Street style', theme: 'Street style', type: 'duel', status: 'open', gender_scope: 'male', prize: '+40 AURA', entries: '2 of 2 looks', time: 'Runs 24h once full' },
    ],
    lobby: {
      c0: { canEnter: true, genderScope: 'all', genderLocked: false, watch: true, label: 'Enter a look', looks: 4, needed: 0 },
      c1: { canEnter: true, genderScope: 'female', genderLocked: false, watch: true, label: 'Enter a look', looks: 1, needed: 1 },
      c2: { canEnter: false, genderScope: 'male', genderLocked: true, watch: true, label: 'Male looks only', looks: 2, needed: 0 },
    },
    settledResults: [{ id: 'settled-1', challenge: 'One Statement Piece', winner: entries[0].name, winnerImage: entries[0].image, winnerOutfit: entries[0].outfit, winnerPieces: entries[0].pieces, mine: false, reward: 40 }],
  };
}
