// C.L.O.S.E.T.'s easter-egg looks (owner, 2026-12-11), chosen by the player's own clock:
//   'midnight': 00:00–04:00. A sleep mask over his eye; he dozes and grumbles (closetLooks3d.js).
//   'fashion' : during the big four Fashion Weeks. A one-lens pair of sunglasses and a sharp bob.
// Midnight wins when both apply. ?look=midnight|fashion|none previews one; it holds until reload.

// Approximate windows: the real calendars move by a few days each year. [month (1–12), day] pairs.
const FASHION_WEEKS = [
  ['New York', [2, 11], [2, 16]], ['London', [2, 19], [2, 23]], ['Milan', [2, 24], [3, 2]], ['Paris', [3, 3], [3, 10]],
  ['New York', [9, 10], [9, 15]], ['London', [9, 18], [9, 22]], ['Milan', [9, 23], [9, 29]], ['Paris', [9, 30], [10, 7]],
];

const asked = (() => {
  try { return new URLSearchParams(location.search).get('look'); } catch { return null; }
})();

// One-day promotion: all day on 2026-12-27 (local time), C.L.O.S.E.T. wears the Anna Wintour look.
const isPromoDay = (date) => date.getFullYear() === 2026 && date.getMonth() === 11 && date.getDate() === 27;

export function fashionWeek(date = new Date()) {
  if (isPromoDay(date)) return '清華';
  const day = (date.getMonth() + 1) * 100 + date.getDate();
  const hit = FASHION_WEEKS.find(([, from, to]) => day >= from[0] * 100 + from[1] && day <= to[0] * 100 + to[1]);
  return hit ? hit[0] : null;
}

export function closetLook(date = new Date()) {
  if (asked === 'midnight' || asked === 'fashion') return asked;
  if (asked === 'none') return null;
  if (isPromoDay(date)) return 'fashion';
  if (date.getHours() < 4) return 'midnight';
  return fashionWeek(date) ? 'fashion' : null;
}

// What he says when called while wearing a look. Drafts: the owner approves C.L.O.S.E.T. lines.
const LINES = {
  midnight: [
    'Past midnight, darling. Only vampires and interns get dressed now. Which are you?',
    'Do you know what time it is? My beauty sleep is a full-time job.',
    'Wake me for couture or catastrophe. This is neither.',
  ],
  fashion: [
    "It's {city} Fashion Week. I have eleven minutes for you. Use them.",
    "The front row is watching, darling. Don't you dare say 'comfy'.",
    "{city} Fashion Week. I've seen better. Today, even.",
  ],
};

let said = 0;
export function lookGreeting(date = new Date()) {
  const look = closetLook(date);
  if (!look) return null;
  const line = LINES[look][said % LINES[look].length].replace('{city}', fashionWeek(date) || 'Paris');
  said += 1;
  return { line, face: look === 'midnight' ? 'retake' : 'judging' };
}
