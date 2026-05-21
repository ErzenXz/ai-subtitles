// Wyzie Subs: free public aggregator, no API key.
// Docs: https://sub.wyzie.ru/
// Endpoint: GET https://sub.wyzie.ru/search?id=<imdb>&season=&episode=&format=srt
const axios = require("axios");
const { resolveLang } = require("../languages");

const BASE = "https://sub.wyzie.ru/search";

async function fetchWyzie({ imdbId, season, episode }) {
  const params = { id: imdbId, format: "srt" };
  if (season != null) params.season = season;
  if (episode != null) params.episode = episode;
  try {
    const { data } = await axios.get(BASE, {
      params,
      // keep short; if the aggregator is slow/down we want to fail fast and
      // fall back to OpenSubtitles results.
      timeout: 5_000,
      headers: { "User-Agent": "stremio-aitranslate/0.1" },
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
    console.warn("[wyzie] error:", err.message);
    return [];
  }
}

module.exports = { fetchWyzie };
