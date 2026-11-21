import { supabase } from './supabase.js';

// Every data call goes through the Python server (server/aura). The browser
// keeps Supabase only for sign-in and realtime change notifications.

async function accessToken() {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw Object.assign(new Error('Sign in again to continue.'), { status: 401 });
  return token;
}

export async function api(path, { method = 'GET', json, form } = {}) {
  const headers = { Authorization: `Bearer ${await accessToken()}` };
  let body;
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  else if (form) body = form;
  let response;
  try { response = await fetch(`/api${path}`, { method, headers, body }); }
  catch { throw new Error('Could not reach AURA. Check your connection and try again.'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(typeof data.detail === 'string' ? data.detail : 'Something went wrong.');
    error.status = response.status;
    error.data = data;
    error.retryAfter = Number(response.headers.get('Retry-After')) || 0;
    throw error;
  }
  return data;
}

// POST a form and get an image back (cut-outs, AI tidy photos). Any non-2xx is an error with its status.
export async function apiBlob(path, form, headers = {}) {
  const response = await fetch(`/api${path}`, { method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}`, ...headers }, body: form });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Object.assign(new Error(typeof data.detail === 'string' ? data.detail : `HTTP ${response.status}`), { status: response.status });
  }
  return response.blob();
}

export const loadAuraState = () => api('/state');

export function subscribeToAura(onChange) {
  const channel = supabase.channel(`aura-live-${crypto.randomUUID()}`);
  ['profiles', 'items', 'outfits', 'clashes', 'submissions', 'aura_duel_votes', 'aura_vote_critiques', 'aura_daily_activity']
    .forEach((table) => channel.on('postgres_changes', { event: '*', schema: 'public', table }, onChange));
  return channel.subscribe();
}
