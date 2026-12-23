<div align="center">
  <img src="extension/icons/icon-96.svg" width="72" height="72" alt="Zen-RP icon" />
  <h1>Zen-RP</h1>
  <p>Discord Rich Presence extension for Zen Browser and Mozilla Firefox with a Node.js Native Messaging host.</p>
  <p>
    <img src="https://img.shields.io/badge/JavaScript-f7df1e?style=flat-square&logo=javascript&logoColor=black&labelColor=0d1117" alt="JavaScript" />
    <img src="https://img.shields.io/badge/Firefox%20%2F%20Zen-MV2-21262d?style=flat-square&labelColor=0d1117" alt="Firefox and Zen" />
    <img src="https://img.shields.io/badge/Native%20Host-Node.js%2018+-21262d?style=flat-square&labelColor=0d1117" alt="Node.js 18+" />
    <img src="https://img.shields.io/badge/License-MIT-21262d?style=flat-square&labelColor=0d1117" alt="MIT License" />
  </p>
  <p>
    <a href="#features">Features</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#installation">Installation</a> ·
    <a href="#troubleshooting">Troubleshooting</a> ·
    <a href="#license">License</a>
  </p>
</div>

<p align="center">
  <img src="docs/preview.png" alt="Zen-RP status popup" width="330" />&nbsp;&nbsp;<img src="docs/settings-preview.png" alt="Zen-RP settings popup" width="330" />
</p>

Detects media playing on YouTube Music, YouTube, and other web players, then publishes live status, artwork, and playback progress directly to Discord Desktop over local IPC via a zero-dependency Node.js native messaging host.

## Features

| Feature | Details |
| --- | --- |
| **YouTube Music** | *Listening* activity with track title, artist, album, cover art, progress bar, and ad filtering. |
| **YouTube** | *Watching* activity for videos, Shorts, and livestreams with channel name, HD thumbnail, and ad/hover-preview filtering. |
| **Universal Detection** | Supports Spotify Web, SoundCloud, Deezer, Twitch, Netflix, Crunchyroll, Vimeo, Arte, HTML5 `<audio>`/`<video>`, Shadow DOM players, and cross-origin iframes via `navigator.mediaSession`. |
| **Artwork Lookup** | Resolves posters via IMDb Suggestion, TVmaze, and Jikan (MyAnimeList) with local caching when players do not expose artwork. |
| **Controls** | Speed-adjusted progress bar, paused indicator, livestream elapsed timer, active/unmuted tab priority, private-window exclusion, per-source toggles, and domain ignore lists. |

## Architecture

```mermaid
flowchart LR
  A[Browser Media Tab] --> B[WebExtension MV2]
  B -->|Native Messaging| C[Node.js Host]
  C -->|Local IPC Socket| D[Discord Desktop]
```

## Project Structure

```text
├── extension/        # Firefox / Zen WebExtension (MV2)
├── native-host/      # Node.js Discord Local IPC host and installers
├── scripts/          # Build script (build-xpi.sh)
└── tests/            # Unit and IPC integration tests
```

## Requirements

- **Zen Browser** or **Firefox 109+**
- **Discord Desktop** running locally (*Settings → Activity Privacy → Share your detected activity with others*)
- **Node.js 18+**

## Installation

1. **Create a Discord Application** in the [Discord Developer Portal](https://discord.com/developers/applications) and copy its **Application ID** (optional separate IDs for YouTube Music and YouTube can be set in extension settings).
2. **Install the Native Messaging Host**:

   ```bash
   # macOS / Linux
   chmod +x native-host/install.sh native-host/uninstall.sh native-host/zen-rp-host.js
   ./native-host/install.sh
   ```

   ```powershell
   # Windows (PowerShell)
   .\native-host\install.ps1
   ```

3. **Load the Extension**:
   - Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `extension/manifest.json` (or build `dist/zen-rp.xpi` with `./scripts/build-xpi.sh`).
   - Open **Zen-RP → Settings**, paste your Discord **Application ID**, and save.

## Tests

```bash
node --test tests/*.test.js
```

## Troubleshooting

<details>
<summary>Common checks</summary>

- **Host logs**: `$TMPDIR/zen-rp-host.log` on macOS/Linux, `%TEMP%\zen-rp-host.log` on Windows.
- **Host not detected in Zen Browser**: re-run `./native-host/install.sh` and restart Zen Browser.
- **No activity on Discord**: verify Discord Desktop is open and activity sharing is enabled under **Activity Privacy**.

</details>

## License

[MIT](LICENSE)
