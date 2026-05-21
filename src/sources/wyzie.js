// Wyzie Subs: free public aggregator. As of 2025 the API requires a free key
// (claim at https://store.wyzie.io/redeem) and lives on the .io domain.
// Docs: https://sub.wyzie.io/
// Endpoint: GET https://sub.wyzie.io/search?id=<imdb>&season=&episode=&format=srt&key=<API_KEY>
const axios = require("axios");
const { resolveLang } = require("../languages");

const BASE = "https://sub.wyzie.io/search";

function resolveApiKey(perUserKey) {
  const key = (perUserKey || process.env.WYZIE_KEY || "").trim();
  return key || null;
}

async function fetchWyzie({ imdbId, season, episode, apiKey } = {}) {
  const key = resolveApiKey(apiKey);
  if (!key) {
    // No key, no source. Skipping silently keeps the addon usable when only
    // OpenSubtitles credentials are configured.
    return [];
  }

  const params = { id: imdbId, format: "srt", key };
  if (season != null) params.season = season;
  if (episode != null) params.episode = episode;

  try {
    const { data } = await axios.get(BASE, {
      params,
      // keep short; if the aggregator is slow/down we want to fail fast and
      // fall back to OpenSubtitles results.
      timeout: 5_000,
      headers: { "User-Agent": "sublingua/0.1" },
    });
    if (!Array.isArray(data)) return [];
    return data
      .map((s) => {
        // Wyzie returns: { id, url, flagUrl, format, encoding, media, display, language, source }
        const lang = resolveLang(s.language) || resolveLang(s.display);
        if (!lang) return null;
        return {
          id: `wyzie:${s.id || s.url}`,
          url: s.url,
          lang: lang.iso2,
          langCode3: lang.code,
          langName: lang.name,
          source: s.source || "wyzie",
          format: (s.format || "srt").toLowerCase(),
          encoding: s.encoding,
        };
      })
      .filter(Boolean);
  } catch (err) {
    const status = err.response?.status;
    const body = err.response?.data;
    const detail =
      typeof body === "object" && body
        ? body.message || body.error || JSON.stringify(body).slice(0, 120)
        : "";
    console.warn(
      `[wyzie] error${status ? " " + status : ""}: ${err.message}${detail ? " - " + detail : ""}`,
    );
    return [];
  }
}

module.exports = { fetchWyzie };
