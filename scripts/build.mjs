// Builds the static site into dist/. Every value from a listing goes through esc().
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { loadListings } from './lib/listings.mjs';
import { frameSettings, TAGS, CONTROLS, KINDS, PLAYERS, PERMISSIONS } from './lib/rules.mjs';
import { icon } from '../site/icons.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const site = JSON.parse(await readFile(path.join(root, 'config/site.json'), 'utf8'));
const basePath = new URL(site.url).pathname;
const repoUrl = `https://github.com/${site.repo}`;

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const paragraphs = (s) => s.split(/\n\s*\n/).map((p) => `<p>${esc(p.trim())}</p>`).join('');
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const cap = (s) => (s[0].toUpperCase() + s.slice(1)).replace(/\b3d\b/gi, '3D');
const playersText = { solo: 'One player', multiplayer: 'Multiplayer', both: 'One player or with friends' };

// Tags that say how a game is made or played are not genres.
const genreText = { card: 'Cards', word: 'Words', rhythm: 'Music', educational: 'Learning', sandbox: 'Sandbox' };
const genreName = (t) => genreText[t] ?? cap(t);
const isGenre = (t) => t !== '3d' && t !== 'multiplayer';

const all = await loadListings(root);
// Newest first. On the same day, games come before things to explore.
const games = all.filter((g) => g.status === 'live').sort((a, b) => b.added.localeCompare(a.added) || (b.kind === 'game') - (a.kind === 'game'));
const genres = TAGS.filter((t) => isGenre(t) && games.some((g) => g.tags.includes(t)));
const ratings = site.ratingsUrl ? new URL(site.ratingsUrl).origin : '';

await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, 'assets/covers'), { recursive: true });

const assetHash = {};
for (const f of ['styles.css', 'home.js', 'play.js', 'submit.js', 'ratings.js', 'genre.js']) {
  const body = await readFile(path.join(root, 'site', f));
  assetHash[f] = createHash('sha256').update(body).digest('hex').slice(0, 10);
  await writeFile(path.join(dist, 'assets', f), body);
}
const rules = await readFile(path.join(root, 'scripts/lib/rules.mjs'));
await writeFile(path.join(dist, 'assets/rules.js'), rules);
await cp(path.join(root, 'site/fonts'), path.join(dist, 'assets/fonts'), { recursive: true });
for (const f of ['icon.svg', 'badge.svg', 'share.jpg']) await cp(path.join(root, 'site', f), path.join(dist, f));

// Covers are re-encoded, so the bytes a contributor sent are never served.
for (const g of games) {
  const out = path.join(dist, 'assets/covers', g.slug);
  const src = () => sharp(g.coverPath, { limitInputPixels: 40e6 });
  const meta = await src().metadata();
  g.wide = Math.min(1920, meta.width);
  await Promise.all([
    src().resize(720, 405, { fit: 'cover' }).webp({ quality: 80 }).toFile(`${out}-720.webp`),
    src().resize({ width: g.wide, height: Math.round((g.wide * 9) / 16), fit: 'cover' }).webp({ quality: 82 }).toFile(`${out}.webp`),
    src().resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 82 }).toFile(`${out}-share.jpg`),
  ]);
}

