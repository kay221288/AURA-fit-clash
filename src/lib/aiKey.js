// The player's own Gemini or OpenAI key for AI tidy photos. It stays on this device and is sent
// only with /api/items/tidy-image, which uses it for one call and never stores it.
const KEY = 'aura-ai-tidy';
export const AI_PROVIDERS = { gemini: 'Google Gemini', openai: 'OpenAI' };

export function aiKey() {
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); return saved?.key && AI_PROVIDERS[saved.provider] ? saved : null; }
  catch { return null; }
}
export function saveAiKey(provider, key) {
  try { localStorage.setItem(KEY, JSON.stringify({ provider, key })); return true; } catch { return false; }
}
export function clearAiKey() { try { localStorage.removeItem(KEY); } catch { /* private mode */ } }
