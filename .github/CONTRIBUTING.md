# Contributing

Fork the repository, create a branch, and keep each pull request focused on one change.

## Setup

Use Node.js 22.12+ and npm. Copy `.env.example` to `.env` and set `JELLYFIN_URL` to a server you control. Then run:

```sh
npm ci
npm run dev -- --port 5177
```

## Before opening a pull request

```sh
npm run build
npm test
```

Browser tests use Google Chrome and mocked Jellyfin responses. For playback changes, also check a real server when possible and describe the browser, server version, and media format tested. Use generated media or files you have permission to share.

Include a screenshot for visible interface changes. Do not include credentials, access tokens, private server addresses, viewing history, or unredacted logs.

If you change runtime dependencies, update `THIRD_PARTY_NOTICES.md` and `public/third-party-notices.txt` with the relevant licenses and copyright notices.
