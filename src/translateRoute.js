// Express route: GET /translate.srt?url=...&target=...&source=...&gz=0|1&c=<token>
// Fetches the source SRT, translates it with Gemini, returns SRT.
const axios = require("axios");
const zlib = require("zlib");
const crypto = require("crypto");
const { parseSRT, serializeSRT } = require("./srt");
const { translateCues } = require("./translator");
const { DEFAULT_GEMINI_MODEL } = require("./constants");
const { assertSafeSubtitleUrl } = require("./urlSafety");
const {
  downloadOpenSubtitlesUrl,
  downloadById,
  idFromDownloadLink,
} = require("./sources/opensubtitles");
const cache = require("./cache");

const inFlight = new Map();

function decodeConfigToken(c) {
  if (!c) return {};
  try {
    return JSON.parse(Buffer.from(c, "base64url").toString("utf8"));
  } catch {
    return {};
  }
}

async function httpGetSubtitle(url, redirectsLeft = 4) {
  await assertSafeSubtitleUrl(url);
  const response = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 15_000,
    maxRedirects: 0,
    validateStatus: (status) => status >= 200 && status < 400,
    headers: { "User-Agent": "sublingua/0.1" },
  });

  if (response.status >= 300 && response.status < 400) {
    if (!redirectsLeft) throw new Error("too many subtitle redirects");
    const location = response.headers.location;
    if (!location) throw new Error("subtitle redirect missing location");
    const nextUrl = new URL(location, url).toString();
    return httpGetSubtitle(nextUrl, redirectsLeft - 1);
  }

  return response;
}

async function fetchSubtitleBuffer(url, gzipped, osCreds) {
  await assertSafeSubtitleUrl(url);
  // Special case: OpenSubtitles SubDownloadLink. Prefer the authenticated
  // XML-RPC DownloadSubtitles path (uses user's quota); fall back to anon GET.
  if (gzipped || /dl\.opensubtitles\.org/i.test(url)) {
    const id = idFromDownloadLink(url);
    if (id) {
      try {
        return await downloadById(id, osCreds || {});
      } catch (err) {
        console.warn("[translate] DownloadSubtitles failed:", err.message);
      }
    }
    return downloadOpenSubtitlesUrl(url);
  }
  const { data, headers } = await httpGetSubtitle(url);
  let buf = Buffer.from(data);
  // Some sources serve .gz transparently
  const ce = headers["content-encoding"];
  if (
    (ce && ce.includes("gzip")) ||
    (buf[0] === 0x1f && buf[1] === 0x8b)
  ) {
    try {
      buf = zlib.gunzipSync(buf);
    } catch {
      /* not gzip after all */
    }
  }
  return buf;
}

function normalizeEncodingHint(encodingHint) {
  if (!encodingHint) return null;
  const value = String(encodingHint).trim().toLowerCase();
  const aliases = {
    cp1250: "windows-1250",
    cp1251: "windows-1251",
    cp1252: "windows-1252",
    cp1253: "windows-1253",
    cp1254: "windows-1254",
    iso8859: "iso-8859-1",
    latin1: "iso-8859-1",
    utf8: "utf-8",
  };
  return aliases[value] || value;
}

function decodeWithHint(buf, encodingHint) {
  const label = normalizeEncodingHint(encodingHint);
  if (!label) return null;
  try {
    return new TextDecoder(label).decode(buf);
  } catch {
    return null;
  }
}

function decodeText(buf, encodingHint) {
  const hinted = decodeWithHint(buf, encodingHint);
  if (hinted) return hinted;

  const tryUtf8 = buf.toString("utf8");
  // Heuristic: if many replacement chars, fall back.
  if ((tryUtf8.match(/\uFFFD/g) || []).length < 5) return tryUtf8;
  return buf.toString("latin1");
}

function envOrCfg(cfg) {
  return {
    apiKey: cfg.k,
    model: cfg.m || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
  };
}

async function runTranslationJob({
  url,
  target,
  source,
  gz,
  encoding,
  apiKey,
  model,
  osCreds,
}) {
  const buf = await fetchSubtitleBuffer(url, gz === "1", osCreds);
  const srtText = decodeText(buf, encoding);
  const cues = parseSRT(srtText);
  if (!cues.length) {
    throw Object.assign(new Error("source subtitle has no parseable cues"), {
      statusCode: 422,
    });
  }
  // OpenSubtitles serves a rate-limit ad instead of the subtitle when the
  // anonymous quota is exhausted. Don't translate the ad.
  if (cues.length <= 3 && /opensubtitles\.org\s+vip|osdb\.link\/vip/i.test(srtText)) {
    throw Object.assign(
      new Error(
        "OpenSubtitles returned a rate-limit placeholder instead of the subtitle. Add your OpenSubtitles username/password in the addon settings (free account) and reinstall.",
      ),
      { statusCode: 422 },
    );
  }

  const translated = await translateCues({
    cues,
    targetLang: target,
    sourceLang: source && source !== "auto" ? source : null,
    apiKey,
    model,
  });

  return serializeSRT(translated);
}

async function translateRoute(req, res) {
  const { url, target, source, gz, enc, c } = req.query;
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

  const cacheKey = crypto
    .createHash("sha1")
    .update(`${url}|${target}|${source}|${model}|${enc || ""}`)
    .digest("hex");

  const cached = cache.get(cacheKey);
  if (cached) {
    res.setHeader("Content-Type", "application/x-subrip; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(cached);
    return;
  }

  let out;
  try {
    let pending = inFlight.get(cacheKey);
    if (!pending) {
      pending = runTranslationJob({
        url,
        target,
        source,
        gz,
        encoding: enc,
        apiKey,
        model,
        osCreds: {
          username: cfg.ou,
          password: cfg.op,
        },
      });
      inFlight.set(cacheKey, pending);
      pending.finally(() => inFlight.delete(cacheKey)).catch(() => {});
    }
    out = await pending;
  } catch (err) {
    const status = err.statusCode || 502;
    console.error("[translate] failed:", err.message);
    res.status(status).send(status === 422 ? err.message : `translation failed: ${err.message}`);
    return;
  }
  cache.set(cacheKey, out);

  res.setHeader("Content-Type", "application/x-subrip; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.send(out);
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
    res.setHeader("Content-Type", "application/x-subrip; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(decodeText(buf, req.query.enc));
  } catch (err) {
    console.error("[sub] fetch failed:", err.message);
    res.status(502).send("failed to fetch subtitle");
  }
}

module.exports = { translateRoute, subtitleProxyRoute };
