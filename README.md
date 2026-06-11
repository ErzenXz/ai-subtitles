# SubLingua — AI Subtitles for Stremio

A Stremio addon that **finds subtitles for any movie or show and translates
them on demand into any language** with Google Gemini. Albanian / Shqip is the
default target, but the same install works for Spanish, German, Japanese,
Hindi — anything Gemini can write.

How it feels in Stremio: open a title, the bottom-left subtitle picker shows
an entry like `AI English -> Albanian (recommended)` at the top. Click it,
SubLingua downloads English subs, translates them with your own Gemini key,
and streams an SRT back. Native (untranslated) subs are still listed below.

---

## Quick start (local)

```bash
npm install
npm start
# SubLingua addon listening on http://localhost:7000
```

Open <http://localhost:7000/configure>, paste your free
[Google AI Studio key](https://aistudio.google.com/app/apikey), pick a target
language and a Gemini model (the page loads the live list of models your key
can use), then click **Install in Stremio**.

## Deploy to Vercel

```bash
npm i -g vercel
vercel
vercel --prod
```

`vercel.json` uses Vercel's modern Express auto-detection: `src/app.js`
exports a callable Express app and serves every route directly. No `api/`
indirection, no `builds` block, no rewrites — `maxDuration` is bumped to 300s
so longer movies have time to translate.

The addon resolves its own public URL from the request headers, so no env var
is required. The configure UI lives at
`https://<your-deployment>.vercel.app/configure`.

### Subtitle sources (important)

Without a configured source, the addon will only find OpenSubtitles entries
that, when downloaded anonymously, often return a single "Become VIP Member"
placeholder line — Gemini then translates *that*, and you see one line for the
whole film. To get real subtitles you need at least one of:

| Source            | How to enable                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| **Wyzie** (free)  | Claim a key at <https://store.wyzie.io/redeem>. Set it as `WYZIE_KEY` env var on Vercel **once**, and every user of your deployment is covered. Power users can override their own key in the configure form. |
| **OpenSubtitles** | Free account at <https://www.opensubtitles.org/newuser>. Each user enters their own username + password in the configure form. The addon then uses the authenticated `DownloadSubtitles` XML-RPC call which avoids the anonymous VIP rate limit. |

You can use either, or both for redundancy.

### Optional environment variables

| Var                        | Purpose                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `WYZIE_KEY`                | Shared Wyzie API key for all users of the deployment. Per-user value in the install URL overrides it. |
| `GEMINI_MODEL`             | Default model in the picker. Today, `gemini-2.5-flash` is a safe choice (works on new free keys).    |
| `DEFAULT_TARGET_LANG`      | Default output language ISO-639-1. Defaults to `sq` (Albanian).                                       |
| `DEFAULT_SOURCE_LANG`      | Preferred source subtitle language. Defaults to `en` (English).                                       |
| `OPENSUBTITLES_USER_AGENT` | Use your own registered OS XML-RPC UA in production. Default `osmc-osmc` is fine for testing.         |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Persistent shared translation cache. Auto-provisioned by the Vercel "Upstash for Redis" integration (the `KV_REST_API_URL` / `KV_REST_API_TOKEN` names it may use are also supported). Without it, caching is per-instance memory + Vercel edge only. |
| `CACHE_TTL_SECONDS`        | How long translations live in Redis. Default 14 days.                                                 |
| `PREFETCH_NEXT_EPISODE`    | Set to `0` to disable background pre-translation of the next episode while watching a series.         |

> **Do not** ship a shared Gemini key. Each user enters their own; it's
> base64-encoded into their personal install URL and never logged.

---

## How it works

```text
Stremio
   │  GET /<config>/subtitles/movie/tt0816692.json
   ▼
SubLingua addon ──► fetchAllSubtitles()
                      ├── Wyzie Subs  (https://sub.wyzie.io, requires key)
                      └── OpenSubtitles XML-RPC (anonymous or authenticated)
   │
   ├── Native sub entries (OS goes through /sub.srt proxy so we can use
   │   authenticated DownloadSubtitles — bypasses anonymous rate limits)
   │
   └── "AI <src> -> <target>" entries that point at
       /translate.srt?url=<source>&target=<lang>&...

Stremio picks a translated entry
   │  GET /translate.srt?...
   ▼
translate route
   1. Downloads source SRT (gunzips if needed; handles weird codepages).
   2. Parses cues, preserving timing and inline tags.
   3. Batches ~40 cues per Gemini call with a strict numbered-line prompt
      so cue boundaries can't drift.
   4. Reassembles SRT, caches in memory, returns `application/x-subrip`.
```

The configure page also calls `POST /gemini-models` with the user's key to
fetch the live list of Gemini models that support `generateContent`.

## AI translation

- Provider: Google Gemini via `@google/genai`.
- Model: chosen per-user from the live `models.list` response. Sensible
  fallbacks include `gemini-2.5-flash`, `gemini-3.5-flash`,
  `gemini-3.1-flash-lite`, `gemini-2.5-pro`. (`gemini-2.0-flash` was retired
  for new API keys — pick a 2.5+ model.)
- Cues are batched (40 per request) with a small concurrency pool to keep
  wall-clock translation time low without tripping rate limits.
- Translations are cached in-memory keyed by
  `(sourceUrl, targetLang, model, sourceLang, encoding)`. On Vercel this
  resets per cold start; for persistent cache plug Vercel KV / Redis into
  `src/cache.js`.
- Subtitle download URLs are SSRF-checked before fetch (no localhost,
  private IPs, or non-http(s) schemes).

## Project layout

```
src/
  app.js              # Express app — exports callable instance for Vercel.
  server.js           # Local dev server.
  manifest.js         # Addon manifest (resources, config schema).
  addon.js            # Subtitle handler — assembles native + translated entries.
  configurePage.js    # /configure HTML form that builds the install URL.
  translateRoute.js   # /translate.srt + /sub.srt handlers.
  translator.js       # Gemini SRT translator (batching, retries, fallbacks).
  srt.js              # Tolerant SRT/VTT parser + serializer.
  cache.js            # In-memory LRU.
  geminiModels.js     # Dynamic Gemini model listing endpoint.
  urlSafety.js        # SSRF guard for subtitle URLs.
  languages.js        # ISO 639 mapping table.
  sources/
    index.js          # Aggregates + dedupes results from all sources.
    opensubtitles.js  # XML-RPC client (search + DownloadSubtitles).
    wyzie.js          # Wyzie public aggregator.
vercel.json           # Vercel function config (maxDuration).
```

## Caveats

- **OpenSubtitles anonymous quota.** First few requests from a fresh IP work,
  then anonymous downloads return the VIP placeholder. Either configure OS
  credentials, set `WYZIE_KEY`, or rely on Vercel's IP rotation across
  regions for a much larger effective quota.
- **Wyzie uptime.** Free service, occasionally Cloudflare 522s. The addon
  fails fast (5s timeout) and falls back to OpenSubtitles.
- **Gemini latency.** Translating one full film (~1000 cues) can take long
  enough to hit serverless timeouts on the first request. Cache makes repeat
  loads instant; for heavy use, host on a VPS / Railway / Dokploy / fly.io
  Node server instead of relying on Vercel cold starts.

## License

MIT.
