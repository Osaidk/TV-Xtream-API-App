# Xtream Player for Samsung TV (Tizen)

An IPTV player for Samsung Smart TVs that works with any provider using the **Xtream Codes API**.
You sign in with your provider's server URL, username and password.

**Works on every Samsung Smart TV with Tizen: 2015 models and newer.** Performance was tuned on a Q70A (2021).

| TV year | Tizen | Web engine | Build used |
|---|---|---|---|
| 2018 – today | 4.0+ | Chromium 56+ | **modern**: 58 KB, fastest |
| 2015 – 2017 | 2.3 – 3.0 | WebKit / Chromium 47 | **legacy**: same app converted to older JavaScript and CSS |

The app picks the right build itself when it starts; there's one package to install for all TVs.
Samsung TVs from 2011–2014 don't run Tizen (they use the older "Orsay" platform) and can't run this app.

Tested in the simulator in both builds. Only the 2021 Q70A has been tried as a real-TV target so far, so
reports from other models are welcome (see [CONTRIBUTING.md](CONTRIBUTING.md)).

**Features**
- Live TV: categories, channel list with logos, now/next guide, favorites, remembers your last channel
- Channel list over the video while watching: browse, switch category and change channel without leaving full screen
- Full-screen player: channel up/down, type a channel number, auto-reconnect, clear error messages
- Movies and series: poster grids, details pages, seasons and episodes, resume where you stopped, auto-play next episode
- Home screen with *Continue watching* and *Recent channels*
- Search across all channels, movies and series
- Settings: switch live streams between MPEG-TS and HLS, refresh lists, account info, sign out
- Built for TV hardware (details under *Performance* below)

The app is plain HTML/CSS/JavaScript. Video plays through Samsung's built-in **AVPlay** player, which
handles MPEG-TS, HLS, H.264/HEVC and AC3 audio.

---

## Install it on your Samsung TV

You need a computer (Windows, Mac or Linux) on the **same Wi-Fi network** as the TV. This is a one-time setup.

### 1. Install Tizen Studio
1. Download **Tizen Studio with IDE** from https://developer.tizen.org/development/tizen-studio/download
2. Open the **Package Manager** (it opens after install, or run it from the Tizen Studio folder).
3. On the **Extension SDK** tab, install:
   - **TV Extensions** (latest version)
   - **Samsung Certificate Extension**

### 2. Turn on developer mode on the TV
1. On the TV, open **Apps**.
2. Type **1 2 3 4 5** on the remote. On remotes without number buttons, use the on-screen number pad.
3. Switch **Developer mode** to **On** and enter your **computer's IP address**.
4. Restart the TV completely: hold the power button until it turns off and on again.
5. Find the **TV's IP address**: Settings → General → Network → Network Status → IP Settings.

### 3. Connect Tizen Studio to the TV
1. In Tizen Studio: **Tools → Device Manager**.
2. Click **Remote Device Manager** → **+** → enter a name, the TV's IP address, port **26101** → OK.
3. Switch the connection **On**. The TV should appear in the device list.

### 4. Create a Samsung certificate
A Samsung TV only installs apps signed with a Samsung certificate made for that TV.
1. **Tools → Certificate Manager → +**
2. Choose **Samsung** → **TV** → create a new certificate profile (any name).
3. Create a new **author certificate** (any name and password; keep the password).
4. Log in with your **Samsung account** when asked.
5. For the **distributor certificate**, keep privilege **Public**. The TV's device ID (DUID) is filled
   in automatically because the TV is connected. If it isn't, add it manually from the Device Manager.
6. Finish. Make sure this profile is marked **active**.

### 5. Import and run the app
1. **File → Import → General → Existing Projects into Workspace**.
2. Select the **`app`** folder from this project → Finish.
3. Right-click the **XtreamPlayer** project → **Run As → Tizen Web Application**.

The app installs and opens on the TV. It stays in the TV's Apps list after that.

