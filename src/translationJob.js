// Shared translation pipeline: fetch source SRT -> translate -> cache.
// Used by the /translate.srt route and by the next-episode prefetcher, so both
// share the same cache keys and in-flight deduplication.
const axios = require("axios");
const zlib = require("zlib");
const crypto = require("crypto");
const { parseSRT, serializeSRT } = require("./srt");
const { translateCues } = require("./translator");
const { assertSafeSubtitleUrl } = require("./urlSafety");
const {
  downloadOpenSubtitlesUrl,
  downloadById,
  idFromDownloadLink,
} = require("./sources/opensubtitles");
const cache = require("./cache");

const inFlight = new Map();

// OpenSubtitles serves this ad instead of the subtitle when the anonymous
// download quota is exhausted.
const VIP_PLACEHOLDER_RE = /opensubtitles\.org\s+vip|osdb\.link\/vip/i;

function isVipPlaceholder(text, cueCount) {
  return cueCount <= 3 && VIP_PLACEHOLDER_RE.test(text);
}

// OpenSubtitles download links embed a per-login session id (sid-...), so the
// same file gets a different URL on every search. Key by the stable file id
// instead, or cache hits would only happen within one session.
function cacheKeyFor({ url, target, source, model, encoding }) {
  const osId = idFromDownloadLink(url);
  const urlKey = osId ? `os:${osId}` : url;
  return (
    "sl:tr:" +
    crypto
      .createHash("sha1")
      .update(`${urlKey}|${target}|${source}|${model}|${encoding || ""}`)
      .digest("hex")
  );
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
  if ((tryUtf8.match(/�/g) || []).length < 5) return tryUtf8;
  return buf.toString("latin1");
}

async function runTranslationJob({
  url,
  target,
  source,
  gzipped,
  encoding,
  apiKey,
  model,
  osCreds,
}) {
  const buf = await fetchSubtitleBuffer(url, gzipped, osCreds);
  const srtText = decodeText(buf, encoding);
  const cues = parseSRT(srtText);
  if (!cues.length) {
    throw Object.assign(new Error("source subtitle has no parseable cues"), {
      statusCode: 422,
    });
  }
  if (isVipPlaceholder(srtText, cues.length)) {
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

// Cache-first translation with in-flight dedup. Returns { srt, cached }.
async function translateAndCache(params) {
  const key = cacheKeyFor(params);
  const cached = await cache.get(key);
  if (cached) return { srt: cached, cached: true };

  let pending = inFlight.get(key);
  if (!pending) {
    pending = runTranslationJob(params);
    inFlight.set(key, pending);
    pending.finally(() => inFlight.delete(key)).catch(() => {});
  }
  const srt = await pending;
  await cache.set(key, srt);
  return { srt, cached: false };
}

// True when a translation for these params is already cached (used by the
// prefetcher to skip work without kicking off a job).
async function isTranslationCached(params) {
  return (await cache.get(cacheKeyFor(params))) != null;
}

module.exports = {
  translateAndCache,
  isTranslationCached,
  fetchSubtitleBuffer,
  decodeText,
  isVipPlaceholder,
  cacheKeyFor,
};