function page({ title, description, to, pathName, body, script, share = 'share.jpg', shareAlt = 'Browser Games, a store of browser games', frame = "'none'", nav = '', index = true, bodyClass = '', data = '' }) {
  const url = new URL(pathName, site.url).href;
  const csp = `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src ${ratings || "'none'"}; frame-src ${frame}; base-uri 'none'; form-action 'none'`;
  const link = (href, text, key) => `<a href="${to}${href}"${nav === key ? ' aria-current="page"' : ''}>${text}</a>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="theme-color" content="#ffd426">
${index ? `<link rel="canonical" href="${esc(url)}">` : '<meta name="robots" content="noindex">'}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(new URL(share, site.url).href)}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(shareAlt)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${to}icon.svg" type="image/svg+xml">
<link rel="preload" href="${to}assets/fonts/gabarito-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${to}assets/styles.css?v=${assetHash['styles.css']}">
${script ? `<script type="module" src="${to}assets/${script}?v=${assetHash[script]}"></script>` : ''}
</head>
<body class="${bodyClass}"${data}${ratings ? ` data-ratings="${esc(ratings)}"` : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
<a class="logo" href="${to || './'}" aria-label="Browser Games, home"><svg viewBox="0 0 44 32" width="44" height="32" aria-hidden="true"><path d="M2 32V9a7 7 0 0 1 7-7h26a7 7 0 0 1 7 7v23Z" fill="#141414"/><path d="M17 10v14l12-7Z" fill="#ffd426"/></svg><span>Browser Games</span></a>
<nav aria-label="Main">${link('#games', 'Games', 'games')}${link('submit/', 'Add your game', 'submit')}${link('safety/', 'Safety', 'safety')}</nav>
</div></header>
<main id="main">
${body}
</main>
<footer><div class="wrap">
<p><strong>Browser Games</strong> is a free, open source store for browser games. Each game runs on its author's own site and belongs to its author.</p>
<nav aria-label="Footer"><a href="${to}submit/">Add your game</a><a href="${to}safety/">Safety</a><a href="${repoUrl}">Source on GitHub</a><a href="${repoUrl}/issues/new?template=report-game.yml">Report a game</a><a href="${to}games.json">Listings as JSON</a></nav>
</div></footer>
</body>
</html>
`;
}

async function put(rel, text) {
  const f = path.join(dist, rel);
  await mkdir(path.dirname(f), { recursive: true });
  await writeFile(f, text);
}

const coverImg = (g, to, { sizes, eager } = {}) =>
  `<img src="${to}assets/covers/${g.slug}-720.webp" srcset="${to}assets/covers/${g.slug}-720.webp 720w, ${to}assets/covers/${g.slug}.webp ${g.wide}w" sizes="${sizes}" width="720" height="405" alt="${esc(g.coverAlt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;

const facts = (g) => [g.players !== 'solo' ? 'Multiplayer' : '', g.phone ? 'Works on a phone' : 'Needs a computer'].filter(Boolean).join(' · ');

const card = (g, to) => `<li class="card" data-slug="${g.slug}" data-tags="${g.tags.join(' ')}" data-players="${g.players}" data-phone="${g.phone}" data-text="${esc([g.title, g.tagline, g.author.name, g.author.github, g.kind, ...g.tags, ...g.tags.map(genreName)].join(' ').toLowerCase())}">
<a href="${to}g/${g.slug}/">${coverImg(g, to, { sizes: '(max-width: 640px) 92vw, (max-width: 1000px) 46vw, 400px' })}
<h3>${esc(g.title)}</h3></a>
<p>${esc(g.tagline)}</p>
<p class="facts"><span class="rating" data-rating="${g.slug}"></span><span>${[...g.tags.filter(isGenre).slice(0, 1).map(genreName), facts(g)].join(' · ')}</span></p>
</li>`;

// Home
const order = [...(site.featured ?? []).map((s) => games.find((g) => g.slug === s)).filter(Boolean)];
for (const g of games) if (order.length < 5 && !order.includes(g)) order.push(g);
const featured = order.slice(0, 5);
await put('index.html', page({
  title: 'Browser Games: free games that open in a tab',
  description: `${games.length} free games and 3D worlds that open in a browser tab. No download and no account. Made a browser game? Add yours.`,
  to: '', pathName: '', script: 'home.js', nav: 'games',
  body: `<section class="hero"><div class="wrap">
