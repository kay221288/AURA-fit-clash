import { supabase } from './supabase.js';

const signedImage = async (path) => {
  if (!path || path.startsWith('/') || /^https?:\/\//i.test(path)) return path || '';
  const { data, error } = await supabase.storage.from('aura-media').createSignedUrl(path, 3600);
  return error ? '' : data.signedUrl;
};

export async function uploadImage(file, userId, folder) {
  if (!file) return null;
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
  if (file.size > 8 * 1024 * 1024) throw new Error('Images must be smaller than 8 MB.');
  const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${userId}/${folder}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('aura-media').upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw error;
  return path;
}

export async function loadAuraState(user) {
  const [profile, items, outfits, clashes, submissions, voteTotals, myVotes, critiques, taste, activity] = await Promise.all([
    supabase.from('profiles').select('id,username,aura_points,daily_streak,last_activity_on,avatar_path,avatar_url,style_xp,stylist_rank').eq('id', user.id).maybeSingle(),
    supabase.from('items').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
    supabase.from('outfits').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
    supabase.from('clashes').select('*').order('ends_at', { ascending: true, nullsFirst: false }),
    supabase.from('submissions').select('*').order('created_at', { ascending: false }),
    supabase.rpc('aura_public_vote_totals'),
    supabase.from('aura_duel_votes').select('id,pair_key,winner_submission_id,loser_submission_id,history_visible_until,created_at').eq('voter_id', user.id),
    supabase.from('aura_vote_critiques').select('vote_id,tags,body').eq('user_id', user.id),
    supabase.rpc('aura_taste_match'),
    supabase.from('aura_daily_activity').select('activity_on,activity_image_url').eq('user_id', user.id).gte('activity_on', weekStart()).lte('activity_on', new Date().toISOString().slice(0,10)),
  ]);
  const result = [profile, items, outfits, clashes, submissions, voteTotals, myVotes, critiques, taste, activity].find((response) => response.error);
  if (result) throw result.error;
  const ownedItems = items.data || [];
  const ownOutfits = outfits.data || [];
  const activeClashes = clashes.data || [];
  const allSubmissions = submissions.data || [];
  const publicVoteTotals = voteTotals.data || [];
  const ownVotes = myVotes.data || [];
  const profileIds = [...new Set(allSubmissions.map((row) => row.user_id).filter(Boolean))];
  const profilesRequest = profileIds.length
    ? await supabase.from('profiles').select('id,username,avatar_url').in('id', profileIds)
    : { data: [], error: null };
  if (profilesRequest.error) throw profilesRequest.error;
  const usernames = new Map((profilesRequest.data || []).map((row) => [row.id, row.username]));
  const itemById = new Map(ownedItems.map((item) => [item.id, item]));
  const outfitById = new Map(ownOutfits.map((outfit) => [outfit.id, outfit]));
  const challengeById = new Map(activeClashes.map((challenge) => [challenge.id, challenge]));
  const usedCounts = new Map();
  ownOutfits.forEach((outfit) => (outfit.item_ids || []).forEach((id) => usedCounts.set(id, (usedCounts.get(id) || 0) + 1)));
  const signedItems = await Promise.all(ownedItems.map(async (item) => ({
    id: item.id, name: item.name, category: titleCase(item.category), color: item.color || '',
    image_url: await signedImage(item.image_url), icon: iconFor(item.category), count: usedCounts.get(item.id) || 0,
  })));
  const wardrobeById = new Map(signedItems.map((item) => [item.id, item]));
  const mappedOutfits = await Promise.all(ownOutfits.map(async (outfit) => ({
    id: outfit.id, name: outfit.name, pieces: outfit.item_ids || [],
    savedAt: new Date(outfit.created_at).getTime(),
    image: await signedImage(outfit.image_url),
  })));
  const entryVoteTotals = new Map(publicVoteTotals.map((row) => [row.submission_id, Number(row.vote_count)]));
  const mappedEntries = await Promise.all(allSubmissions.map(async (entry) => {
    const outfit = outfitById.get(entry.outfit_id);
    const challenge = challengeById.get(entry.clash_id);
    const pieces = await Promise.all((Array.isArray(entry.entry_items) ? entry.entry_items : []).map(async (piece) => ({
      ...piece,
      image_url: await signedImage(piece.image_path),
    })));
    return {
      id: entry.id, user_id: entry.user_id, challenge_id: entry.clash_id,
      challenge_status: challenge?.status,
      challenge_ends_at: challenge?.ends_at,
      number: `#${String(entry.id).slice(0, 3).toUpperCase()}`,
      name: usernames.get(entry.user_id) || 'AURA member',
      outfit: entry.outfit_name || outfit?.name || 'Community look',
      theme: challenge?.theme || 'Community',
      image: '',
      pieces,
      elo: entry.elo_rating || 1000, matches: entry.match_count || 0,
      votes: entryVoteTotals.get(entry.id) || 0,
    };
  }));
  const critiquesById = new Map((critiques.data || []).map((critique) => [critique.vote_id, critique]));
  const entryById = new Map(mappedEntries.map((entry) => [entry.id, entry]));
  const history = ownVotes.filter((vote) => new Date(vote.history_visible_until).getTime() > Date.now())
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map((vote) => {
      const winner = entryById.get(vote.winner_submission_id);
      const loser = entryById.get(vote.loser_submission_id);
      const critique = critiquesById.get(vote.id);
      return {
        id: vote.id, winnerId: vote.winner_submission_id, winner: winner?.name || 'AURA member',
        winnerImage: winner?.image || '', winnerPieces: winner?.pieces || [], loser: loser?.name || 'AURA member',
        date: new Date(vote.created_at).getTime(), visibleUntil: new Date(vote.history_visible_until).getTime(),
        feedback: critique?.tags?.[0] || null,
      };
    });
  const mappedChallenges = activeClashes.map((challenge) => {
    const entryCount = allSubmissions.filter((entry) => entry.clash_id === challenge.id).length;
    return {
      id: challenge.id, title: challenge.title || challenge.theme,
      theme: challenge.theme, prize: challenge.prize || (challenge.challenge_type === 'duel' ? '1v1 duel' : '250 Aura'),
      entries: `${entryCount} / ${challenge.max_entries || 24}`,
      entry_count: entryCount, max_entries: challenge.max_entries || 24,
      time: challenge.ends_at ? timeLeft(challenge.ends_at) : 'Ongoing',
      live: challenge.status === 'voting', status: challenge.status,
      type: challenge.challenge_type, ends_at: challenge.ends_at,
    };
  });
  const settledResults = activeClashes.filter((challenge) => challenge.status === 'settled' && challenge.winner_submission_id)
    .map((challenge) => ({ challenge: challenge.title || challenge.theme, winner: entryById.get(challenge.winner_submission_id)?.name || 'AURA member' }));
  const tasteMatch = taste.data || { unlocked: false, votes: 0, match_percent: null };
  const dbProfile = profile.data;
  return {
    name: dbProfile?.username || user.user_metadata?.display_name || user.email?.split('@')[0] || '',
    userId: user.id,
    aura: Math.min(100, dbProfile?.aura_points || 0), auraPoints: dbProfile?.aura_points || 0,
    streak: dbProfile?.daily_streak || 0, lastActivity: dbProfile?.last_activity_on || null,
    avatarPath: await signedImage(dbProfile?.avatar_path || dbProfile?.avatar_url),
    wardrobe: signedItems, outfits: mappedOutfits, entries: mappedEntries,
    challenges: mappedChallenges,
    votes: ownVotes.map((vote) => vote.pair_key),
    voteHistory: history, settledResults, tasteMatch,
    weekActivity: await Promise.all((activity.data || []).map(async (day) => ({ date: day.activity_on, image: await signedImage(day.activity_image_url) }))),
  };
}

export function subscribeToAura(onChange) {
  const channel = supabase.channel(`aura-live-${crypto.randomUUID()}`);
  ['profiles','items','outfits','clashes','submissions','aura_duel_votes','aura_vote_critiques','aura_daily_activity']
    .forEach((table) => channel.on('postgres_changes', { event: '*', schema: 'public', table }, onChange));
  return channel.subscribe();
}

function titleCase(value = '') { return value.charAt(0).toUpperCase() + value.slice(1); }
function iconFor(category = '') { return ({ top: 'tee', bottom: 'skirt', dress: 'dress', shoes: 'shoe', outerwear: 'blazer', accessory: 'bag' })[category.toLowerCase()] || 'tee'; }
function weekStart() { const now = new Date(); const day = (now.getUTCDay() + 6) % 7; now.setUTCDate(now.getUTCDate() - day); return now.toISOString().slice(0,10); }
function timeLeft(value) {
  const seconds = Math.max(0, Math.floor((new Date(value).getTime() - Date.now()) / 1000));
  if (!seconds) return 'Ended';
  if (seconds > 3600) return `Ends in ${Math.floor(seconds / 3600)} hours`;
  if (seconds > 60) return `Ends in ${Math.floor(seconds / 60)} minutes`;
  return 'Ending soon';
}
