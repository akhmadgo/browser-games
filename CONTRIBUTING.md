# Add a game

You host the game on your own site. The store keeps a listing: a small JSON file and a cover image. Your code is never copied here.

## Three ways to add a game

1. **Use the form.** Fill in <https://akhmadgo.github.io/browser-games/submit/>. It checks each field and opens a filled-in issue on GitHub, where you add the cover. A bot comments on the issue with anything that needs a change. Edit the issue to fix it.
2. **Open a pull request.** Add two files, `games/<slug>/game.json` and `games/<slug>/cover.jpg` (or `.png` or `.webp`). Copy an existing listing to start. Run `npm ci` and `npm run check` before you push.
3. **Ask a coding agent.** Tell it: "Read AGENTS.md in github.com/akhmadgo/browser-games and add my game." [AGENTS.md](AGENTS.md) has the steps.

## What gets accepted

- It works in a browser with no install and no sign-in wall. An optional account is fine.
- You made it, or you have the rights to publish it. This includes the art, music and names in it.
- The title, text and cover show what the game is.
- No adult content.
- No gambling for money.
- No crypto mining.
- No collecting of passwords.
- No malware.
- No hidden trackers. If the game collects data, it says so where the player can see it.

A paused or removed game can come back when the problem is fixed.

## Listing reference

The folder name is the slug: 2 to 40 lower case letters, digits and single dashes, for example `moon-hopper`. Unknown fields are errors. All text is plain text with no HTML, `<`, `>` or hidden characters.

| Field | Value |
| --- | --- |
| `title` | 2 to 40 characters |
| `tagline` | One line, 10 to 90 characters. Say what the player does |
| `description` | 40 to 700 characters. Put an empty line (`\n\n`) between paragraphs |
| `url` | The https address of the game. No port, `#`, IP address or user name. Use the final address, not one that redirects to another site |
| `source` | Optional. An https link to the source code |
| `author` | `{ "name": "...", "github": "..." }`. The name has 1 to 40 characters. `github` is your user name without `@` |
| `kind` | `game`, or `explore` for an interactive 3D thing without goals |
| `tags` | 1 to 4 of `racing`, `action`, `puzzle`, `platformer`, `strategy`, `simulation`, `adventure`, `arcade`, `sports`, `card`, `word`, `rhythm`, `educational`, `sandbox`, `space`, `story`, `3d`, `multiplayer` |
| `controls` | 1 or more of `keyboard`, `mouse`, `touch`, `gamepad` |
| `players` | `solo`, `multiplayer` or `both` |
| `phone` | `true` if it works on a phone |
| `embed` | `true` to run inside the store page. `false` opens the game in its own tab |
| `permissions` | What the game needs from `popups`, `clipboard-write`, `gamepad`, `modals`. Use `[]` for none. A game with `gamepad` controls needs `gamepad` here |
| `coverAlt` | What the cover shows, for people who cannot see it. 10 to 140 characters |
| `added` | The day you add it, as `YYYY-MM-DD` |
| `status` | `live`, or `paused` to take the game off the store |

The cover is a real screenshot of the game: JPEG, PNG or WebP, not animated, 16:9, at least 960x540 and at most 3 MB. 1280x720 works well.

`$schema` is an unknown field too, so do not add it to the file. To get hints in your editor, map `games/*/game.json` to `schema/game.schema.json` in its settings.

### When to set `embed` to `false`

- Your site sends `X-Frame-Options`, or a `Content-Security-Policy` with `frame-ancestors` that leaves out `https://akhmadgo.github.io`.
- The game needs `SharedArrayBuffer`, as some Unity and Godot exports with threads do.
- The game needs the camera, microphone, location, downloads or anything else that is not under `permissions`.

### Links to other sites

A plain link opens inside the frame, and most sites refuse to be shown there, so the player sees an empty page. Give links to other sites `target="_blank"` and list `popups` under `permissions`.

## Check your listing

```sh
npm ci
npm run check
npm run check:online   # also opens each game
npm start              # shows the store on your computer
```

## How review works

Automatic checks look at the files and open the address. Then a person plays the game, compares it with the listing, and merges it or says what to change. There is no promised time. A game can be turned down when it does not fit the rules above.

For a form submission, a maintainer adds the `accepted` label. A bot then opens a pull request with the listing and cover, and a person reviews and merges that. To rebuild it after an edit, the maintainer removes the label and adds it again.

### For maintainers

1. Open the issue and play the game at its address.
2. Add the `accepted` label. The bot opens a pull request.
3. In the pull request, look at the listing and the cover, then press **Approve workflows to run**.
4. When `check` is green, merge. The game is in the store about a minute later.

## Change or remove a listing

- **Change it:** open a pull request that edits the files in your folder. Use the GitHub account in `author.github`, so that the reviewer can see it is you.
- **Pause it:** set `status` to `paused`.
- **Remove it:** open a pull request that deletes the folder.
- **No pull request:** use the [report form](https://github.com/akhmadgo/browser-games/issues/new?template=report-game.yml) and say what you want.

New versions of your game need no change here. The store opens whatever is at your address.

## Change the store itself

Open a pull request with one change in it, and run `npm test` and `npm run build` first. Keep listings and code in separate pull requests.