<div class="intro"><h1>Games that open in a tab</h1><p>Free to play. No download, no account.</p></div>
<div class="show">
<div class="tabs" id="tabs" aria-label="Featured">${featured.map((g, n) => `<a href="g/${g.slug}/" id="tab-${n}"${n ? '' : ' class="on"'}>${esc(g.title)}</a>`).join('')}</div>
<div class="panels">${featured.map((g, n) => `<article class="panel" id="panel-${n}"${n ? ' hidden' : ''}>
${coverImg(g, '', { sizes: '(max-width: 1240px) 100vw, 1200px', eager: n === 0 })}
<div class="over"><div><h2>${esc(g.title)}</h2><p>${esc(g.tagline)}</p></div><a class="btn" href="g/${g.slug}/">${icon.play}<span>Play<span class="vh"> ${esc(g.title)}</span></span></a></div>
</article>`).join('')}</div>
</div>
</div></section>
<section class="shelf wrap" id="games">
<div class="bar"><h2>All games</h2>
<div class="find" id="find" hidden>
<label class="search">${icon.search}<span class="vh">Search games</span><input id="q" type="search" placeholder="Search" autocomplete="off" maxlength="60"></label>
<div class="chips" role="group" aria-label="Only show"><button type="button" data-need="multi" aria-pressed="false">Multiplayer</button><button type="button" data-need="phone" aria-pressed="false">Works on a phone</button></div>
<label class="sort" id="sort" hidden>Sort by <select id="order"><option value="new">Newest</option><option value="top">Top rated</option></select></label>
</div></div>
<div class="genres" id="genres" role="group" aria-label="Genre" hidden>${['all', ...genres].map((t, n) => `<button type="button" data-genre="${t}" aria-pressed="${n === 0}">${t === 'all' ? 'All' : genreName(t)} <span>${t === 'all' ? games.length : games.filter((g) => g.tags.includes(t)).length}</span></button>`).join('')}</div>
<p class="vh" id="count" role="status"></p>
<ul class="grid" id="grid">${games.map((g) => card(g, '')).join('\n')}</ul>
<p class="none" id="none" hidden>Nothing matches. <button type="button" id="clear">Show all games</button></p>
</section>
<section class="add"><div class="wrap">
<div><h2>Made a browser game? Add it here.</h2>
<p>Your game stays on your own site and you keep every right to it. The store holds a picture, a short text and a link.</p>
<p class="row"><a class="btn" href="submit/">Add your game</a><a class="plain" href="safety/">How players are kept safe</a></p></div>
<ol><li><strong>Fill in the form.</strong> Title, link, picture. The page checks it as you type.</li><li><strong>Send it on GitHub.</strong> You need a free GitHub account. A bot tests your link and tells you what to fix.</li><li><strong>A person looks at it.</strong> Once it is accepted, your game gets its own page here.</li></ol>
</div></section>`,
}));

// Game pages
for (const g of games) {
  const to = '../../';
  const url = new URL(g.url);
  const f = frameSettings(g);
  const shared = (o) => o.tags.filter((t) => isGenre(t) && g.tags.includes(t)).length;
  const more = games.filter((o) => o !== g).sort((a, b) => shared(b) - shared(a)).slice(0, 3);
  const own = `<a class="btn quiet" href="${esc(g.url)}" target="_blank" rel="noopener">${icon.out}<span>Open in its own tab</span></a>`;
  const report = `${repoUrl}/issues/new?${new URLSearchParams({ template: 'report-game.yml', game: g.slug })}`;
  const badge = `[![Play on Browser Games](${site.url}badge.svg)](${site.url}g/${g.slug}/)`;
  await put(`g/${g.slug}/index.html`, page({
    title: `${g.title}: play in your browser | Browser Games`,
    description: g.tagline, to, pathName: `g/${g.slug}/`, script: 'play.js', bodyClass: 'game', data: ` data-slug="${g.slug}"`,
    share: `assets/covers/${g.slug}-share.jpg`, shareAlt: g.coverAlt,
    frame: g.embed ? esc(url.origin) : "'none'",
    body: `<section class="stage"><div class="wrap">