To see the console and network requests while it runs on the TV, choose **Debug As → Tizen Web Application**.
That opens Chrome DevTools connected to the TV.

### One command: build, install and start (`npm run tv`)
After steps 1–4, with Node.js 18+ installed and `npm install` run once:
```bash
npm run tv                      # uses the TV already connected in Device Manager
TV_IP=192.168.0.20 npm run tv   # or connect to the TV at this address first
```
It builds the app, signs a clean copy in `dist/tv/` with your active certificate profile, closes the
app on the TV if it's open, installs the new version and starts it. Run it again after every change.
It remembers the last TV it installed to and reconnects to it, so `TV_IP` is only needed the first
time or when the TV's address changes. Tizen Studio doesn't need to be open.
`TV_CERT=<profile>` picks another certificate profile, and `TIZEN_HOME=<folder>` is for Tizen Studio
installed somewhere other than `~/tizen-studio`.

### Troubleshooting
| Problem | Fix |
|---|---|
| TV doesn't show in Device Manager | Check developer mode has **your computer's** IP, the TV was fully restarted, and both are on the same network. |
| "Install failed … certificate" | The certificate must be a **Samsung** (not Tizen) certificate that includes this TV's DUID. |
| "currently in launch", or install fails with "An unsigned file was found" | Use `npm run tv`, which avoids this. In Tizen Studio: delete `app/.sign`, `app/author-signature.xml` and `app/signature1.xml` (old signature files), close the app on the TV, then Run As again. |
| Live channels won't start | In the app's Settings, switch the live format to **HLS (.m3u8)**. |
| App disappears after some days | Some models remove developer apps when developer mode is turned off. Turn it on again and reinstall. |

---

## Remote control

| Button | What it does |
|---|---|
| Arrows / OK | Move and select |
| Back | Go back (on Home: asks to exit) |
| **Red** | Add/remove favorite |
| CH +/− | Page through long lists; change channel while watching |
| 0–9 | Type a channel number while watching live TV |
| OK or ◀ (while watching live TV) | Open the channel list over the video; ◀ again for categories |
| ◀ ▶ (while watching a movie) | Seek 10 s (holding speeds up to 30 s / 60 s) |
| ⏯ / OK (movie) | Pause / play |
| Info | Show/hide the on-screen info |

---

## Develop and test without a TV (browser simulator)

Requires Node.js 18+ and ffmpeg.

```bash
npm install
npm run media        # generates test video streams (once)
npm run dev          # builds and starts the simulator
```
- Open **http://localhost:8080** in Chrome. The 1920×1080 TV screen is scaled to fit the window.
- Sign in with server `http://localhost:8081`, username `demo`, password `demo` (a fake provider
  with 2,700+ channels, movies, series and a guide), **or with your real provider's details**.

**Using a real provider in the simulator.** Chrome blocks a web page from reading another server's
data or streams unless that server allows it, and IPTV servers usually don't (the TV has no such
restriction). The simulator therefore sends API calls and live streams through a small relay in
`dev/server.js`. It runs on your computer, listens only on `127.0.0.1`, and its log shows only the
server name and status, never your login. Movies and episodes go through it too (seeking works).
The relay identifies itself to the provider as the Samsung TV (Tizen 6.0), as the app does on the TV,
so the provider treats the simulator like the TV. `RELAY_UA="…" npm run dev` sends a different
User-Agent, and `RELAY_UA=browser` sends Chrome's own.

