// Star ratings, shared by the home page and the game pages. Does nothing when ratings are not set up.
const api = document.body.dataset.ratings;
export const ratingsOn = !!api;

const store = {
  get(k) { try { return localStorage.getItem(`browser-games:${k}`); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(`browser-games:${k}`, v); } catch { /* private window: the vote still counts */ } },
};

export async function loadRatings() {
  if (!api) return {};
  try {
    const r = await fetch(`${api}/v1/ratings`, { signal: AbortSignal.timeout(6000), credentials: 'omit' });
    return r.ok ? await r.json() : {};
  } catch { return {}; }
}

/** Few votes pull a game towards the middle, so one 5-star vote does not beat fifty good ones. */
export const score = (r) => (r ? (r.average * r.count + 3.5 * 5) / (r.count + 5) : 0);
export const mine = (slug) => Number(store.get(`rated:${slug}`)) || 0;

export function showRating(el, r) {
  el.replaceChildren();
  if (!r?.count) return;
  const star = document.createElement('span');
  star.className = 'star';
  star.textContent = '★';
  star.setAttribute('aria-hidden', 'true');
  const say = document.createElement('span');
  say.className = 'vh';
  say.textContent = `Rated ${r.average} out of 5 by ${r.count} ${r.count === 1 ? 'player' : 'players'}`;
  const text = document.createElement('span');
  text.setAttribute('aria-hidden', 'true');
  text.textContent = `${Number(r.average).toFixed(1)} (${r.count})`;
  el.append(star, text, say);
}

export async function rate(slug, stars) {
  const voter = store.get('voter') ?? crypto.randomUUID();
  store.set('voter', voter);
  let r;
  try {
    r = await fetch(`${api}/v1/ratings/${slug}`, { method: 'POST', credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stars, voter }), signal: AbortSignal.timeout(8000) });
  } catch { throw new Error('Your rating was not saved. Check your connection and try again.'); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? 'Your rating was not saved. Try again later.');
  store.set(`rated:${slug}`, stars);
  // Totals are cached for a minute. Fetch them again, so the voter sees this vote on the next page too.
  fetch(`${api}/v1/ratings`, { cache: 'reload', credentials: 'omit' }).catch(() => {});
  return body;
}
