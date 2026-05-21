# AI Shqip Subtitles — Stremio Addon

A Stremio addon that:

1. **Aggregates subtitles from multiple sources without an API key** — primarily
   the legacy OpenSubtitles XML-RPC API, with the [Wyzie Subs](https://sub.wyzie.ru/)
   public aggregator as a fallback.
2. **Translates subtitles on demand** using the Google Gemini API. By default
   it prefers English input and returns Albanian/Shqip subtitles, while still
   allowing other source/target languages from the configure page.

The addon shows you **all** the native subtitles it found plus AI translation
entries. When English is available, "AI English -> Albanian" is promoted to the
top. Click it in the Stremio subtitle picker; the translation happens
server-side and streams back as SRT.

## Quick start (local)

```bash
npm install
npm start
# AI Shqip addon listening on http://localhost:7000
```

Then open <http://localhost:7000/configure>, paste your own free
[Google AI Studio key](https://aistudio.google.com/app/apikey), let the page
load your available Gemini models, choose one, and click **Install in
Stremio**. Done.

## Deploy to Vercel

```bash
npm i -g vercel
vercel
vercel --prod
```

`vercel.json` is configured for Vercel's modern Functions setup:

- no legacy `builds` block
- all routes rewrite to `api/index.js`
- `maxDuration` is set to 300 seconds for longer subtitle translations

The addon automatically detects its public URL from the request headers - no
env var is required. Configure UI lives at
`https://<your-deployment>.vercel.app/configure`.

If you deploy from the CLI for the first time, let Vercel ask its setup
questions and choose a lowercase project name such as
`stremio-ai-shqip-subtitles`. The local folder name `AiTranslate` contains
uppercase letters, so avoid first-run `vercel --yes` unless you have already
linked the project.

You can also set defaults via Vercel environment variables:

| Var | Purpose |
| --- | --- |
| `GEMINI_MODEL` | UI/model default. This project defaults to `gemini-3-flash-preview`, the current Gemini 3 Flash API model id listed by Google. |
| `DEFAULT_TARGET_LANG` | Default output language. Defaults to `sq` for Albanian/Shqip. |
| `DEFAULT_SOURCE_LANG` | Preferred source subtitle language. Defaults to `en` for English. |
| `OPENSUBTITLES_USER_AGENT` | Use your own registered OS XML-RPC UA in production. |

Do **not** set a shared Gemini key for all users. Each user enters their own
Gemini API key in the configure page; that key is encoded into their private
Stremio install URL.

## How it works

```
Stremio app
   │ GET /<config>/subtitles/movie/tt0111161.json
   ▼
[ addon ] ──► fetchAllSubtitles()
   │           ├── Wyzie Subs   (no key, multi-source aggregator)
   │           └── OpenSubtitles XML-RPC (no key, ~200 dl/day per IP)
   │
   ├── Returns native subs (proxied through /sub.srt for OpenSubtitles
   │   so we can use the authenticated DownloadSubtitles call)
   │
   └── Plus "AI <src lang> -> <target>" entries that point at
       /translate.srt?url=<source>&target=<lang>&...

Stremio app picks a translation entry
   │ GET /translate.srt?...
   ▼
[ translate route ]
   1. Downloads the source SRT (gunzips if needed).
   2. Parses cues. Preserves timing and inline tags.
   3. Batches cues (~40 each) and sends to Gemini with a strict prompt that
      keeps numbered line markers so cue boundaries can't drift.
   4. Reassembles SRT, caches in memory, returns as `application/x-subrip`.
```

The configure page also calls:

```txt
POST /gemini-models
```

with the user's Gemini key, then filters Google's `models.list` response to
Gemini models that support `generateContent`.

## Subtitle sources without an API key

| Source | Notes |
| --- | --- |
| **OpenSubtitles XML-RPC** (`api.opensubtitles.org/xml-rpc`) | Anonymous works, but rate limited (~200 downloads/day per IP). For higher quota, set OpenSubtitles username/password in the configure UI — the addon will use authenticated `DownloadSubtitles` calls. The XML-RPC API requires a registered User-Agent; this addon defaults to `osmc-osmc` for development. **Register your own UA at <https://www.opensubtitles.org/> and set `OPENSUBTITLES_USER_AGENT` for production.** |
| **Wyzie Subs** (`sub.wyzie.ru`) | Free public aggregator. No key. Used as fallback. |

When new sources come online (or Wyzie comes back from downtime), drop a new
module under `src/sources/` and add it to `src/sources/index.js`.

## AI translation

- Provider: Google Gemini via `@google/genai`.
- Default model: `gemini-3-flash-preview`.
- Model choices are loaded dynamically from the Gemini Models API using the
  user's own API key. Static fallback models are shown only until the key is
  entered or if the model-list request fails.
- The configure UI also exposes compatible fallback models such as
  `gemini-3.1-flash-lite`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, and
  `gemini-2.5-pro`.
- Cues are batched (40 per request) and run with a small concurrency pool to
  reduce wall-clock translation time without tripping Gemini's rate limits.
- Translations are cached in-memory keyed by `(sourceUrl, targetLang, model,
  sourceLang, encoding)`.
  On Vercel this cache resets per cold start; for persistent caching plug in
  Vercel KV / Redis in `src/cache.js`.
- Subtitle downloads are guarded against private/local network URLs before the
  addon fetches them.

## Project layout

```
api/index.js              # Vercel serverless entry — wraps the Express app.
src/
  app.js                  # Express app: configure UI and Stremio protocol routes.
  server.js               # Local dev server.
  manifest.js             # Addon manifest (resources, config schema).
  addon.js                # Subtitle handler — assembles native + translated entries.
  configurePage.js        # /configure HTML form that builds the install URL.
  translateRoute.js       # /translate.srt + /sub.srt handlers.
  translator.js           # Gemini SRT translator (batching, retries).
  srt.js                  # Tolerant SRT/VTT parser + serializer.
  cache.js                # In-memory LRU.
  geminiModels.js         # Dynamic Gemini model listing endpoint.
  languages.js            # ISO 639 mapping table.
  sources/
    index.js              # Aggregates + dedupes results from all sources.
    opensubtitles.js      # XML-RPC client (search + DownloadSubtitles).
    wyzie.js              # Wyzie public aggregator.
vercel.json               # Vercel routing.
```

## Caveats

- **OpenSubtitles anonymous quota.** The first time you hit the addon from a
  fresh IP you get ~200 downloads/day. After that you'll see "Become VIP"
  placeholders. Either configure OS credentials in the addon, or accept that
  Vercel rotates IPs across regions giving you a much larger effective quota.
- **Wyzie uptime.** Their service goes down occasionally (Cloudflare 522). The
  addon fails fast (5s timeout) and falls back to OpenSubtitles.
- **Gemini cost and latency.** Translating one full film SRT (~1000 cues) can
  take long enough to hit serverless limits on the first request. Cache makes
  repeat loads instant; for heavy use, run this on a VPS/Railway/Dokploy-style
  Node server instead of relying only on Vercel serverless.

## License

MIT.
