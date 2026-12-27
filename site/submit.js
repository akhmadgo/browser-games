// Checks a listing as it is typed, then opens a filled-in GitHub issue. Nothing is sent from this page.
import { validateListing, slugify, LIMITS } from './rules.js';
const $ = (id) => document.getElementById(id);
const form = $('form');
const cfg = document.body.dataset;
const taken = cfg.taken.split(' ');
const trusted = cfg.trusted.split(' ');
const touched = new Set();
let cover = { problem: 'Choose a picture from the game.' };

const all = (name) => [...form.querySelectorAll(`[name="${name}"]:checked`)].map((i) => i.value);
const text = (name) => $(name).value.trim().replace(/\r/g, '');

function listing() {
  const d = new Date();
  const g = {
    title: text('title'), tagline: text('tagline'), description: text('description').replace(/\n{3,}/g, '\n\n'),
    url: text('url').split('#')[0], author: { name: text('authorName'), github: 'your-github-name' },
    kind: all('kind')[0], tags: all('tags'), controls: all('controls'), players: all('players')[0],
    phone: all('phone')[0] === 'true', embed: all('embed')[0] === 'true', permissions: all('permissions'),
    coverAlt: text('coverAlt'), added: d.toISOString().slice(0, 10), status: 'live',
  };
  if (g.controls.includes('gamepad') && !g.permissions.includes('gamepad')) g.permissions.push('gamepad');
  if (text('source')) g.source = text('source');
  // Browsers show bare domains without the last slash; the listing wants the full form.
  try { const u = new URL(g.url); if (u.href === `${g.url}/`) g.url = u.href; } catch { /* reported below */ }
  return g;
}

const fieldOf = { 'author.name': 'authorName' };
function problems() {
  const g = listing();
  const slug = slugify(g.title);
  const out = new Map();
  for (const p of validateListing(g, { slug, siteUrl: cfg.site, trustedSameOrigin: trusted })) {
    const f = fieldOf[p.field] ?? p.field;
    if (!out.has(f)) out.set(f, p.message);
  }
  if (out.has('slug')) { if (!out.has('title')) out.set('title', 'Use a title with at least two letters or digits from a to z.'); out.delete('slug'); }
  if (g.title && taken.includes(slug)) out.set('title', 'A game with this title is already in the store.');
  if (cover.problem) out.set('cover', cover.problem);
  return out;
}

function show(everything = false) {
  const found = problems();
  for (const box of form.querySelectorAll('[data-field]')) {
    const id = box.dataset.field;
    const message = everything || touched.has(id) ? found.get(id) ?? '' : '';
    box.classList.toggle('bad', !!message);
    $(`${id}-err`).textContent = message;
    const input = $(id);
    if (input) input.setAttribute('aria-invalid', !!message);
  }
  const g = listing();
  $('p-title').textContent = g.title || 'Your title';
  $('p-tag').textContent = g.tagline || 'One line about it';
  $('p-facts').textContent = [g.players !== 'solo' ? 'Multiplayer' : '', g.phone ? 'Works on a phone' : 'Needs a computer'].filter(Boolean).join(' · ');
  return found;
}

form.addEventListener('input', () => { $('status').textContent = ''; show(); });
form.addEventListener('change', (e) => { const f = e.target.closest('[data-field]'); if (f) touched.add(f.dataset.field); show(); });

$('cover').addEventListener('change', async () => {
  const file = $('cover').files[0];
  const img = $('p-img');
  if (img.src) URL.revokeObjectURL(img.src);
  img.hidden = true;
  $('p-blank').hidden = false;
  cover = { problem: 'Choose a picture from the game.' };
  if (file) {
    const L = LIMITS.cover;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) cover.problem = 'Use a PNG, JPEG or WebP picture.';
    else if (file.size > L.maxBytes) cover.problem = `This picture is ${(file.size / 1048576).toFixed(1)} MB. Keep it under 3 MB.`;
    else {
      img.src = URL.createObjectURL(file);
      try {
        await img.decode();
        const { naturalWidth: w, naturalHeight: h } = img;
        img.hidden = false;
        $('p-blank').hidden = true;
        cover.problem = w < L.minWidth || h < L.minHeight ? `This picture is ${w} × ${h}. It needs to be at least ${L.minWidth} × ${L.minHeight}.`
          : Math.abs(w / h / L.ratio - 1) > L.ratioTolerance ? `This picture is ${w} × ${h}. Crop it to 16:9, for example 1280 × 720.` : '';
      } catch { cover.problem = 'This file does not open as a picture.'; }
    }
  }
  show();
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const found = show(true);
  if (found.size) {
    const first = [...form.querySelectorAll('[data-field]')].find((b) => found.has(b.dataset.field));
    $('status').textContent = found.size === 1 ? 'One field needs a fix.' : `${found.size} fields need a fix.`;
    if (first) {
      first.closest('details')?.setAttribute('open', '');
      (first.querySelector('input,textarea')).focus();
    }
    return;
  }
  const g = listing();
  const q = new URLSearchParams({
    template: 'submit-game.yml', title: `Add ${g.title}`, 'game-title': g.title, tagline: g.tagline, description: g.description,
    url: g.url, source: g.source ?? '', author: g.author.name, kind: g.kind, tags: g.tags.join(', '), controls: g.controls.join(', '),
    players: g.players, phone: g.phone ? 'yes' : 'no', embed: g.embed ? 'yes' : 'no', permissions: g.permissions.join(', ') || 'none', 'cover-alt': g.coverAlt,
  });
  const link = `https://github.com/${cfg.repo}/issues/new?${q}`;
  $('again').href = link;
  $('next').hidden = false;
  $('status').textContent = '';
  window.open(link, '_blank', 'noopener');
});

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('prompt').textContent); $('copy').textContent = 'Copied'; }
  catch { getSelection().selectAllChildren($('prompt')); $('copy').textContent = 'Selected. Copy it now'; }
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 2500);
});
show();
