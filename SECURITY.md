# Security

## Report a problem

- **In private:** use [GitHub private vulnerability reporting](https://github.com/akhmadgo/browser-games/security/advisories/new). Use this for a hole in the store, or for a listed game that steals data or attacks players.
- **In public:** use the [report form](https://github.com/akhmadgo/browser-games/issues/new?template=report-game.yml) for a game that is broken, misleading or against the content rules.

## How the store works

The store is a set of static pages. It has no accounts, cookies or analytics, and the repository holds no secrets. Games run on their authors' sites, in a sandboxed frame or in their own tab. The store never holds or runs code from other authors on its own origin.

## What the sandbox stops

A game in the frame cannot:

- read or change the store page around it, because it is on another origin
- send the store tab to another address
- start a download
- use the camera, microphone, location, payments, USB, Bluetooth or the content of the clipboard
- open new windows or dialogs, unless its listing asks for this and a reviewer accepted it

## What the sandbox does not stop

- **A game can change after review.** The review looks at the game on one day. Its author, or someone who takes over the site, can publish something else later.
- **A game can show anything inside its frame.** That includes misleading text, a fake sign-in box, or a page from another site in a frame of its own. After a click it can also fill the whole screen, so the bar with its address is hidden. Never type a password into a game here.
- **A game talks to its own site and to others.** Its author can see your IP address and anything you type or do in the game. It can keep data in your browser for its own site.
- **A game can put text on your clipboard after a click.** The `clipboard-write` permission covers only the modern way to do this. Do not paste something from a game into a terminal.
- **A game can use a lot of processor time or battery** while it is open.
- **A game that opens in its own tab, or opens a new window, is a normal web page.** The sandbox does not cover it.
- **Games made by the store owner share the origin of the store** (`akhmadgo.github.io`). The sandbox does not separate them from the store, so they are trusted code. `config/site.json` names them, and the checks refuse that origin for every other listing.

## Ratings

Ratings are optional and live in a small Cloudflare Worker in [ratings/](ratings/). It accepts votes only from the store's origin and only for listed games. The stars do not appear when another site shows the store in a frame.

For each vote it saves the game, the stars, the day, how often the vote was changed, a random number for the request, and three keyed hashes: of a random id from the browser, of the network address, and of the wider network block. The hashes are different for every game. A separate counter keeps one more hash of the network address for that day, to limit new votes, and is deleted within about two days. The address itself is never saved, and the Worker's logs are off. The key is made at setup and exists only as a Cloudflare secret.

Votes from one network count as one voice in the average, and limits apply to each network, block and day. They are part of the write itself, so parallel requests cannot pass them. Someone with many unrelated addresses can still add false votes. If that happens, group the votes by `block` to find and delete them, then rebuild `totals`.

## What the checks do

Listings are data. The checks refuse unknown fields, hidden characters, HTML, links in place of files, images that are not images, and addresses that are not public https sites. When a check opens an address, it refuses private networks at every redirect and connects only to the address that it checked.

Issue text and pull requests are untrusted. Pull requests from forks run with a read-only token and no secrets, and the scripts from `main` check their listings. A pull request that changes a workflow can change its own check, so the maintainer reads every change outside `games/` and does not rely on a green result.

A daily job opens every live game and opens an issue when one stops working. It checks that the page loads and can be framed. It does not look for harmful changes.

## How a game is paused

A maintainer sets `"status": "paused"` in its `game.json` and merges the change. The next deploy takes it off the store. Someone who has the page open already can keep playing until they close it. A game that breaks the rules on purpose is removed.
