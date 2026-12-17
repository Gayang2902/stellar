<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/stellar-logo.svg">
    <img src="public/brand/stellar-logo-light.svg" alt="STELLAR" width="360">
  </picture>
  <p>A little space for the stories you love.</p>
</div>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/LICENSE-MIT-141B1E?style=for-the-badge&labelColor=0B1013" alt="MIT license"></a>
  <a href="https://jellyfin.org"><img src="https://img.shields.io/badge/FOR-JELLYFIN-141B1E?style=for-the-badge&labelColor=0B1013" alt="For Jellyfin"></a>
  <a href=".github/CONTRIBUTING.md"><img src="https://img.shields.io/badge/CONTRIBUTIONS-WELCOME-141B1E?style=for-the-badge&labelColor=0B1013" alt="Contributions welcome"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#development">Development</a> ·
  <a href="#contributing">Contributing</a>
</p>

---

STELLAR is a self-hosted web client for [Jellyfin](https://jellyfin.org). Browse your library, return to an unfinished episode, and watch without leaving the page. Your existing server handles accounts, media, and transcoding.

<p align="center">
  <img src="docs/screenshots/login.png" alt="STELLAR sign-in screen" width="100%">
</p>

## Features

- Random home banners, continue watching, and next episodes.
- Movies, series, collections, favorites, and title search.
- Cast, crew, seasons, and searchable episode grids.
- In-app playback with audio and subtitle selection.
- Subtitle timing adjustments, with shared settings saved per title.
- Resume positions and watched state synced with Jellyfin.
- Sliding navigation, touch-friendly mobile layouts, and swipeable banners.
- Portrait and landscape playback on mobile.
- Ten-second arrow-key seeking and thirty-second skip buttons.
- Fullscreen video with controls that appear on movement and hide while idle.

<details>
<summary>Playback details</summary>

Compatible MP4 and WebM files play directly. Other supported media uses Jellyfin's HLS transcoding, including the server's configured hardware acceleration. Text subtitles are requested as WebVTT; subtitles negotiated for burn-in are handled by the server.

Adjust text subtitle timing during playback, then choose **모두에게 저장** to make it the default for everyone on subsequent playback. Any signed-in user with access to the title can save it. Reset and save to return to zero. Burned-in subtitles cannot use this adjustment.

Playback support depends on the browser, source media, Jellyfin version, and server configuration. Automatic next-episode playback is not implemented yet.
Browsers that support element fullscreen show STELLAR's overlay controls. On iPhone, native video fullscreen uses the system playback controls.

</details>

## Installation

You need an existing Jellyfin server and Docker Compose.

```sh
git clone https://github.com/Gayang2902/stellar.git
cd stellar
cp .env.example .env
```

Set `JELLYFIN_URL` in `.env` to your server's address, without a trailing slash. Use an address reachable from the container; `localhost` inside Docker refers to the container itself.

```sh
docker compose up -d --build
```

Open **http://localhost:8900** and sign in with your Jellyfin account. The default port binding is local to the host. To serve STELLAR on another device, put it behind your reverse proxy or change the binding in `compose.yaml`. Use HTTPS for remote access.

Compose also runs a small settings service. Shared subtitle offsets live in the `settings-data` volume and survive container rebuilds. Back up this volume; deleting it removes shared settings. Original subtitle files are preserved.

The interface is currently in Korean. STELLAR includes no media and connects only to the server you configure.

## Development

Requires Node.js 22.12+ and npm.

For shared subtitle settings, run the Python 3.12+ service in a separate terminal, using the same Jellyfin address as `.env`:

```sh
JELLYFIN_URL=http://192.0.2.10:8096 SETTINGS_DB=./settings-data/subtitle-offsets.sqlite python3 settings/server.py
```

```sh
cp .env.example .env
# Set JELLYFIN_URL to your server.
npm ci
npm run dev -- --port 5177
```

```sh
npm run build       # Type-check and build
npm run preview     # Preview the build
npm test            # Browser tests; requires Google Chrome
python3 -m unittest discover -s settings  # Settings API tests
```

The tests use mocked Jellyfin responses and generated MP4/HLS fixtures. They do not access your library or change your viewing history.

Configuration lives in `.env`, which is excluded from Git. API, image, and HLS.js requests use authorization headers. Native video requests use Jellyfin's token query parameter; application page URLs do not contain tokens. The included Nginx configuration omits query strings from access logs.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](.github/CONTRIBUTING.md) for setup and checks.

## Why STELLAR?

A small planet, a passing comet, and a place for the stories in their orbit.

## License

[MIT](LICENSE). Dependencies retain their own licenses; see [third-party notices](THIRD_PARTY_NOTICES.md).

STELLAR is an independent project, not affiliated with or endorsed by the Jellyfin project.
