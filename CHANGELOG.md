# Changelog

## 1.1.0

- `detail` in `submitScore` and in leaderboard entries: a short text about the run (the car, the character), shown in parentheses next to the score.
- Achievements can be called every frame: there is never more than one request per achievement on its way, progress reported meanwhile goes out once, as the highest value, and an achievement the platform refused isn't asked about again for a minute.
- With a test token, `player` is you instead of `null`, and `gameId` is set: they are read from the token when the variables are missing. An achievement is newly unlocked once per run, as on a station.
- An answer that isn't the platform's (a proxy, a login page) is a `bad_response`. It could reject `leaderboards()` and `achievements()`.
- An `onError` that throws can't break a call, an empty image isn't sent, and a screenshot has a minute to upload.
- `screenshotCanvas` in a browser that can't write the type asked for sends the picture as the PNG it is.
- `formatScore` is ten times faster.
- The README's browser recipe works: Chromium needs `--allow-file-access-from-files`. There is one for Electron too.

## 1.0.0

- First release: the environment, leaderboards, achievements, screenshots and `me`.
