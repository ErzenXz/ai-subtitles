// Gemini-powered SRT translator.
// Strategy: keep cue boundaries fixed; only the cue *text* is translated.
// Cues are batched (~40 per request) to keep latency low and preserve context.
//
// Requests use Gemini structured output (responseSchema -> JSON array of
// translated lines) so cue alignment never depends on the model formatting
// numbered text correctly. Thinking is tuned per model family for latency:
// translation is a low-reasoning task, so we keep thinking minimal where the
// API allows it. Models that reject either feature are detected at runtime
// and the request is retried without it (capability remembered per model).
const { GoogleGenAI, Type } = require("@google/genai");
const { langName } = require("./languages");
const { DEFAULT_GEMINI_MODEL } = require("./constants");

const BATCH_SIZE = 40;

// Runtime capability flags, learned from API errors. Keyed by model id.
const modelQuirks = new Map(); // id -> { noThinkingConfig?: true, noJsonSchema?: true }

function quirksFor(model) {
  let q = modelQuirks.get(model);
  if (!q) {
    q = {};
    modelQuirks.set(model, q);
  }
  return q;
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// Translation needs almost no reasoning; spend the latency budget on output.
// - Gemini 3.x: only `thinkingLevel` is accepted ("low" = fastest).
// - Gemini 2.5 Flash family: thinking can be fully disabled via budget 0.
// - Gemini 2.5 Pro: thinking cannot be disabled; let the API pick (dynamic).
function thinkingConfigFor(model) {
  const id = String(model || "").toLowerCase();
  if (/^gemini-3/.test(id)) return { thinkingLevel: "low" };
  if (/^gemini-2\.5-flash/.test(id)) return { thinkingBudget: 0 };
  return null;
}

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    lines: {
      type: Type.ARRAY,
      description: "Translated subtitle lines, same order and count as input.",
      items: { type: Type.STRING },
    },
  },
  required: ["lines"],
};

function buildPrompt({ targetLang, sourceLang, lines, json }) {
  const target = langName(targetLang);
  const source = sourceLang ? langName(sourceLang) : "the source language";
  const numbered = lines.map((t, i) => `[${i + 1}] ${t}`).join("\n");
  const outputRule = json
    ? `- Return JSON with a "lines" array of exactly ${lines.length} strings: lines[0] is the translation of [1], lines[1] of [2], and so on. Do NOT include the [N] markers in the output.`
    : `- Output the SAME number of lines as input.
- Keep the [N] line markers exactly. Do NOT merge, split, reorder or add lines.`;
  return `You are a professional subtitle translator.
Translate the following subtitle lines from ${source} into ${target}.

Rules:
${outputRule}
- Preserve inline tags like <i>, <b>, {\\an8}, line breaks within a cue.
- Preserve names, brand names, song titles untranslated unless commonly localized.
- Use natural, idiomatic ${target}. Match register (formal/informal) of original.
- Keep each translated cue concise enough for subtitle display.
- Never add commentary or explanations.

Input:
${numbered}`;
}

function parseNumbered(output, expected) {
  const lines = output.split(/\n/);
  const map = new Map();
  let currentIdx = null;
  let buf = [];
  function commit() {
    if (currentIdx != null) {
      map.set(currentIdx, buf.join("\n").trim());
    }
  }
  for (const raw of lines) {
    const m = raw.match(/^\s*\[(\d+)\]\s?(.*)$/);
    if (m) {
      commit();
      currentIdx = parseInt(m[1], 10);
      buf = [m[2]];
    } else if (currentIdx != null) {
      buf.push(raw);
    }
  }
  commit();
  const out = new Array(expected);
  for (let i = 1; i <= expected; i++) out[i - 1] = map.get(i) ?? null;
  return out;
}

function parseJsonLines(output, expected) {
  let parsed;
  try {
    parsed = JSON.parse(output);
  } catch {
    return null;
  }
  const lines = Array.isArray(parsed) ? parsed : parsed?.lines;
  if (!Array.isArray(lines)) return null;
  const out = new Array(expected);
  for (let i = 0; i < expected; i++) {
    const v = lines[i];
    out[i] = typeof v === "string" && v.trim() ? v.trim() : null;
  }
  return out;
}

