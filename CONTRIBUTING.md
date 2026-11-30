# Contributing

Thanks for helping improve Xtream Player for Samsung TV. Bug reports, fixes and features are welcome.

## Before you start

- **Never post your IPTV login.** Don't include your server URL, username, password or M3U link in
  issues, pull requests, screenshots, logs or test files. The simulator's fake provider
  (`demo` / `demo`) covers testing.
- **No streams or accounts.** This is a player only. Contributions that add, link to or ask for
  channels, playlists or provider accounts will be closed.
- For bigger changes, open an issue first so we can agree on the approach.

## Set up

Requires Node.js 18+ and ffmpeg (`brew install node ffmpeg` on a Mac).

```bash
npm install
npm run media                     # test videos for the fake provider (once)
npm run dev                       # simulator at http://localhost:8080
npx playwright install chromium   # once, for the automated test
```

See the README for remote-control keys, using a real provider in the simulator, and installing on a TV.

## Making changes

- App code lives in `src/` (ES modules). `app/` is what gets installed on the TV; `app/js/app.js` is
  built from `src/`. Run `npm run build` and commit the rebuilt `app/js/app.js` with your change.
- The target is the **Samsung Q70A (2021, Tizen 6.0, Chromium 76)**. Don't use web features newer
  than Chromium 76: in CSS that means no flex `gap`, `inset` or `aspect-ratio`. The build lowers
  newer JavaScript syntax but not newer browser APIs.
- Keep it fast on TV hardware: only render what's on screen, animate only `transform`/`opacity`,
  avoid blurred shadows and filters on moving elements.
- `dev/` is the simulator only and is never installed on the TV.

## Check your change

```bash
npm test                          # drives the whole app with remote keys
```

For anything that affects scrolling, memory or start-up, also run the benchmark and compare with
`main`:

```bash
MOCK_SCALE=8 node dev/server.js   # in one terminal
node tests/bench.js               # in another
```

If you can, try the change on a real Samsung TV too, and say in the pull request whether you did.

## Pull requests

- One topic per pull request, with a clear description of what changed and why.
- Commit messages: a short summary line, a blank line, then the details.
- Fill in the pull request template.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
