# PLAYORA OpenSubtitles proxy

This small Worker lets PLAYORA search and download subtitles from the official OpenSubtitles.com REST API without putting the API key in the app or the APK.

## What it does

- Adds the `Api-Key` header on the server from the Worker secret `OPENSUBTITLES_API_KEY`.
- Sends the `User-Agent: PLAYORA v4.5.0` header that OpenSubtitles asks for.
- Routes:
  - `GET /health` – says if the Worker is online and has its key.
  - `GET /subtitles?...` – OpenSubtitles subtitle search (movies and TV episodes).
  - `POST /login` – OpenSubtitles account login (optional).
  - `POST /download` – OpenSubtitles download link and quota (optional).
  - `POST /subtitle` – downloads the subtitle file from OpenSubtitles and returns its text with the remaining daily quota. The app uses this route, so the phone never fetches a third-party link directly.
- Keeps the key out of responses, logs and the app. The optional OpenSubtitles account username and password are forwarded only for the download request and are not stored on the server.

## Configuration

1. Get an API key at https://www.opensubtitles.com/consumers (free consumer with 100 downloads per day at the time of writing).
2. Store the key as the Worker secret `OPENSUBTITLES_API_KEY` in the Freebuff Sites panel (Sites -> playora-subtitles-proxy -> Secrets). Never put it in this repository.
3. Deploy this folder as a Freebuff Site. The app's default subtitle server URL is in `src/utils/subtitles.ts` (`DEFAULT_SUBTITLE_PROXY_URL`). To use a different server, change that constant or set the address in Settings -> Subtitles & lyrics -> Advanced.

## Limits

- OpenSubtitles controls the download quota. The proxy returns the OpenSubtitles error message and HTTP status (for example 401 for a bad key, 407 for a download limit, 429 for rate limiting). The app shows a clear message for each case.
- The proxy is a public endpoint because the APK cannot keep a secret. Anyone who knows its address can use the key quota. The built-in key is a free consumer key with a daily limit. Do not use a paid key here.
- If you later add more users, add your own rate limit or an app token on the Worker before using a paid key.
