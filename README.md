<h1><a href="https://akhmadgo.github.io/browser-games/"><img src="site/share.jpg" alt="Browser Games. Games that open in a tab" width="100%"></a></h1>

A free, open source store for games that run in a browser tab. No download and no account for players, no fees and no upload for authors.

**[Open the store](https://akhmadgo.github.io/browser-games/)** · **[Add your game](https://akhmadgo.github.io/browser-games/submit/)** · [How players are kept safe](https://akhmadgo.github.io/browser-games/safety/)

## Add your game

Your game stays on your own site (GitHub Pages, Cloudflare Pages, Netlify, your own domain) and you keep every right to it. The store holds a picture, a short text and a link.

| Way | Good for |
|---|---|
| [Fill in the form](https://akhmadgo.github.io/browser-games/submit/) | Everyone. It checks your answers and opens a filled-in GitHub issue. |
| [Open a pull request](CONTRIBUTING.md) | People who know Git. Two files: `game.json` and a cover picture. |
| Ask your coding agent | Paste: *Add my browser game to the Browser Games store. Read https://raw.githubusercontent.com/akhmadgo/browser-games/main/AGENTS.md and follow it.* |

Automatic checks test the link, the text and the picture. Then a person looks at the game before it goes live.

## How it works

```
games/<name>/game.json + cover   the listing, the only thing contributors change
scripts/                         checks, form intake, daily link test, site builder
site/                            styles, scripts, fonts
ratings/                         star ratings: a small Cloudflare Worker, optional
.github/workflows/               runs the checks and publishes to GitHub Pages
```

The store is a set of static pages with no accounts and no tracking. Game code never enters this repository: each game runs from its author's site inside a sandboxed frame. [SECURITY.md](SECURITY.md) says what that stops and what it does not.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/akhmadgo/browser-games.git
cd browser-games
npm ci --ignore-scripts
npm start        # builds the site and serves it on http://localhost:4173/browser-games/
npm test         # tests
npm run check    # checks every listing
```

The listings are also published as [games.json](https://akhmadgo.github.io/browser-games/games.json) for anyone to use.

## Turn on ratings

Ratings need a free Cloudflare account. Until this is done, the store shows no stars.

```sh
node ratings/setup.mjs
```

The script opens Cloudflare's sign-in page, then makes the database, the Worker and a random key that goes straight to Cloudflare. Then commit the two files it changes, `config/site.json` and `ratings/wrangler.json`. Neither holds a secret.

## Licence

The store's code is under the [MIT licence](LICENSE). Games, their names and their pictures belong to their authors. The fonts, Gabarito and Figtree, are under the [SIL Open Font License](site/fonts/OFL.txt).
