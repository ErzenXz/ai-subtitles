// Stremio's own public OpenSubtitles addon as a subtitle source.
// Unlike the OpenSubtitles XML-RPC API (which serves an HTML block page to
// data-center IPs, e.g. Vercel), this endpoint is a public CDN-backed addon
// that works from anywhere, needs no credentials, and serves files already
// re-encoded to UTF-8 via subs5.strem.io.
const axios = require("axios");
const { resolveLang } = require("../languages");

const BASE = "https://opensubtitles-v3.strem.io/subtitles";

async function fetchStremioOs({ type, imdbId, season, episode } = {}) {
  const id =
    season != null && episode != null
      ? `${imdbId}:${season}:${episode}`
      : imdbId;
  const kind = type === "series" ? "series" : "movie";

  try {
    const { data } = await axios.get(
      `${BASE}/${kind}/${encodeURIComponent(id)}.json`,
      {
        timeout: 8_000,
        headers: { "User-Agent": "sublingua/0.1" },
      },
    );
    const subs = Array.isArray(data?.subtitles) ? data.subtitles : [];
    return subs
      .map((s) => {
        const lang = resolveLang(s.lang);
        if (!lang || !s.url) return null;
        return {
          id: `sos:${s.id || s.url}`,
          url: s.url,
          lang: lang.iso2,
          langCode3: lang.code,
          langName: lang.name,
          source: "opensubs", // plain URLs; must NOT hit the XML-RPC proxy path
          format: "srt",
          // subs5.strem.io re-encodes to UTF-8 regardless of SubEncoding.
          encoding: undefined,
        };
      })
      .filter(Boolean);
  } catch (err) {
    console.warn("[stremio-os] error:", err.message);
    return [];
  }
}

module.exports = { fetchStremioOs };