<div class="player" id="player"${g.embed ? ` data-src="${esc(g.url)}" data-sandbox="${esc(f.sandbox)}" data-allow="${esc(f.allow)}" data-title="${esc(g.title)}"` : ''}>
<div class="chrome"><span class="name">${esc(g.title)}</span><span class="host">Runs on ${esc(url.hostname)}</span>
<span class="tools" id="tools" hidden><button type="button" id="again">${icon.again}<span>Restart</span></button><button type="button" id="full">${icon.full}<span>Full screen</span></button><a href="${esc(g.url)}" target="_blank" rel="noopener">${icon.out}<span>Own tab</span></a><button type="button" id="stop">${icon.close}<span>Close</span></button></span></div>
<div class="view" id="view">${coverImg(g, to, { sizes: '(max-width: 1240px) 100vw, 1200px', eager: true })}
${g.embed ? `<button class="btn big" id="play" type="button" hidden>${icon.play}<span>Play</span></button><noscript><a class="btn big" href="${esc(g.url)}">${icon.play}<span>Play</span></a></noscript>` : `<a class="btn big" href="${esc(g.url)}" target="_blank" rel="noopener">${icon.play}<span>Play in a new tab</span></a>`}
</div></div>
</div></section>
<section class="about wrap"><div class="words"><h1>${esc(g.title)}</h1><p class="lead">${esc(g.tagline)}</p><p class="rating lead-rating" data-rating="${g.slug}"></p>${paragraphs(g.description)}
<fieldset class="rate" id="rate" hidden><legend>Rate this game</legend><div class="stars">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="stars" value="${n}"><span aria-hidden="true">★</span><span class="vh">${n} ${n === 1 ? 'star' : 'stars'}</span></label>`).join('')}</div><p id="rate-note" role="status"></p></fieldset>
<p class="row">${own}</p></div>
<dl>
<div><dt>Made by</dt><dd><a href="https://github.com/${esc(g.author.github)}" rel="noopener ugc">${esc(g.author.name)}</a></dd></div>
<div><dt>Controls</dt><dd>${esc(cap(list(g.controls)))}</dd></div>
<div><dt>Players</dt><dd>${playersText[g.players]}</dd></div>
<div><dt>Phone</dt><dd>${g.phone ? 'Works on a phone' : 'Needs a computer'}</dd></div>
<div><dt>Genre</dt><dd>${g.tags.map((t) => (isGenre(t) ? `<a href="${to}genre/${t}/">${genreName(t)}</a>` : genreName(t))).join(', ')}</dd></div>
${g.source ? `<div><dt>Source</dt><dd><a href="${esc(g.source)}" rel="noopener ugc nofollow">Open source</a></dd></div>` : ''}
<div><dt>Problem?</dt><dd><a href="${esc(report)}">Report this game</a></dd></div>
</dl></section>
<section class="shelf wrap"><h2>More to play</h2><ul class="grid">${more.map((o) => card(o, to)).join('\n')}</ul></section>
<section class="wrap"><details class="mine"><summary>Is this your game? Get a badge for your README</summary><p><img src="${to}badge.svg" width="190" height="44" alt="Play on Browser Games"></p><pre><code>${esc(badge)}</code></pre><p>To change or remove the listing, see <a href="${repoUrl}/blob/main/CONTRIBUTING.md">the contributor guide</a>.</p></details></section>`,
  }));
}

// Genre pages
for (const t of genres) {
  const found = games.filter((g) => g.tags.includes(t));
  await put(`genre/${t}/index.html`, page({
    title: `${genreName(t)} games in your browser | Browser Games`, description: `Free ${genreName(t).toLowerCase()} games that open in a browser tab. No download and no account.`,
    to: '../../', pathName: `genre/${t}/`, script: 'genre.js',
    body: `<section class="head"><div class="wrap"><h1>${genreName(t)}</h1><p class="row">${genres.filter((o) => o !== t).map((o) => `<a href="../${o}/">${genreName(o)}</a>`).join('')}</p></div></section>
<section class="shelf wrap"><h2 class="vh">Games</h2><ul class="grid">${found.map((g) => card(g, '../../')).join('\n')}</ul></section>`,
  }));
}

