const DEFAULT_TARGET_LANG = process.env.DEFAULT_TARGET_LANG || "sq";
const DEFAULT_SOURCE_LANG = process.env.DEFAULT_SOURCE_LANG || "en";
const DEFAULT_GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-3-flash-preview";

module.exports = {
  DEFAULT_TARGET_LANG,
  DEFAULT_SOURCE_LANG,
  DEFAULT_GEMINI_MODEL,
};
