import { supabase } from './supabase.js';
import { getLang } from './i18n.js';

// Every data call goes through the Python server (server/aura). The browser
// keeps Supabase only for sign-in and realtime change notifications.

let cachedSession = null;

export function setSession(session) {
  cachedSession = session || null;
}

export async function accessToken() {
  if (cachedSession?.access_token) {
    const exp = Number(cachedSession.expires_at || 0);
    if (!exp || exp - Date.now() / 1000 > 60) return cachedSession.access_token;
  }
  const { data } = await supabase.auth.getSession();
  cachedSession = data.session || null;
  const token = cachedSession?.access_token;
  if (!token) throw Object.assign(new Error('Sign in again to continue.'), { status: 401 });
  return token;
}

export async function api(path, { method = 'GET', json, form, timeoutMs = 0 } = {}) {
  const headers = { Authorization: `Bearer ${await accessToken()}`, 'Accept-Language': getLang() };
  let body;
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  else if (form) body = form;
  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : 0;
  let response;
  try { response = await fetch(`/api${path}`, { method, headers, body, signal: controller?.signal }); }
  catch { throw new Error('Could not reach AURA. Check your connection and try again.'); }
  finally { if (timer) clearTimeout(timer); }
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
  const { blob } = await apiBlobMeta(path, form, headers);
  return blob;
}

export async function apiBlobMeta(path, form, headers = {}) {
  const response = await fetch(`/api${path}`, { method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}`, 'Accept-Language': getLang(), ...headers }, body: form });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Object.assign(new Error(typeof data.detail === 'string' ? data.detail : `HTTP ${response.status}`), { status: response.status, data });
  }
  return { blob: await response.blob(), headers: response.headers };
}

export const loadAuraState = () => api('/state');

export function subscribeToAura(userId, onChange) {
  if (typeof userId === 'function') { onChange = userId; userId = ''; }
  const channel = supabase.channel(`aura-live-${crypto.randomUUID()}`);
  const personal = [
    ['profiles', userId ? `id=eq.${userId}` : undefined],
    ['items', userId ? `user_id=eq.${userId}` : undefined],
    ['outfits', userId ? `user_id=eq.${userId}` : undefined],
    ['aura_daily_activity', userId ? `user_id=eq.${userId}` : undefined],
  ];
  personal.forEach(([table, filter]) => channel.on(
    'postgres_changes',
    filter ? { event: '*', schema: 'public', table, filter } : { event: '*', schema: 'public', table },
    () => onChange(true),
  ));
  ['clashes', 'submissions', 'aura_duel_votes', 'aura_vote_critiques']
    .forEach((table) => channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => onChange(false)));
  return channel.subscribe();
}