// Submit
const field = (id, label, control, hint = '') => `<div class="field" data-field="${id}"><label for="${id}">${label}</label>${hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ''}${control}<p class="err" id="${id}-err"></p></div>`;
const input = (id, attrs = '') => `<input id="${id}" name="${id}" ${attrs} aria-describedby="${id}-err">`;
const checks = (id, label, items, hint = '') => `<fieldset class="field" data-field="${id}"><legend>${label}</legend>${hint ? `<p class="hint">${hint}</p>` : ''}<div class="opts">${items.map(([v, t]) => `<label><input type="checkbox" name="${id}" value="${v}"><span>${t}</span></label>`).join('')}</div><p class="err" id="${id}-err"></p></fieldset>`;
const radios = (id, label, items) => `<fieldset class="field" data-field="${id}"><legend>${label}</legend><div class="opts">${items.map(([v, t], n) => `<label><input type="radio" name="${id}" value="${v}"${n ? '' : ' checked'}><span>${t}</span></label>`).join('')}</div><p class="err" id="${id}-err"></p></fieldset>`;
const permText = { popups: 'Open links in a new tab', 'clipboard-write': 'Copy to the clipboard', gamepad: 'Read a gamepad', modals: 'Show alert or confirm boxes' };
const agentPrompt = `Add my browser game to the Browser Games store. Read ${`https://raw.githubusercontent.com/${site.repo}/main/AGENTS.md`} and follow it. Show me the listing and the picture before you open the pull request.`;
await put('submit/index.html', page({
  title: 'Add your game | Browser Games', description: 'List your game on Browser Games. It stays on your own site and you keep every right to it.',
  to: '../', pathName: 'submit/', script: 'submit.js', nav: 'submit',
  data: ` data-repo="${esc(site.repo)}" data-site="${esc(site.url)}" data-taken="${esc(all.map((g) => g.slug).join(' '))}" data-trusted="${esc(site.trustedSameOrigin.join(' '))}"`,
  body: `<section class="head"><div class="wrap"><h1>Add your game</h1><p>Your game stays on your own site. It needs a public https link, and it must be playable without an install or an account.</p></div></section>
<div class="wrap submit"><form id="form" novalidate>
<noscript><p class="note">This form needs JavaScript. You can also <a href="${repoUrl}/issues/new?template=submit-game.yml">fill it in on GitHub</a>.</p></noscript>
${field('title', 'Title', input('title', 'maxlength="40" autocomplete="off" required'))}
${field('url', 'Link to the game', input('url', 'type="url" inputmode="url" placeholder="https://" autocomplete="off" required'), 'The page where the game itself starts.')}
${field('tagline', 'One line about it', input('tagline', 'maxlength="90" autocomplete="off" required'), 'What does the player do?')}
${field('description', 'Description', '<textarea id="description" name="description" rows="6" maxlength="700" required aria-describedby="description-err"></textarea>', 'Plain text, 40 to 700 characters.')}
${radios('kind', 'What is it?', [['game', 'A game'], ['explore', 'Something to explore, with no goals']])}
${checks('tags', 'Genre', TAGS.map((t) => [t, genreName(t)]), 'Pick one to four.')}
${checks('controls', 'Controls', CONTROLS.map((t) => [t, cap(t)]))}
${radios('players', 'Players', PLAYERS.map((p) => [p, playersText[p]]))}
${radios('phone', 'Does it work on a phone?', [['false', 'No'], ['true', 'Yes']])}
${field('cover', 'Picture', '<input id="cover" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="cover-err">', 'A real picture from the game, 16:9, at least 960 × 540, up to 3 MB. It stays on your computer for now: you add it again on GitHub in the last step.')}
${field('coverAlt', 'Describe the picture', input('coverAlt', 'maxlength="140" autocomplete="off" required'), 'For people who cannot see it.')}
${field('source', 'Source code', input('source', 'type="url" inputmode="url" placeholder="https://" autocomplete="off"'), 'Optional.')}
${field('authorName', 'Your name', input('authorName', 'maxlength="40" autocomplete="name" required'), 'Shown on the game page.')}
<details><summary>Does the game need anything extra?</summary>
${checks('permissions', 'Permissions', PERMISSIONS.map((p) => [p, permText[p] ?? p]), 'Games run in a locked frame. Tick only what yours uses.')}
${radios('embed', 'Can it run inside the store page?', [['true', 'Yes'], ['false', 'No, open it in a new tab']])}
</details>
<div class="send"><button class="btn" type="submit">Continue on GitHub</button><p id="status" role="status"></p></div>
<div id="next" class="note" hidden><p><strong>Two things left on GitHub:</strong> drag your picture into the Picture box, then tick the boxes and send. <a id="again" target="_blank" rel="noopener">Open the GitHub page again</a></p></div>
</form>
<aside><h2>How it will look</h2><div class="card preview" id="preview"><img id="p-img" alt="" hidden><div class="blank" id="p-blank">Your picture</div><h3 id="p-title">Your title</h3><p id="p-tag">One line about it</p><p class="facts" id="p-facts"></p></div>
<h2>Using a coding agent?</h2><p>Paste this into Claude Code, Codex or Cursor, in your game's folder.</p><pre><code id="prompt">${esc(agentPrompt)}</code></pre><button type="button" class="btn quiet" id="copy">Copy</button>
<h2>Know Git?</h2><p>Send a pull request with two files. The <a href="${repoUrl}/blob/main/CONTRIBUTING.md">contributor guide</a> has the details.</p></aside></div>`,
}));

