// Aggregates all subtitle sources, dedupes by (lang, source) preferring better score.
const { fetchWyzie } = require("./wyzie");
const { fetchOpenSubtitles } = require("./opensubtitles");
const { fetchStremioOs } = require("./stremioOs");

async function fetchAllSubtitles({
  type,
  imdbId,
  season,
  episode,
  osUsername,
  osPassword,
  wyzieApiKey,
}) {
  // Run sources in parallel; each is wrapped with its own try/catch.
  const [wyzie, os, sos] = await Promise.all([
    fetchWyzie({ imdbId, season, episode, apiKey: wyzieApiKey }),
    fetchOpenSubtitles({
      imdbId,
      season,
      episode,
      username: osUsername,
      password: osPassword,
    }),
    fetchStremioOs({ type, imdbId, season, episode }),
  ]);

  // Combine: prefer Wyzie first (already aggregated, plain URLs), then add
  // OpenSubtitles entries that bring NEW languages or come with rating data.
  const all = [];
  const seen = new Map(); // key: `${lang}:${source}` -> entry

  function push(s) {
    const key = `${s.lang}:${s.source || "?"}:${s.id}`;
    if (seen.has(key)) return;
    seen.set(key, s);
    all.push(s);
  }

  wyzie.forEach(push);
  os.forEach(push);
  sos.forEach(push);

  // sort: known langs (en/es/...) first by name; OS rating breaks ties
  all.sort((a, b) => {
    if (a.lang === b.lang) {
      return (b.rating || 0) - (a.rating || 0);
    }
    return a.langName.localeCompare(b.langName);
  });

  return all;
}

module.exports = { fetchAllSubtitles };
