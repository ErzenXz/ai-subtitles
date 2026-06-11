// Builds the Stremio addon: manifest + subtitle handler.
// The handler returns:
//   1. All native subtitles found across sources.
//   2. Plus AI-translated entries (target language from config) — these point
//      back to our /translate endpoint, which fetches the source SRT and
//      translates it on-demand.
const { fetchAllSubtitles } = require("./sources");
const { resolveLang, langName } = require("./languages");
const {
  DEFAULT_SOURCE_LANG,
  DEFAULT_TARGET_LANG,
} = require("./constants");

function parseStremioId(id) {
  // movie: tt0111161
  // series: tt0944947:1:1 (imdbId:season:episode)
  const parts = String(id).split(":");
  const imdbId = parts[0];
  const season = parts[1] ? parseInt(parts[1], 10) : null;
  const episode = parts[2] ? parseInt(parts[2], 10) : null;
  return { imdbId, season, episode };
}

function pickSourceForTranslation(subs, preferredSourceLang) {
  // Prefer user-chosen source lang -> English -> highest "rating"/most downloads.
  const candidates = [...subs];
  if (preferredSourceLang && preferredSourceLang !== "auto") {
    const preferred = candidates
      .filter((s) => s.lang === preferredSourceLang)
      .sort(scoreSort)[0];
    if (preferred) return preferred;
  }
  const en = candidates.filter((s) => s.lang === DEFAULT_SOURCE_LANG).sort(scoreSort)[0];
  if (en) return en;
  candidates.sort(scoreSort);
  return candidates[0] || null;
}

function scoreSort(a, b) {
  return (
    (b.downloads || 0) - (a.downloads || 0) ||
    (b.rating || 0) - (a.rating || 0)
  );
}

function buildTranslatedEntries({
  subs,
  targetLang,
  preferredSourceLang,
  publicUrl,
  configToken,
  seriesId,
}) {
  if (!targetLang) return [];
  const target = resolveLang(targetLang);
  if (!target) return [];

  // For each unique source-language sub, expose ONE "AI Translate -> target"
  // entry, choosing the best source per language.
  const bySrcLang = new Map();
  for (const s of subs) {
    if (s.lang === target.iso2) continue; // skip same-lang
    const cur = bySrcLang.get(s.lang);
    if (
      !cur ||
      (s.downloads || 0) > (cur.downloads || 0) ||
      (s.rating || 0) > (cur.rating || 0)
    ) {
      bySrcLang.set(s.lang, s);
    }
  }

  // Promote the "preferred source" to the top
  const preferred = pickSourceForTranslation(subs, preferredSourceLang);
  const ordered = [];
  if (preferred && preferred.lang !== target.iso2) {
    ordered.push(preferred);
    bySrcLang.delete(preferred.lang);
  }
  ordered.push(...bySrcLang.values());

  return ordered.map((src, i) => {
    const params = new URLSearchParams({
      url: src.url,
      target: target.iso2,
      source: src.lang,
      gz: src.gzipped ? "1" : "0",
    });
    if (src.encoding) params.set("enc", src.encoding);
    if (configToken) params.set("c", configToken);
    // Series id lets /translate.srt prefetch the next episode in background.
    if (seriesId) params.set("sid", seriesId);
    return {
      id: `aitr:${target.iso2}:${src.id}`,
      url: `${publicUrl}/translate.srt?${params.toString()}`,
      // Stremio only displays a language name for valid ISO 639-2 (3-letter)
      // codes; anything else is shown as raw text and users can't find it.
      lang: target.code,
      // Visible label in Stremio. Marker makes it obvious to the user.
      // Stremio shows `lang` as the language label, so we encode origin in the URL/id.
      // Some clients also display `name` if set.
      name: `AI ${langName(src.lang)} -> ${target.name}${i === 0 ? " (recommended)" : ""}`,
    };
  });
}

function nativeEntry(s, { publicUrl, configToken }) {
  // For OpenSubtitles, route through our /sub.srt proxy so we can use the
  // authenticated XML-RPC DownloadSubtitles call (avoids the anonymous-IP
  // VIP rate limit on dl.opensubtitles.org).
  if (s.source === "opensubtitles") {
    const params = new URLSearchParams({ url: s.url });
    if (configToken) params.set("c", configToken);
    return {
      id: s.id,
      url: `${publicUrl}/sub.srt?${params.toString()}`,
      lang: s.langCode3 || s.lang,
      name: `${s.langName} [opensubtitles]`,
    };
  }
  return {
    id: s.id,
    url: s.url,
    lang: s.langCode3 || s.lang,
    name: `${s.langName} [${s.source}]`,
  };
}

async function handleSubtitles({ type, id, config, publicUrl }) {
  if (!["movie", "series"].includes(type)) return { subtitles: [] };
  const { imdbId, season, episode } = parseStremioId(id);
  if (!imdbId || !/^tt\d+/.test(imdbId)) return { subtitles: [] };

  const cfg = config || {};
  const targetLang = cfg.targetLang || DEFAULT_TARGET_LANG;
  const preferredSourceLang = cfg.preferredSourceLang || DEFAULT_SOURCE_LANG;

  const subs = await fetchAllSubtitles({
    type,
    imdbId,
    season,
    episode,
    osUsername: cfg.osUsername,
    osPassword: cfg.osPassword,
    wyzieApiKey: cfg.wyzieApiKey,
  });

  // Encode user config (Gemini key + model + optional OS creds) into the
  // translate URL via a base64 token. Stays out of the public manifest.
  let configToken = null;
  if (
    cfg.geminiApiKey ||
    cfg.osUsername ||
    cfg.osPassword ||
    cfg.wyzieApiKey ||
    cfg.model
  ) {
    const payload = {
      k: cfg.geminiApiKey || undefined,
      m: cfg.model || undefined,
      ou: cfg.osUsername || undefined,
      op: cfg.osPassword || undefined,
      ow: cfg.wyzieApiKey || undefined,
    };
    configToken = Buffer.from(JSON.stringify(payload)).toString("base64url");
  }

  const native = subs.map((s) => nativeEntry(s, { publicUrl, configToken }));
  const translated = buildTranslatedEntries({
    subs,
    targetLang,
    preferredSourceLang,
    publicUrl,
    configToken,
    seriesId:
      type === "series" && season != null && episode != null
        ? `${imdbId}:${season}:${episode}`
        : null,
  });

  // Show translated entries first so they're easy to find.
  return {
    subtitles: [...translated, ...native],
    cacheMaxAge: 60 * 60,
    staleRevalidate: 60 * 60 * 6,
    staleError: 60 * 60 * 24,
  };
}

module.exports = { handleSubtitles, pickSourceForTranslation };