// Safety
await put('safety/index.html', page({
  title: 'Safety | Browser Games', description: 'How Browser Games limits what a listed game can do, what it cannot stop, and how to report a problem.',
  to: '../', pathName: 'safety/', nav: 'safety',
  body: `<section class="head"><div class="wrap"><h1>Safety</h1><p>What the store does to limit a listed game, and what it cannot stop.</p></div></section>
<div class="wrap prose">
<h2>What a game cannot do here</h2>
<ul><li><strong>Run code in the store.</strong> Games stay on their authors' sites. The store never copies or runs their code.</li>
<li><strong>Use your camera, microphone, location or payments.</strong> The frame around a game switches these off.</li>
<li><strong>Send this page somewhere else, or start a download.</strong> The browser blocks both from inside the frame.</li>
<li><strong>Send its own frame to another site.</strong> Each game page only opens the site that was reviewed.</li></ul>
<p>These limits do not hold for the store owner's own games on ${esc(new URL(site.url).hostname)}. They share a web address with the store, so the browser treats them as one site. No one else's game can be listed from that address.</p>
<h2>What to know before you play</h2>
<ul><li><strong>Games can change after review.</strong> Authors update their own sites. A daily check finds broken links and moved sites, but it cannot judge new content.</li>
<li><strong>A game can still show you anything,</strong> including content from other sites, and it can fill your whole screen or put text on your clipboard after you click in it. No game here needs a password, a card number or a wallet. If one asks, close it and report it.</li>
<li><strong>“Own tab” leaves the store.</strong> There the game runs like any other website, without the frame's limits.</li>
<li><strong>The game's site sees your visit,</strong> as any website does. The store itself has no accounts, no cookies and no tracking.</li>${ratings ? '\n<li><strong>Ratings are anonymous.</strong> When you rate a game, the store saves your stars, the day and scrambled codes made from a random number in your browser and from your network address. They limit repeat votes. The address itself is not saved.</li>' : ''}</ul>
<h2>How a game gets in</h2>
<p>Every listing is a public change on GitHub. Automatic checks test the link and the picture, then a person looks at the game and accepts it.</p>
<h2>Report a problem</h2>
<p>If a game is unsafe, broken or not the author's own work, <a href="${repoUrl}/issues/new?template=report-game.yml">report it on GitHub</a>. For a security hole in the store, use the <a href="${repoUrl}/security/advisories/new">private report form</a>. A bad game is taken off the store by changing one word in its listing.</p>
</div>`,
}));

await put('404.html', page({ title: 'Page not found | Browser Games', description: 'This page does not exist.', to: basePath, pathName: '404.html', index: false,
  body: `<section class="head"><div class="wrap"><h1>This page does not exist</h1><p>The game may have moved or been taken down. <a href="${basePath}">See all games</a></p></div></section>` }));

await put('games.json', JSON.stringify({ name: site.name, url: site.url, games: games.map(({ dir, coverPath, wide, status, ...g }) => ({ ...g, page: `${site.url}g/${g.slug}/`, cover: `${site.url}assets/covers/${g.slug}.webp` })) }, null, 2));
await put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['', 'submit/', 'safety/', ...genres.map((t) => `genre/${t}/`), ...games.map((g) => `g/${g.slug}/`)].map((p) => `<url><loc>${esc(site.url + p)}</loc></url>`).join('')}</urlset>\n`);
await put('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site.url}sitemap.xml\n`);
await put('.nojekyll', '');
console.log(`Built ${games.length} games into dist/`);
