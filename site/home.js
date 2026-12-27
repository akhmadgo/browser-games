// Featured tabs, search and filters. Without this script the tabs are plain links and every game is listed.
import { loadRatings, ratingsOn, score, showRating } from './ratings.js';
const $ = (id) => document.getElementById(id);

const tabs = [...$('tabs').children];
const panels = tabs.map((_, n) => $(`panel-${n}`));
$('tabs').setAttribute('role', 'tablist');
tabs.forEach((tab, n) => {
  tab.setAttribute('role', 'tab');
  tab.setAttribute('aria-controls', `panel-${n}`);
  panels[n].setAttribute('role', 'tabpanel');
  panels[n].setAttribute('aria-labelledby', tab.id);
  tab.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    pick(n);
  });
  tab.addEventListener('keydown', (e) => {
    const to = { ArrowRight: n + 1, ArrowLeft: n - 1, Home: 0, End: tabs.length - 1, ' ': n }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const m = (to + tabs.length) % tabs.length;
    pick(m);
    tabs[m].focus();
  });
});
function pick(n) {
  tabs.forEach((t, m) => {
    t.classList.toggle('on', m === n);
    t.setAttribute('aria-selected', m === n);
    t.tabIndex = m === n ? 0 : -1;
    panels[m].hidden = m !== n;
  });
  const strip = $('tabs'), t = tabs[n];
  strip.scrollLeft = t.offsetLeft - strip.offsetLeft - 40;
}
if (tabs.length) pick(0);

const grid = $('grid');
const cards = [...grid.children];
const genres = [...document.querySelectorAll('[data-genre]')];
const needs = [...document.querySelectorAll('[data-need]')];
const passes = { multi: (d) => d.players !== 'solo', phone: (d) => d.phone === 'true' };
let genre = 'all';
$('find').hidden = false;
$('genres').hidden = false;

function show() {
  const words = $('q').value.toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = needs.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => passes[b.dataset.need]);
  let n = 0;
  for (const c of cards) {
    const d = c.dataset;
    const yes = (genre === 'all' || d.tags.split(' ').includes(genre)) && wanted.every((f) => f(d)) && words.every((w) => d.text.includes(w));
    c.hidden = !yes;
    n += yes;
  }
  for (const b of genres) b.setAttribute('aria-pressed', b.dataset.genre === genre);
  $('none').hidden = n > 0;
  $('count').textContent = `${n} ${n === 1 ? 'game' : 'games'} shown`;
}
for (const b of genres) b.addEventListener('click', () => { genre = b.dataset.genre; show(); });
for (const b of needs) b.addEventListener('click', () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); show(); });
$('q').addEventListener('input', show);
$('clear').addEventListener('click', () => {
  genre = 'all';
  $('q').value = '';
  for (const b of needs) b.setAttribute('aria-pressed', false);
  show();
  $('q').focus();
});

if (ratingsOn) loadRatings().then((all) => {
  for (const el of document.querySelectorAll('[data-rating]')) showRating(el, all[el.dataset.rating]);
  if (!Object.keys(all).length) return;
  $('sort').hidden = false;
  $('order').addEventListener('change', () => {
    const top = $('order').value === 'top';
    const place = new Map(cards.map((c, n) => [c, n]));
    grid.append(...[...cards].sort((a, b) => (top ? score(all[b.dataset.slug]) - score(all[a.dataset.slug]) : 0) || place.get(a) - place.get(b)));
  });
});
