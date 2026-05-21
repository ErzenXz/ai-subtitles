const { LANGUAGES } = require("./languages");
const {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_SOURCE_LANG,
  DEFAULT_TARGET_LANG,
} = require("./constants");

const TARGET_LANG_OPTIONS = LANGUAGES.map((l) => l.iso2);

const manifest = {
  id: "community.sublingua",
  version: "0.1.0",
  name: "SubLingua",
  description:
    "AI subtitles, on demand, in any language. Fetches subtitles from multiple sources and translates them with Google Gemini.",
  resources: ["subtitles"],
  types: ["movie", "series"],
  catalogs: [],
  // The user must configure their own Gemini API key + preferred target language
  config: [
    {
      key: "geminiApiKey",
      type: "text",
      title: "Google Gemini API key (free at aistudio.google.com)",
      required: true,
    },
    {
      key: "targetLang",
      type: "select",
      title: "Translate subtitles into",
      options: TARGET_LANG_OPTIONS,
      default: DEFAULT_TARGET_LANG,
      required: false,
    },
    {
      key: "preferredSourceLang",
      type: "select",
      title: "Preferred source language (used as input for translation)",
      options: ["auto", ...TARGET_LANG_OPTIONS],
      default: DEFAULT_SOURCE_LANG,
      required: false,
    },
    {
      key: "model",
      type: "select",
      title: "Gemini model",
      options: [
        "gemini-3-flash-preview",
        "gemini-3.1-flash-lite",
        "gemini-2.5-flash",
        "gemini-2.5-flash-lite",
        "gemini-2.5-pro",
      ],
      default: DEFAULT_GEMINI_MODEL,
      required: false,
    },
    {
      key: "wyzieApiKey",
      type: "text",
      title: "Wyzie API key (optional, free at store.wyzie.io/redeem)",
      required: false,
    },
    {
      key: "osUsername",
      type: "text",
      title: "OpenSubtitles username (optional, for higher download quota)",
      required: false,
    },
    {
      key: "osPassword",
      type: "password",
      title: "OpenSubtitles password",
      required: false,
    },
  ],
  behaviorHints: {
    configurable: true,
    configurationRequired: false,
  },
  idPrefixes: ["tt"],
  logo: undefined,
};

module.exports = { manifest };
