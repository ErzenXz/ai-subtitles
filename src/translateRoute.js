// Express routes:
//   GET /translate.srt?url=...&target=...&source=...&gz=0|1&enc=...&sid=...&c=<token>
//     Fetches the source SRT, translates it with Gemini, returns SRT.
//   GET /sub.srt?url=...&c=<token>
//     Proxies a native OpenSubtitles subtitle via the authenticated path.
const {
  translateAndCache,
  fetchSubtitleBuffer,
  decodeText,
  isVipPlaceholder,
} = require("./translationJob");
const { parseSRT } = require("./srt");
const { DEFAULT_GEMINI_MODEL } = require("./constants");
const { schedulePrefetchNextEpisode } = require("./prefetch");

function decodeConfigToken(c) {
  if (!c) return {};
  try {
    return JSON.parse(Buffer.from(c, "base64url").toString("utf8"));
  } catch {
    return {};
  }
}

function envOrCfg(cfg) {
  return {
    apiKey: cfg.k,
    model: cfg.m || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
  };
}

// `s-maxage` is what makes Vercel's edge cache the response; `max-age` alone
// only caches in the client. A translated SRT never changes, so let the edge
// serve it for a day and keep serving stale while it revalidates.
const SRT_CACHE_CONTROL =
  "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

async function translateRoute(req, res) {
  const { url, target, source, gz, enc, c, sid } = req.query;
  if (!url || !target) {
    res.status(400).send("missing url or target");
    return;
  }
  const cfg = decodeConfigToken(c);
  const { apiKey, model } = envOrCfg(cfg);
  if (!apiKey) {
    res
      .status(400)
      .send(
        "Gemini API key not set. Configure the addon with your own Google AI Studio key.",
      );
    return;
  }

  let out;
  try {
    out = await translateAndCache({
      url,
      target,
      source,
      gzipped: gz === "1",
      encoding: enc,
      apiKey,
      model,
      osCreds: {
        username: cfg.ou,
        password: cfg.op,
      },
    });
  } catch (err) {
    const status = err.statusCode || 502;
    console.error("[translate] failed:", err.message);
    res
      .status(status)
      .send(status === 422 ? err.message : `translation failed: ${err.message}`);
    return;
  }

  // The viewer is actively using AI subs for this episode — warm the next one.
  schedulePrefetchNextEpisode({
    sid,
    target,
    sourceLang: source,
    apiKey,
    model,
    cfg,
  });

  res.setHeader("Content-Type", "application/x-subrip; charset=utf-8");
  res.setHeader("Cache-Control", SRT_CACHE_CONTROL);
  res.send(out.srt);
}

// Proxy a native subtitle (currently only OpenSubtitles) through our server
// so we can use the authenticated XML-RPC DownloadSubtitles path. This avoids
// returning a "Become VIP" placeholder when the user's home IP is rate-limited.
async function subtitleProxyRoute(req, res) {
  const { url, c } = req.query;
  if (!url) {
    res.status(400).send("missing url");
    return;
  }
  const cfg = decodeConfigToken(c);
  try {
    const buf = await fetchSubtitleBuffer(url, true, {
      username: cfg.ou,
      password: cfg.op,
    });
    const text = decodeText(buf, req.query.enc);
    // Don't let the edge cache the rate-limit ad; a later retry (quota reset)
    // should get another chance at the real file.
    const placeholder = isVipPlaceholder(text, parseSRT(text).length);
    res.setHeader("Content-Type", "application/x-subrip; charset=utf-8");
    res.setHeader(
      "Cache-Control",
      placeholder ? "no-store" : "public, max-age=3600, s-maxage=86400",
    );
    res.send(text);
  } catch (err) {
    console.error("[sub] fetch failed:", err.message);
    res.status(502).send("failed to fetch subtitle");
  }
}

module.exports = { translateRoute, subtitleProxyRoute };
