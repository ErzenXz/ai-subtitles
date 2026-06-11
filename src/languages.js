// ISO 639-2/3 language mapping used for OpenSubtitles + display
// Subset of languages most commonly available on subtitle sources.
const LANGUAGES = [
  { code: "eng", iso2: "en", name: "English" },
  { code: "spa", iso2: "es", name: "Spanish" },
  { code: "fre", iso2: "fr", name: "French" },
  { code: "ger", iso2: "de", name: "German" },
  { code: "ita", iso2: "it", name: "Italian" },
  { code: "por", iso2: "pt", name: "Portuguese" },
  { code: "rus", iso2: "ru", name: "Russian" },
  { code: "ara", iso2: "ar", name: "Arabic" },
  { code: "tur", iso2: "tr", name: "Turkish" },
  { code: "pol", iso2: "pl", name: "Polish" },
  { code: "dut", iso2: "nl", name: "Dutch" },
  { code: "swe", iso2: "sv", name: "Swedish" },
  { code: "nor", iso2: "no", name: "Norwegian" },
  { code: "dan", iso2: "da", name: "Danish" },
  { code: "fin", iso2: "fi", name: "Finnish" },
  { code: "gre", iso2: "el", name: "Greek" },
  { code: "heb", iso2: "he", name: "Hebrew" },
  { code: "hin", iso2: "hi", name: "Hindi" },
  { code: "ind", iso2: "id", name: "Indonesian" },
  { code: "jpn", iso2: "ja", name: "Japanese" },
  { code: "kor", iso2: "ko", name: "Korean" },
  { code: "chi", iso2: "zh", name: "Chinese" },
  { code: "vie", iso2: "vi", name: "Vietnamese" },
  { code: "tha", iso2: "th", name: "Thai" },
  { code: "rum", iso2: "ro", name: "Romanian" },
  { code: "hun", iso2: "hu", name: "Hungarian" },
  { code: "cze", iso2: "cs", name: "Czech" },
  { code: "slo", iso2: "sk", name: "Slovak" },
  { code: "bul", iso2: "bg", name: "Bulgarian" },
  { code: "ukr", iso2: "uk", name: "Ukrainian" },
  { code: "srp", iso2: "sr", name: "Serbian" },
  { code: "hrv", iso2: "hr", name: "Croatian" },
  { code: "bos", iso2: "bs", name: "Bosnian" },
  { code: "alb", iso2: "sq", name: "Albanian" },
  { code: "mac", iso2: "mk", name: "Macedonian" },
  { code: "slv", iso2: "sl", name: "Slovenian" },
  { code: "cat", iso2: "ca", name: "Catalan" },
  { code: "per", iso2: "fa", name: "Persian" },
  { code: "ben", iso2: "bn", name: "Bengali" },
  { code: "tam", iso2: "ta", name: "Tamil" },
  { code: "tel", iso2: "te", name: "Telugu" },
  { code: "mar", iso2: "mr", name: "Marathi" },
  { code: "urd", iso2: "ur", name: "Urdu" },
  { code: "may", iso2: "ms", name: "Malay" },
  { code: "fil", iso2: "tl", name: "Filipino" },
  { code: "afr", iso2: "af", name: "Afrikaans" },
  { code: "swa", iso2: "sw", name: "Swahili" },
  { code: "ice", iso2: "is", name: "Icelandic" },
  { code: "lit", iso2: "lt", name: "Lithuanian" },
  { code: "lav", iso2: "lv", name: "Latvian" },
  { code: "est", iso2: "et", name: "Estonian" },
  { code: "geo", iso2: "ka", name: "Georgian" },
  { code: "arm", iso2: "hy", name: "Armenian" },
  { code: "aze", iso2: "az", name: "Azerbaijani" },
  // OpenSubtitles' special code for Brazilian Portuguese; Stremio displays it.
  { code: "pob", iso2: "pb", name: "Portuguese (BR)" },
];

// ISO 639-2/T (and legacy OpenSubtitles) spellings -> our canonical iso2.
// Sources are inconsistent: the official Stremio OS addon uses T-codes
// (ron, ell, fra...), the XML-RPC API uses B-codes (rum, gre, fre...).
const CODE_ALIASES = {
  sqi: "sq",
  ell: "el",
  ron: "ro",
  fra: "fr",
  deu: "de",
  nld: "nl",
  ces: "cs",
  slk: "sk",
  zho: "zh",
  fas: "fa",
  msa: "ms",
  isl: "is",
  kat: "ka",
  hye: "hy",
  mkd: "mk",
  eus: "eu",
  scc: "sr", // legacy OpenSubtitles Serbian
  scr: "hr", // legacy OpenSubtitles Croatian
};

const byIso2 = new Map(LANGUAGES.map((l) => [l.iso2, l]));
const byCode = new Map(LANGUAGES.map((l) => [l.code, l]));
const byName = new Map(
  LANGUAGES.map((l) => [l.name.toLowerCase(), l]),
);

function resolveLang(input) {
  if (!input) return null;
  const v = String(input).trim().toLowerCase();
  return (
    byIso2.get(v) ||
    byCode.get(v) ||
    byName.get(v) ||
    (CODE_ALIASES[v] ? byIso2.get(CODE_ALIASES[v]) : null) ||
    null
  );
}

function langName(input) {
  const r = resolveLang(input);
  return r ? r.name : input;
}

module.exports = { LANGUAGES, resolveLang, langName };
