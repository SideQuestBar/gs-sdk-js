# SideQuest game SDK for JavaScript and TypeScript

Leaderboards, achievements, screenshots and the signed-in player for games on [SideQuest](https://side-quest.bar) game stations, from Bun, Node, Electron, NW.js, Deno or a browser.

- **No dependencies**, one typed ES module, about 3 kB minified and gzipped.
- **Never throws.** Every call resolves to a result with `ok`. A failed request can't crash your game, not even one you didn't `await`.
- **Runs anywhere.** Away from a station there is no token: every call answers `unavailable` at once, without a request.
- **Sends as little as it can.** Call it every frame if that is simplest: an achievement that is already unlocked, or progress that didn't grow, is answered from memory, and there is never more than one request per achievement on its way. Requests are retried when the network blinks.

The API behind it is described in the developer guide on the SideQuest Stations website (**Developer → Guide → Leaderboards, achievements and the game API**).

## Install

```bash
bun add @sidequestbar/gs-sdk        # or: npm install @sidequestbar/gs-sdk
```

Straight from GitHub, with no registry:

```bash
bun add github:SideQuestBar/gs-sdk-js
```

Without a bundler, copy [`dist/index.js`](dist/index.js) next to your game as `sidequest.js` and import it:

```html
<script type="module">
  import { sidequest } from './sidequest.js';
</script>
```

It needs `fetch`: Bun, Node 18 or later, Deno, or any current browser. It is an ES module: from CommonJS code, load it with `await import('@sidequestbar/gs-sdk')`.

## Quick start

```ts
import { sidequest } from '@sidequestbar/gs-sdk';

if (sidequest.player) console.log(`Welcome, ${sidequest.player.name}!`);

// At the end of a run: the leaderboard of the launch option the player picked.
const result = await sidequest.submitScore(12345);
if (result.ok && result.data.improved.includes('day'))
  console.log(`New best today! #${result.data.rank.day}`);

// Whenever the condition is met. Sent once, then answered from memory.
sidequest.unlockAchievement('9d2f8a44-1c0b-4f0e-8a67-3f1d2c4b5e66');
sidequest.setAchievementProgress('5f0c5b0e-6f3a-4a52-9d53-0b9e5f1b7a11', coins);
```

`sidequest` is a client made from the environment the first time you use it. To configure one yourself:

```ts
import { SideQuest } from '@sidequestbar/gs-sdk';

const sq = new SideQuest({
  timeoutMs: 5000,
  onError: (error) => console.warn(`SideQuest: ${error.code}: ${error.message}`),
});
```

## What the station tells your game

Read from the `SIDEQUEST_*` environment variables the launcher sets:

| Property           |                                                                     |
| ------------------ | ------------------------------------------------------------------- |
| `sq.available`     | `true` when there is a token. `false` on your own PC without one.   |
| `sq.player`        | `{ id, name }` of the signed-in player, `null` for a guest.         |
| `sq.playerName`    | Their name, or `null`.                                              |
| `sq.gameId`        | Your game's id (the package folder name).                           |
| `sq.launchOption`  | The launch option the player picked: `1`, `2`, …                    |
| `sq.leaderboardId` | The leaderboard that launch option shows, or `null`.                |

The player and the game's id are also in the token, so they are there when it is the only thing that is set.

A guest still gets a token: leaderboards and achievements can be read, but scores and unlocks answer `no_player`.

## Results and errors

```ts
const result = await sq.submitScore(900);
if (result.ok) {
  result.data.rank; // { day: 1, month: 3, all: 12 }
} else {
  result.error.code; // 'score_refused', 'no_player', 'network', …
  result.error.status; // the HTTP status, 0 when no answer came
  result.error.message;
}
```

Prefer exceptions? `unwrap(result)` returns the data or throws the `SideQuestError`.

| `error.code`                                                       |                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------ |
| `unavailable`                                                      | No token: the game wasn't started by a station.              |
| `network`, `timeout`                                               | No answer, after the retries.                                |
| `bad_response`                                                     | An answer that isn't the platform's: a proxy, a login page.  |
| `no_leaderboard`                                                   | No id given, and the launch option has no leaderboard.       |
| `no_player`                                                        | A guest: nobody is signed in on the station.                 |
| `player_session_ended`                                             | The player signed out while the game was running.            |
| `score_refused`                                                    | Outside the leaderboard's accepted range, or not a number.   |
| `not_found`                                                        | No leaderboard or achievement with that id in your game.     |
| `period_not_enabled`, `bad_period_key`, `no_goal`, `bad_request`   | The request doesn't fit the leaderboard or achievement.      |
| `not_an_image`, `too_large`, `rate_limited`                        | Screenshots: not PNG/JPEG/WebP, over 16 MiB, over 10 a minute. |
| `storage_full`                                                     | Screenshots: no room for it on the platform right now.       |
| `token_missing`, `token_invalid`, `token_expired`, `token_revoked` | The token isn't accepted.                                    |
| `http_502` and the like                                            | An error without a code of its own, by its HTTP status.      |

None of them should stop the game: log it and play on.

## API

### `sq.submitScore(score, { leaderboard?, detail?, metadata? })`

Submits a score for the signed-in player. Only their best per ranking is kept, so send every score. `leaderboard` defaults to `sq.leaderboardId`; `detail` is a short text about the run (the car, the character) that players see in parentheses next to the score, cut to 64 characters; `metadata` is any JSON up to 1 KiB that you want back with the score. A time is sent in **milliseconds**.

Resolves to `{ stored, score, improved, best, rank }`: `improved` lists the rankings (`day`, `month`, `year`, `all`) where this is the player's new best; `best` and `rank` give their best and its place in each.

### `sq.leaderboard({ leaderboard?, period?, key?, limit?, offset? })`

One page of a leaderboard: `{ leaderboard, period, periodKey, total, entries, me }`. `me` is the player's own entry wherever it ranks, or `null`. `key` asks for an earlier day, month or year (`2026-12-16`, `2026-11`, `2025`).

```ts
const page = await sq.leaderboard({ period: 'all', limit: 5 });
if (page.ok)
  for (const entry of page.data.entries)
    console.log(entry.rank, entry.name, formatScore(entry.score, page.data.leaderboard));
```

`formatScore(score, leaderboard)` formats a score the way SideQuest shows it: `12,345 pts`, `1:02.345`.

### `sq.leaderboards()`

Every leaderboard of your game.

### `sq.unlockAchievement(id, { notify? })`

Unlocks an achievement. Resolves to `{ stored, unlocked, newlyUnlocked, unlockedAt, progress, goal }`; `newlyUnlocked` is `true` for one call only, however often you make it. The station shows "Achievement unlocked" over the game; pass `notify: false` if your game shows its own.

An achievement the platform refused (`not_found`, `no_player`…) isn't asked about again for a minute: until then, the call answers with the same error.

### `sq.setAchievementProgress(id, progress, { notify? })`

For achievements with a goal: the **total so far**, not the increase. Reaching the goal unlocks it.

### `sq.achievements()`

Every achievement of your game with the player's `unlocked`, `unlockedAt` and `progress`, and the URL of its `icon`.

### `sq.uploadScreenshot(image, { contentType? })`

Saves a PNG, JPEG or WebP (a `Blob`, an `ArrayBuffer` or a typed array, up to 16 MiB) to the player's gallery, like a screenshot taken with the controller's Share button. At most 10 a minute per player.

### `sq.screenshotCanvas(canvas, { type?, quality? })`

Captures a `<canvas>` or an `OffscreenCanvas` (JPEG at 0.9 by default) and uploads it. A WebGL canvas must be captured in the frame it was drawn, right after rendering, unless its context was created with `preserveDrawingBuffer: true`:

```ts
renderer.render(scene, camera);
sq.screenshotCanvas(renderer.domElement);
```

### `sq.me()`

What the platform knows about the token: the game, the player, `testMode`, when it expires. Handy to check your setup.

## Browser games

A station starts Linux programs, not web pages, so a browser game ships with something that shows it, such as [Electron](https://www.electronjs.org) or NW.js. A page can't read environment variables: pass them in its URL, after the `#` (which is never sent to a server). The SDK finds them there by itself.

```js
// Electron's main process
const variables = Object.entries(process.env).filter(([name]) => name.startsWith('SIDEQUEST_'));
window.loadFile('index.html', { hash: new URLSearchParams(variables).toString() });
```

A script that starts a browser does the same. Chromium only loads JavaScript modules from files with `--allow-file-access-from-files`:

```bash
#!/bin/sh
exec chromium --kiosk --allow-file-access-from-files "file://$PWD/index.html#sidequest_api_url=$SIDEQUEST_API_URL&sidequest_token=$SIDEQUEST_TOKEN&sidequest_launch_option=$SIDEQUEST_LAUNCH_OPTION&sidequest_leaderboard=$SIDEQUEST_LEADERBOARD"
```

The API accepts requests from any origin.

## Test on your own machine

On your listing's **Leaderboards** or **Achievements** tab, **Create a test token** and set the variables it shows in the shell you start your game from:

```bash
export SIDEQUEST_API_URL=https://gs.side-quest.bar/api/game/v1
export SIDEQUEST_TOKEN=eyJhbGciOi…
export SIDEQUEST_LEADERBOARD=b3177276-dd67-406d-aa14-94e7e814ed2a
bun run game.ts
```

`SIDEQUEST_LEADERBOARD` is yours to add: on a station it is the leaderboard of the launch option, the one `submitScore` uses when you don't name another. Copy its id from the Leaderboards tab.

A test token acts as you and works like a station's, except that nothing it sends is stored: results come back with `stored: false`, and an achievement can be unlocked again the next time the game starts.

## Develop

```bash
bun install
bun test          # against a mock of the API
bun run build     # dist/
```

To release, set the version in `package.json`, add it to `CHANGELOG.md`, and push a tag: `git tag -a v1.2.0 -m v1.2.0 && git push --follow-tags`. GitHub Actions tests the package and publishes it to npm.

## License

MIT
