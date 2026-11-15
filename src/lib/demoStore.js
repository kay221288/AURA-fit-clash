// Local design preview: VITE_DEMO=1 renders the app without a Supabase project.
// It starts deliberately empty — no sample wardrobe, looks, challenges, votes or
// streak — so every number on screen comes from what the player adds themselves.
// Add `?seed` to the URL to preview the game with sample looks instead.
export const isDemo = import.meta.env.VITE_DEMO === '1';

const seeded = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('seed');

export function demoStore() {
  const base = {
    name: 'AURA member',
    userId: 'demo-user',
    aura: 0,
    auraPoints: 0,
    level: demoLevel(0),
    today: { earned: 0, votes: 0, voteCap: 15, voteReward: 2, critiques: 0, critiqueCap: 10, critiqueReward: 1, entries: 0, entryCap: 3, entryReward: 10, streakPaid: false, streakReward: 0 },
    recentRewards: [],
    earn: [
      { label: 'Vote in a battle', amount: '+2', note: 'first 15 a day' },
      { label: 'Leave a critique', amount: '+1', note: 'first 10 a day' },
      { label: 'Enter a look', amount: '+10', note: 'first 3 a day' },
      { label: 'Show up daily', amount: '+5–35', note: 'grows each streak day for a week' },
      { label: 'Unlock Taste Match', amount: '+25', note: 'after 20 votes, once' },
      { label: 'Win a challenge', amount: '+40–80', note: 'more looks, bigger prize; needs 2+ votes' },
    ],
    rankedMatches: 5,
    ranks: [{ level: 1, name: 'Style Seeker' }, { level: 3, name: 'Trendsetter' }, { level: 6, name: 'Tastemaker' }, { level: 10, name: 'Style Icon' }, { level: 15, name: 'Fashion Legend' }],
    streak: 0,
    lastActivity: null,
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
  if (!seeded()) return base;
  const game = { ...base, ...sampleGame() };
  // ?seed=waiting: your own look is in a duel nobody has joined yet
  if (new URLSearchParams(location.search).get('seed') === 'waiting') {
    game.matchups = [];
    game.entries = [{ ...game.entries[0], user_id: 'demo-user' }, ...game.entries.slice(1)];
  }
  const level = demoLevel(game.auraPoints);
  return { ...game, level, aura: level.pct, today: { ...base.today, earned: 15, streakPaid: true, streakReward: 15 } };
}

// Preview-only copy of the level curve in server/aura/rules.py (50n - 20, max 400).
export function demoLevel(total) {
  let remaining = Math.max(0, total || 0); let level = 1;
  const cost = (n) => Math.min(400, 50 * n - 20);
  while (remaining >= cost(level)) { remaining -= cost(level); level += 1; }
  const rank = [[15, 'Fashion Legend'], [10, 'Style Icon'], [6, 'Tastemaker'], [3, 'Trendsetter'], [1, 'Style Seeker']].find(([floor]) => level >= floor)[1];
  return { level, into: remaining, cost: cost(level), rank, pct: Math.round((100 * remaining) / cost(level)) };
}

// Pay a preview reward the way the database would, daily cap included.
export function demoGrant(store, kind, amount, ref) {
  const today = { ...store.today };
  if (kind === 'vote') { if (today.votes >= today.voteCap) return store; today.votes += 1; }
  today.earned += amount;
  const auraPoints = (store.auraPoints || 0) + amount;
  const level = demoLevel(auraPoints);
  return { ...store, auraPoints, level, aura: level.pct, today, recentRewards: [{ kind, amount, ref }, ...(store.recentRewards || [])].slice(0, 8) };
}

function sampleGame() {
  const photo = ['/media/hero.webp', '/media/hero-inset.webp'];
  const piece = (name, index) => ({ name, image_url: photo[index % 2] });
  const looks = [
    ['Mira', 'Velvet after dark', 'Night out', ['Velvet blazer', 'Silk slip', 'Pointed heels']],
    ['Jonah', 'Tailored noir', 'Night out', ['Wool coat', 'Fedora']],
    ['Ines', 'Soft power', 'Office', ['Cream shirt', 'Pleated trousers', 'Loafers', 'Gold cuff']],
    ['Theo', 'Borrowed classics', 'Office', ['Grey suit']],
    ['Ama', 'Red on red', 'Color story', ['Crimson knit', 'Wide-leg pants']],
    ['Kai', 'Street ceremony', 'Street style', ['Bomber', 'Cargo', 'High-tops']],
  ];
  const entries = looks.map(([name, outfit, theme, pieces], index) => ({
    id: `e${index}`, user_id: `u${index}`, challenge_id: `c${index >> 1}`, name, outfit, theme,
    number: `#${String(index + 1).padStart(2, '0')}`, elo: 1040 - index * 18, matches: 6 - (index % 3),
    image: photo[index % 2], pieces: pieces.map(piece),
  }));
  const day = (offset) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
  return {
    auraPoints: 95, streak: 3,
    wardrobe: ['Velvet blazer', 'Silk slip', 'Wool coat', 'Pleated trousers', 'Crimson knit'].map((name, index) => ({
      id: `w${index}`, name, category: ['outerwear', 'dress', 'outerwear', 'bottom', 'top'][index], color: ['Burgundy', 'Ivory', 'Charcoal', 'Black', 'Crimson'][index], image_url: photo[index % 2], count: index % 3,
    })),
    entries,
    matchups: [['e0', 'e1'], ['e2', 'e3'], ['e4', 'e5']].map(([left, right]) => ({ left, right, pairKey: `${left}:${right}` })),
    leaderboard: entries.map((entry) => entry.id),
    leaderboardThemes: ['Night out', 'Office', 'Color story', 'Street style'],
    topPicks: ['e0', 'e2', 'e4'],
    tasteMatch: { unlocked: false, votes: 17, match_percent: 72 },
    weekActivity: [day(0), day(1), day(2)].map((date, index) => ({ date, image: photo[index % 2] })),
    challenges: [
      { id: 'c0', title: 'Office, But Make It Fun', theme: 'Office', type: 'theme', status: 'open', prize: '+50 AURA', entries: '4 looks', time: '3 days left' },
      { id: 'c1', title: 'Denim after dark', theme: 'Night out', type: 'duel', status: 'open', prize: '+40 AURA', entries: '1 of 2', time: 'Open' },
    ],
    lobby: { c0: { canEnter: true, label: 'Enter a look' }, c1: { canEnter: true, label: 'Take the duel' } },
    settledResults: [{ challenge: 'One Statement Piece', winner: entries[0].name, winnerImage: entries[0].image, winnerOutfit: entries[0].outfit, winnerPieces: entries[0].pieces }],
  };
}
