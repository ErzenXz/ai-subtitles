// OpenSubtitles XML-RPC client (legacy, no API key).
// Endpoint: https://api.opensubtitles.org/xml-rpc
// Anonymous login -> SearchSubtitles -> returns SubDownloadLink (gzip).
const xmlrpc = require("xmlrpc");
const axios = require("axios");
const zlib = require("zlib");
const { resolveLang } = require("../languages");

// OpenSubtitles requires a registered user-agent. `osmc-osmc` is the public UA
// of the OSMC media center addon and is known to work. For a production
// deployment, register your own UA at https://www.opensubtitles.org/ and set
// it via OPENSUBTITLES_USER_AGENT env var.
const USER_AGENT = process.env.OPENSUBTITLES_USER_AGENT || "osmc-osmc";
const ENDPOINT = "https://api.opensubtitles.org/xml-rpc";

// One token per (user,pass) combination — anonymous users share a single
// token. Tokens are valid for ~15min so we refresh every 10.
const tokenCache = new Map();

function getClient() {
  return xmlrpc.createSecureClient({ url: ENDPOINT });
}

function call(method, params) {
  return new Promise((resolve, reject) => {
    getClient().methodCall(method, params, (err, val) => {
      if (err) return reject(err);
      resolve(val);
    });
  });
}

async function login(username = "", password = "") {
  const key = `${username}:${password}`;
  const cached = tokenCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.token;
  try {
    const res = await call("LogIn", [username, password, "en", USER_AGENT]);
    if (!res || !res.token) throw new Error(res ? res.status : "no token");
    tokenCache.set(key, { token: res.token, at: Date.now() });
    return res.token;
  } catch (err) {
    console.warn("[opensubtitles] login failed:", err.message);
    return null;
  }
}

function imdbNumeric(imdbId) {
  // tt0111161 -> 0111161
  return String(imdbId).replace(/^tt/i, "");
}

async function fetchOpenSubtitles({
  imdbId,
  season,
  episode,
  username,
  password,
}) {
  const token = await login(username || "", password || "");
  if (!token) return [];

  const query = {
    imdbid: imdbNumeric(imdbId),
  };
  if (season != null) query.season = String(season);
  if (episode != null) query.episode = String(episode);

  let res;
  try {
    res = await call("SearchSubtitles", [token, [query], { limit: 200 }]);
  } catch (err) {
    console.warn("[opensubtitles] search failed:", err.message);
    return [];
  }

  if (!res || !Array.isArray(res.data)) return [];

  // Map + filter to SRT/VTT only; keep top N per language by downloads to
  // avoid overwhelming the Stremio subtitle list.
  const PER_LANG_LIMIT = 4;
  const perLangCount = new Map();
  return res.data
    .map((s) => {
      const fmt = (s.SubFormat || "srt").toLowerCase();
      if (fmt !== "srt" && fmt !== "vtt") return null;
      const lang = resolveLang(s.SubLanguageID) || resolveLang(s.ISO639);
      if (!lang) return null;
      return {
        id: `os:${s.IDSubtitleFile}`,
        url: s.SubDownloadLink,
        gzipped: true,
        lang: lang.iso2,
        langCode3: lang.code,
        langName: lang.name,
        source: "opensubtitles",
        format: fmt,
        encoding: s.SubEncoding,
        rating: parseFloat(s.SubRating || "0"),
        downloads: parseInt(s.SubDownloadsCnt || "0", 10),
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.downloads || 0) - (a.downloads || 0))
    .filter((s) => {
      const n = perLangCount.get(s.lang) || 0;
      if (n >= PER_LANG_LIMIT) return false;
      perLangCount.set(s.lang, n + 1);
      return true;
    });
}

// Helper: download + gunzip a SubDownloadLink (anonymous, rate-limited)
async function downloadOpenSubtitlesUrl(url) {
  const { data } = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 15_000,
    headers: { "User-Agent": USER_AGENT },
  });
  return zlib.gunzipSync(Buffer.from(data));
}

// Higher-quota path: use the XML-RPC DownloadSubtitles call. Requires a token
// (anonymous works but shares quota; logging in with credentials gives more).
async function downloadById(idSubtitleFile, { username, password } = {}) {
  const token = await login(username || "", password || "");
  if (!token) throw new Error("opensubtitles login failed");
  const res = await call("DownloadSubtitles", [token, [String(idSubtitleFile)]]);
  if (!res || !Array.isArray(res.data) || !res.data.length) {
    throw new Error("opensubtitles DownloadSubtitles: no data");
  }
  const b64 = res.data[0].data;
  if (!b64) throw new Error("opensubtitles DownloadSubtitles: empty payload");
  return zlib.gunzipSync(Buffer.from(b64, "base64"));
}

// Given an OpenSubtitles SubDownloadLink, extract the file id (it's the
// numeric segment before .gz in /filead/<id>.gz).
function idFromDownloadLink(url) {
  const m = String(url).match(/\/filead\/(\d+)\.gz/i);
  return m ? m[1] : null;
}

module.exports = {
  fetchOpenSubtitles,
  downloadOpenSubtitlesUrl,
  downloadById,
  idFromDownloadLink,
};
