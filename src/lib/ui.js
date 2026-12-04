const iconPaths = {
  Pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>',
  Learn: '<path d="M2.5 9 12 4.5 21.5 9 12 13.5 2.5 9Z"/><path d="M6.5 11v4.5c1.5 1.6 3.4 2.4 5.5 2.4s4-.8 5.5-2.4V11M21.5 9v5"/>',
  Lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  Wardrobe: '<path d="m12 3 8 4-2 4-3-2v12H9V9L6 11 4 7l8-4Z"/><path d="M9 9c1 2 5 2 6 0"/>',
  Battle: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4ZM8 6H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4M12 13v5m-4 3h8m-7 0v-3h6v3"/>',
  Explore: '<circle cx="12" cy="12" r="9"/><path d="m15.6 8.4-2.4 5.1-4.8 2.1 2.2-5 5-2.2Z"/>',
  Profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.4-4 3.6-6 8-6s7.6 2 8 6H4Z"/>',
  Search: '<circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  Arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  Check: '<path d="m5 12 4 4L19 6"/>',
  Plus: '<path d="M12 5v14M5 12h14"/>',
  Menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  Close: '<path d="m6 6 12 12M18 6 6 18"/>',
  Hanger: '<path d="M12 10V9a2.6 2.6 0 1 0-2.6-2.6M12 10l-8.600 6.400c-.9.700-.400 1.600.6 1.600h16c1 0 1.500-.900.6-1.600z"/>',
  Eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  Trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4Zm0 2H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4m-4 3v4m-4 2h8m-7 0v-2h6v2"/>',
  Duel: '<rect x="3.5" y="5.5" width="8" height="13" rx="1.5" transform="rotate(-8 7.5 12)"/><rect x="12.5" y="5.5" width="8" height="13" rx="1.5" transform="rotate(8 16.5 12)"/>',
  Crown: '<path d="M3.5 17.5 2.5 7l5.3 4.4L12 4.5l4.2 6.9L21.5 7l-1 10.5h-17Z"/><path d="M3.5 20.5h17"/>',
  Expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  Help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.9M12 16.6v.4"/>',
  Flame: '<path d="M12 3c3 4 5 5.6 5 9a5 5 0 0 1-10 0c0-2.2 1-3.4 2.2-4.6C10.5 6.2 11 4.6 12 3Z"/><path d="M12 12c1.4 1.5 2 2.3 2 3.6a2 2 0 0 1-4 0c0-1.3.6-2.1 2-3.6Z"/>',
};


const e = (value = '') => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const I = (name, size = 20, extra = '') => `<svg class="icon ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || ''}</svg>`;

const sparkle = (className = '') => `<svg class="sparkle ${className}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0 14.6 9.4 24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6L12 0Z"/></svg>`;

function avatar(path, name = '') {
  if (path) return `<img src="${e(path)}" alt="" loading="lazy" decoding="async">`;
  return `<span class="avatar-initials" aria-hidden="true">${e(name ? name.trim().slice(0, 1).toUpperCase() : 'A')}</span>`;
}


// plural(1, 'piece') -> "1 piece"; plural(3, 'day') -> "3 days".
const plural = (count, word, many = `${word}s`) => `${count} ${Number(count) === 1 ? word : many}`;


// The player's level block ({level, rank, floor, next, into, cost}); level 0 is Observer, and at the top
// level next and cost are null (a full ring, no "x / y").
const levelOf = (store) => store?.level || { level: 0, rank: 'Observer', floor: 0, next: 100, into: 0, cost: 100 };
const atTop = (level) => level.cost == null;
const toGo = (level) => (atTop(level) ? 0 : Math.max(0, level.cost - level.into));

export { iconPaths, e, I, sparkle, avatar, plural, levelOf, atTop, toGo };
