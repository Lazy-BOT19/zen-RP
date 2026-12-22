# Zen-RP — Universal Discord Rich Presence for Zen Browser & Firefox

A lightweight, zero-dependency WebExtension + local Native Messaging host that displays your browser media activity on **Discord Rich Presence** in **Zen Browser** and **Mozilla Firefox**.

## Features

- **YouTube Music** (*Listening* — `type: 2`): track title, artist, album, high-res cover art, remaining time progress bar, and ad filtering.
- **YouTube** (*Watching* — `type: 3`): regular videos, Shorts, and livestreams with channel name, HD thumbnail, ad filtering, and silent homepage hover preview filtering.
- **Universal Media Detector**: works across virtually any website (Spotify Web, SoundCloud, Deezer, Twitch, Netflix, Crunchyroll, Vimeo, Arte, HTML5 `<audio>` / `<video>`, Shadow DOM players, and cross-origin embedded iframes) via `navigator.mediaSession` interception and DOM scanning.
- **Automatic Poster Lookup for Streaming Sites**: cleans streaming page titles (e.g., movie year, `S01E03` / episode numbers) and automatically fetches official posters from free, zero-API-key public endpoints (**IMDb Suggestion**, **TVmaze**, and **Jikan / MyAnimeList**) with local caching when embedded iframe players do not expose artwork.
- **Remaining Time & Playback State**:
  - **Playing**: live Discord progress bar and remaining-time countdown adjusted for playback speed (`playbackRate`).
  - **Paused**: stops the timer and clearly displays the paused state with frozen remaining time (`⏸ En pause (-MM:SS)`).
  - **Live**: elapsed timer with a live indicator (`🔴 En direct`).
- **Privacy & Multi-Tab Priority**: smart active/unmuted tab selection, private/incognito windows ignored by default, per-domain ignore list, and global/per-source toggles.

## Project Structure

```text
zen-RP/
├── extension/                   # Firefox / Zen Browser WebExtension (MV2)
│   ├── manifest.json
│   ├── content/
│   │   ├── media-hook-injector.js
│   │   ├── page-hook.js         # Main-world MediaSession API hook
│   │   └── content.js           # Per-tab / per-frame media reporter
│   ├── extractors/
│   │   ├── youtube-music.js     # Dedicated YouTube Music extractor
│   │   ├── youtube.js           # Dedicated YouTube extractor (watch, Shorts, live)
│   │   └── universal.js         # Universal detector (MediaSession + HTML5 + Shadow DOM)
│   ├── shared/
│   │   ├── presence-builder.js  # Priority selector & Discord RPC payload formatter
│   │   └── poster-resolver.js   # Streaming title cleaner & free poster lookup
│   ├── background/
│   │   └── background.js        # Tab coordinator & Native Messaging bridge
│   ├── popup/                   # Live preview & settings UI
│   └── icons/
├── native-host/                 # Zero-dependency Node.js Discord Local IPC host
│   ├── discord-ipc.js
│   ├── zen-rp-host.js
│   ├── install.sh               # macOS & Linux installer (Mozilla + Zen paths)
│   ├── uninstall.sh
│   └── install.ps1              # Windows PowerShell installer
├── scripts/
│   └── build-xpi.sh             # Packages extension into dist/zen-rp.xpi
└── tests/                       # Automated unit & IPC integration tests
```

## Prerequisites

- **Zen Browser** or **Mozilla Firefox** (109+)
- **Discord Desktop App** running locally (with *Share your detected activity with others* enabled in Discord *Settings → Activity Privacy*)
- **Node.js** 18+ (no external npm packages required)

## Installation

### 1. Create a Discord Application (30 seconds)

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**.
2. Name it (e.g. `Zen Browser`) and copy the **Application ID** (Client ID) from *General Information*.
   - *(Optional)* You can also configure separate Client IDs for YouTube Music and YouTube in the extension's **Settings** tab.

### 2. Install the Native Messaging Host

**macOS / Linux** (registers manifests for both Zen Browser and Firefox):

```bash
chmod +x native-host/install.sh native-host/uninstall.sh native-host/zen-rp-host.js
./native-host/install.sh
```

**Windows (PowerShell)**:

```powershell
.\native-host\install.ps1
```

### 3. Load the Extension in Zen Browser / Firefox

- **Temporary load (development)**:
  1. Navigate to `about:debugging#/runtime/this-firefox`.
  2. Click **Load Temporary Add-on…** and select `extension/manifest.json`.
- **Packaged `.xpi` build**:
  ```bash
  ./scripts/build-xpi.sh
  ```
  This creates `dist/zen-rp-<version>.xpi` (and `dist/zen-rp.xpi`), which can be signed as an unlisted self-distributed add-on on [addons.mozilla.org](https://addons.mozilla.org/developers/addon/submit/distribution) or installed directly on builds with `xpinstall.signatures.required = false`.

4. Open the **Zen-RP** toolbar popup → **Settings** → paste your **Discord Application Client ID** → **Save**.

## Testing

```bash
node --test tests/*.test.js
```

## Troubleshooting

- **Native host logs**: check `$TMPDIR/zen-rp-host.log` on macOS/Linux (or `%TEMP%\zen-rp-host.log` on Windows).
- **Native host not detected in Zen Browser**: re-run `./native-host/install.sh` (which installs into both `Mozilla/NativeMessagingHosts` and `zen/NativeMessagingHosts`) and restart Zen Browser.
- **Activity not visible on Discord**: make sure the Discord desktop client is open and **Activity Privacy → Share your detected activity with others** is enabled.

## License

Released under the [MIT License](./LICENSE).
