// Next-episode prefetch: when a viewer requests an AI translation for episode
// N of a series, warm the cache for episode N+1 in the background so the
// subtitle is instant when they hit "next episode".
//
// Triggered from /translate.srt (a real signal that the user is using AI subs
// for this show — a list request alone would waste Gemini quota), runs after
// the response via waitUntil on Vercel so it isn't killed mid-translation.
// Disable with PREFETCH_NEXT_EPISODE=0.
const { fetchAllSubtitles } = require("./sources");
const { pickSourceForTranslation } = require("./addon");
const { translateAndCache, isTranslationCached } = require("./translationJob");

// On Vercel, waitUntil keeps the function alive after the response (up to
// maxDuration). Locally / elsewhere, just let the promise run detached.
let waitUntil = (promise) => {
  promise.catch(() => {});
};
try {
  ({ waitUntil } = require("@vercel/functions"));
} catch {
  /* not on Vercel */
}

// Per-process throttle so one viewing session doesn't re-attempt the same
// episode on every retry/replay of translate.srt. Cross-instance dedup comes
// from the cache check itself.
const attempted = new Set();
const ATTEMPTED_MAX = 500;

function markAttempted(key) {
  if (attempted.size >= ATTEMPTED_MAX) {
    attempted.delete(attempted.values().next().value);
  }
  attempted.add(key);
}

function parseSid(sid) {
  const m = /^(tt\d+):(\d+):(\d+)$/.exec(String(sid || ""));
  if (!m) return null;
  return {
    imdbId: m[1],
    season: parseInt(m[2], 10),
    episode: parseInt(m[3], 10),
  };
}

async function prefetchNextEpisode({
  imdbId,
  season,
  episode,
  target,
  sourceLang,
  apiKey,
  model,
  cfg,
}) {
  // Try the next episode; at a season boundary, fall through to S+1 E1.
  const candidates = [
    [season, episode + 1],
    [season + 1, 1],
  ];
  for (const [s, e] of candidates) {
    const subs = await fetchAllSubtitles({
      type: "series",
      imdbId,
      season: s,
      episode: e,
      osUsername: cfg.ou,
      osPassword: cfg.op,
      wyzieApiKey: cfg.ow,
    });
    if (!subs.length) continue;
    const src = pickSourceForTranslation(subs, sourceLang);
    if (!src || src.lang === target) continue;

    const params = {
      url: src.url,
      target,
      source: src.lang,
      gzipped: !!src.gzipped,
      encoding: src.encoding,
      apiKey,
      model,
      osCreds: { username: cfg.ou, password: cfg.op },
    };
    if (await isTranslationCached(params)) return;

    const startedAt = Date.now();
    await translateAndCache(params);
    console.log(
      `[prefetch] warmed ${imdbId} S${s}E${e} ${src.lang}->${target} in ${Math.round((Date.now() - startedAt) / 1000)}s`,
    );
    return;
  }
}

// Fire-and-forget entry point; never throws, never delays the response.
function schedulePrefetchNextEpisode({ sid, target, sourceLang, apiKey, model, cfg }) {
  if (process.env.PREFETCH_NEXT_EPISODE === "0") return;
  if (!apiKey || !target) return;
  const parsed = parseSid(sid);
  if (!parsed) return;

  const marker = `${parsed.imdbId}:${parsed.season}:${parsed.episode}:${target}:${model}`;
  if (attempted.has(marker)) return;
  markAttempted(marker);

  waitUntil(
    prefetchNextEpisode({
      ...parsed,
      target,
      sourceLang,
      apiKey,
      model,
      cfg: cfg || {},
    }).catch((err) => {
      console.warn("[prefetch] failed:", err.message);
    }),
  );
}

module.exports = { schedulePrefetchNextEpisode, parseSid };
