// Every page has its own URL so back, refresh and shared links work.
// Sheets live in the query string (?sheet=add-item&id=…), so back closes them.

const ROUTES = {
  Home: '/home',
  Wardrobe: '/wardrobe',
  'Outfit Builder': '/builder',
  Battle: '/battle',
  Challenges: '/explore',
  Profile: '/profile',
  Leaderboard: '/leaderboard',
  'Vote History': '/history',
};
const VIEW_BY_PATH = Object.fromEntries(Object.entries(ROUTES).map(([view, path]) => [path, view]));

const pathFor = (view) => ROUTES[view] || '/home';

function readLocation() {
  const params = new URLSearchParams(location.search);
  return {
    view: VIEW_BY_PATH[location.pathname.replace(/\/+$/, '')] || 'Home',
    sheet: params.get('sheet') || '',
    id: params.get('id') || '',
  };
}

function urlFor(view, sheet = '', id = '') {
  const params = new URLSearchParams();
  if (sheet) params.set('sheet', sheet);
  if (id) params.set('id', id);
  const query = params.toString();
  return `${pathFor(view)}${query ? `?${query}` : ''}`;
}

export { ROUTES, pathFor, readLocation, urlFor };
