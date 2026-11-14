// Local design preview: VITE_DEMO=1 renders the app without a Supabase project.
// It starts deliberately empty — no sample wardrobe, looks, challenges, votes or
// streak — so every number on screen comes from what the player adds themselves.
export const isDemo = import.meta.env.VITE_DEMO === '1';

export function demoStore() {
  return {
    name: 'AURA member',
    userId: 'demo-user',
    aura: 0,
    auraPoints: 0,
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
}
