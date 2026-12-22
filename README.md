# Zen-RP

Discord Rich Presence for **Zen Browser** and **Mozilla Firefox**, powered by a lightweight WebExtension and a zero-dependency Node.js Native Messaging host.

## Features

- **YouTube Music** (*Listening*): track title, artist, album, cover art, progress bar, and ad filtering.
- **YouTube** (*Watching*): videos, Shorts, and livestreams with channel name, HD thumbnail, and ad/hover-preview filtering.
- **Universal Media Detection**: works across Spotify Web, SoundCloud, Deezer, Twitch, Netflix, Crunchyroll, Vimeo, Arte, HTML5 `<audio>`/`<video>`, Shadow DOM players, and cross-origin iframes via `navigator.mediaSession`.
- **Automatic Artwork Lookup**: resolves posters for streaming sites via public endpoints (IMDb Suggestion, TVmaze, Jikan / MyAnimeList) with local caching when players do not expose artwork.
- **Playback States**: live progress bar adjusted for playback speed, paused state indicator, and elapsed timer for livestreams.
- **Multi-Tab Priority & Controls**: prioritizes active/unmuted tabs, ignores private windows by default, and includes per-domain ignore lists plus per-source toggles.

## Project Structure

```text
├── extension/        # Firefox / Zen WebExtension (MV2)
├── native-host/      # Node.js Discord Local IPC host and installers
├── scripts/          # Build script (build-xpi.sh)
└── tests/            # Unit and IPC integration tests
```

## Requirements

- **Zen Browser** or **Firefox 109+**
- **Discord Desktop** running locally (*Settings → Activity Privacy → Share your detected activity with others* enabled)
- **Node.js 18+**

## Installation

### 1. Create a Discord Application

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and create a new application.
2. Copy the **Application ID** (Client ID). Optional separate Client IDs for YouTube Music and YouTube can be set in the extension settings.

### 2. Install the Native Messaging Host

**macOS / Linux:**

```bash
chmod +x native-host/install.sh native-host/uninstall.sh native-host/zen-rp-host.js
./native-host/install.sh
```

**Windows (PowerShell):**

```powershell
.\native-host\install.ps1
```

### 3. Load the Extension

- **Temporary load**: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `extension/manifest.json`.
- **Package `.xpi`**: run `./scripts/build-xpi.sh` to create `dist/zen-rp.xpi`.

Then open the **Zen-RP** popup, go to **Settings**, paste your Discord **Application ID**, and save.

## Tests

```bash
node --test tests/*.test.js
```

## Troubleshooting

- **Host logs**: `$TMPDIR/zen-rp-host.log` on macOS/Linux, `%TEMP%\zen-rp-host.log` on Windows.
- **Host not detected in Zen Browser**: re-run `./native-host/install.sh` and restart Zen Browser.
- **No activity on Discord**: verify Discord Desktop is open and activity sharing is enabled in **Activity Privacy**.

## License

[MIT](LICENSE)