function isThinkingConfigError(err) {
  return /thinking_?(level|budget|config)/i.test(err?.message || "");
}

function isJsonSchemaError(err) {
  return /response_?(schema|mime_?type)|json mode|structured output/i.test(
    err?.message || "",
  );
}

async function translateBatch({ ai, model, targetLang, sourceLang, lines }) {
  const quirks = quirksFor(model);
  const useJson = !quirks.noJsonSchema;
  const config = {
    temperature: 0.2,
    // Generous cap: thinking tokens (where enabled) and JSON syntax both
    // count toward output. A tight cap truncates the JSON mid-array.
    maxOutputTokens: Math.max(4096, lines.length * 200),
  };
  if (useJson) {
    config.responseMimeType = "application/json";
    config.responseSchema = RESPONSE_SCHEMA;
  }
  const thinking = quirks.noThinkingConfig ? null : thinkingConfigFor(model);
  if (thinking) config.thinkingConfig = thinking;

  const prompt = buildPrompt({ targetLang, sourceLang, lines, json: useJson });

  let resp;
  try {
    resp = await ai.models.generateContent({ model, contents: prompt, config });
  } catch (err) {
    // Model rejected a feature -> remember and retry once without it.
    if (config.thinkingConfig && isThinkingConfigError(err)) {
      quirks.noThinkingConfig = true;
      return translateBatch({ ai, model, targetLang, sourceLang, lines });
    }
    if (useJson && isJsonSchemaError(err)) {
      quirks.noJsonSchema = true;
      return translateBatch({ ai, model, targetLang, sourceLang, lines });
    }
    throw err;
  }

  const text = (resp.text ?? "").trim();
  const parsed = useJson
    ? (parseJsonLines(text, lines.length) ?? parseNumbered(text, lines.length))
    : parseNumbered(text, lines.length);
  return parsed;
}

async function translateCues({
  cues,
  targetLang,
  sourceLang,
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  onProgress,
}) {
  if (!apiKey) throw new Error("Missing Gemini API key");
  const ai = new GoogleGenAI({ apiKey });

  const batches = chunk(cues, BATCH_SIZE);
  const translated = new Array(cues.length);
  let done = 0;
  let failedBatches = 0;
  let firstError = null;

  // Run batches with limited concurrency to respect rate limits
  const CONCURRENCY = 4;
  let i = 0;
  async function worker() {
    while (i < batches.length) {
      const myIdx = i++;
      const batch = batches[myIdx];
      const offset = myIdx * BATCH_SIZE;
      const lines = batch.map((c) => c.text);
      let attempt = 0;
      let lastErr;
      while (attempt < 3) {
        try {
          const parsed = await translateBatch({
            ai,
            model,
            targetLang,
            sourceLang,
            lines,
          });
          for (let k = 0; k < lines.length; k++) {
            translated[offset + k] = parsed?.[k] ?? lines[k]; // fallback to original
          }
          break;
        } catch (err) {
          lastErr = err;
          attempt++;
          await new Promise((r) => setTimeout(r, 500 * attempt));
        }
      }
      if (attempt >= 3) {
        console.warn(
          "[translator] batch failed, keeping originals:",
          lastErr?.message,
        );
        failedBatches++;
        firstError = firstError || lastErr;
        for (let k = 0; k < lines.length; k++) {
          translated[offset + k] = lines[k];
        }
      }
      done += batch.length;
      onProgress?.(done, cues.length);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, batches.length) }, worker),
  );

  // If nothing translated, surface the error instead of silently returning the
  // source text as if it were a translation (bad API key, quota, wrong model).
  if (failedBatches === batches.length) {
    throw new Error(
      `translation failed for all batches: ${firstError?.message || "unknown error"}`,
    );
  }

  return cues.map((c, i) => ({ ...c, text: translated[i] || c.text }));
}

module.exports = { translateCues };