Many IPTV channels use formats the TV plays but Chrome can't: AC-3/E-AC-3 (Dolby) or MP2 audio,
HEVC (H.265) or MPEG-2 video. When Chrome can't decode a live channel, the simulator plays it again
through **ffmpeg** on your computer, converting only what Chrome can't play to H.264/AAC (the terminal
shows e.g. `convert  host  video h264 kept, audio ac3 → aac`). This needs ffmpeg installed, uses one
extra connection to the provider to check the formats, and takes a few seconds longer to start. Converting
video (HEVC, MPEG-2) uses noticeable CPU. The TV itself never needs any of this.
If a stream still fails, the reason is printed in Chrome's console (View → Developer → JavaScript Console),
starting with `[simulator]`, and in the terminal running the simulator.
- Keys: arrows, **Enter** = OK, **Backspace/Esc** = Back, **R** = red, **PageUp/PageDown** = CH +/−,
  **Space** = play/pause, digits.
- Stop it with **Ctrl+C** (Ctrl+Z also stops it fully, so it doesn't keep running in the background).

`dev/tizen-sim.js` stands in for Samsung's AVPlay using a browser `<video>` element. It is only used
by the simulator and is never packaged.

Automated test (drives the whole app with remote keys and saves screenshots to `screenshots/`):
```bash
npx playwright install chromium   # once, downloads the test browser
npm test                          # modern build (2018+ TVs)
npm run test:legacy               # legacy build (2015–2017 TVs)
```

`npm run build` makes the minified bundle that goes on the TV. `npm run build:debug` makes a readable one
for stepping through code with Tizen Studio's debugger.

### Project layout
```
app/                 ← the TV app (this folder is what gets installed)
  config.xml           Tizen app manifest
  index.html, css/, icon.png
  js/app.js            built from src/ by `npm run build` — rebuild after changing src/
src/                 ← app source (ES modules)
  xtream.js            Xtream Codes API client
  player.js            AVPlay wrapper
  ui.js                virtualized list/grid, router, dialogs
  screens/             login, home, live, catalog, movie, series, player, search, favorites, settings
dev/                 ← simulator: fake Xtream server, AVPlay stand-in, test media
tests/e2e.js         ← end-to-end test
```

## Performance

Measured in the simulator with the CPU slowed 4× (roughly TV-class) and a provider with 20,000 channels
and 24,000 movies in single categories (`MOCK_SCALE=8 node dev/server.js`, then `node tests/bench.js`):

| | Before | After |
|---|---|---|
| Key press → screen updated, paging a 20,000-channel list (CH+/−) | 1,145 ms avg | **15 ms** |
| Key press → screen updated, moving through a 24,000-poster grid | 1,224 ms avg | **18 ms** |
| Key press → screen updated, holding ▼ in the channel list | 33 ms avg | **16 ms** |
| Memory after browsing big lists and searching everything | 33 MB | **21 MB** |
| App size (JavaScript) | 87 KB | **58 KB** |
| Start-up with saved login (provider answering in 0.6 s) | ~0.95 s | **~0.2 s** |

How:
- **Lists reuse their rows**: only rows on screen exist, they're recycled while scrolling, and the
  list moves with one GPU transform.
- **One redraw per frame**: holding a remote button never builds up a queue of pending key presses.
- **Pictures load when scrolling stops** (~0.16 s), so channel logos and posters don't slow scrolling.
  Pictures already seen show instantly.
- **The info panel and guide load once you stop on a channel**, not on every channel you pass.
- **Memory**: only trimmed-down list data is kept (never the raw server reply), and only the 8 most
  recently used lists are kept.
- **Instant start**: Home opens with your saved account info while the login is re-checked in the background.
- **Cheap visuals**: no blurred shadows or filters on anything that moves; animations use only transform/opacity.
- **Playback**: AVPlay 4K mode is switched on for channels named 4K/UHD (on 4K TVs), and
  channel changes start 0.35 s after you stop pressing.

## Not built yet
- Full multi-day TV guide grid (XMLTV). The app shows now/next per channel today.
- Catch-up / timeshift for channels that support it
- Choosing audio and subtitle tracks
- Multiple accounts and a parental PIN

Use this app only with services you're entitled to watch.

## Contributing and license

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
Report security problems privately as described in [SECURITY.md](SECURITY.md).

Released under the [MIT License](LICENSE).
