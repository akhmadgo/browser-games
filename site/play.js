// Puts the game in a sandboxed frame, and only after the player presses Play.
import { loadRatings, mine, rate, ratingsOn, showRating } from './ratings.js';
const $ = (id) => document.getElementById(id);
const player = $('player');
const play = $('play');
let frame, wait;

if (play) {
  play.hidden = false;
  play.addEventListener('click', start);
  $('stop').addEventListener('click', stop);
  // A plain link inside a game can leave the frame on a page that does not open there. This brings the game back.
  $('again').addEventListener('click', () => { closeFrame(); openFrame(); });
  $('full').hidden = !document.fullscreenEnabled;
  $('full').addEventListener('click', async () => {
    try { await player.requestFullscreen(); } catch { /* the browser said no; the game keeps running */ }
    frame?.focus();
  });
  addEventListener('popstate', () => { if (frame) stop(); });
}

function start() {
  if (frame) return;
  openFrame();
  $('tools').hidden = false;
  document.body.classList.add('playing');
  for (const el of outside()) el.inert = true;
  history.pushState({ playing: true }, '');
}

function openFrame() {
  const d = player.dataset;
  wait = document.createElement('p');
  wait.className = 'wait';
  wait.setAttribute('role', 'status');
  wait.textContent = `Loading ${d.title}…`;
  frame = document.createElement('iframe');
  // Limits first, address last: the page must never load without them.
  frame.setAttribute('sandbox', d.sandbox);
  frame.setAttribute('allow', d.allow);
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.title = d.title;
  frame.addEventListener('load', () => { wait.remove(); frame?.focus(); }, { once: true });
  frame.src = d.src;
  $('view').append(wait, frame);
}

function closeFrame() {
  frame.remove();
  wait.remove();
  frame = undefined;
}

function stop() {
  closeFrame();
  $('tools').hidden = true;
  document.body.classList.remove('playing');
  for (const el of outside()) el.inert = false;
  if (document.fullscreenElement) document.exitFullscreen();
  play.focus();
}

// Everything the game covers, so Tab cannot land behind it.
function outside() {
  return [...document.body.children, ...document.querySelector('main').children].filter((el) => !el.contains(player));
}

// Not inside another site's frame: it could hide this page under its own button and collect votes.
if (ratingsOn && window.top === window.self) {
  const { slug } = document.body.dataset;
  const box = $('rate');
  const stars = [...box.querySelectorAll('input')];
  let given = mine(slug);
  const paint = () => { stars.forEach((i) => { i.checked = Number(i.value) === given; }); };
  paint();
  box.hidden = false;
  if (given) $('rate-note').textContent = `You gave it ${given} of 5.`;
  loadRatings().then((all) => { for (const el of document.querySelectorAll('[data-rating]')) showRating(el, all[el.dataset.rating]); });
  // Arrow keys move between the stars, so the vote is sent only after a short pause.
  let timer;
  box.addEventListener('change', (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const value = Number(e.target.value);
      $('rate-note').textContent = 'Saving…';
      try {
        const total = await rate(slug, value);
        given = value;
        showRating(document.querySelector(`.lead-rating[data-rating]`), total);
        $('rate-note').textContent = `Thanks. You gave it ${value} of 5.`;
      } catch (error) { $('rate-note').textContent = error.message; paint(); }
    }, 600);
  });
}
