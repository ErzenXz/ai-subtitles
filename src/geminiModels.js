const axios = require("axios");
const { DEFAULT_GEMINI_MODEL } = require("./constants");

const GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";

const FALLBACK_MODELS = [
  {
    id: "gemini-3-flash-preview",
    name: "Gemini 3 Flash Preview",
    description: "Default fast translation model.",
  },
  {
    id: "gemini-3.1-flash-lite",
    name: "Gemini 3.1 Flash-Lite",
    description: "Fast, lightweight fallback.",
  },
  {
    id: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    description: "Stable Flash fallback.",
  },
  {
    id: "gemini-2.5-flash-lite",
    name: "Gemini 2.5 Flash-Lite",
    description: "Low-cost stable fallback.",
  },
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    description: "Higher-quality fallback.",
  },
];

function modelId(name) {
  return String(name || "").replace(/^models\//, "");
}

function isTextGenerationModel(model) {
  const id = modelId(model.name);
  const methods = model.supportedGenerationMethods || [];
  if (!id.startsWith("gemini-")) return false;
  if (!methods.includes("generateContent")) return false;
  if (/embedding|aqa|imagen|veo|tts|live|image/i.test(id)) return false;
  return true;
}

function formatModel(model) {
  const id = modelId(model.name);
  return {
    id,
    name: model.displayName || id,
    description: model.description || "",
    inputTokenLimit: model.inputTokenLimit,
    outputTokenLimit: model.outputTokenLimit,
    thinking: model.thinking === true || undefined,
    family: /^gemini-(\d+(?:\.\d+)?)/.exec(id)?.[1] || null,
  };
}

function sortModels(a, b) {
  if (a.id === DEFAULT_GEMINI_MODEL) return -1;
  if (b.id === DEFAULT_GEMINI_MODEL) return 1;
  const score = (id) => {
    if (id.includes("3") && id.includes("flash")) return 0;
    if (id.includes("flash")) return 1;
    if (id.includes("pro")) return 2;
    return 3;
  };
  return score(a.id) - score(b.id) || a.id.localeCompare(b.id);
}

async function listGeminiModels(apiKey) {
  if (!apiKey) {
    throw Object.assign(new Error("Missing Gemini API key"), { statusCode: 400 });
  }

  const models = [];
  let pageToken = null;
  do {
    const params = { key: apiKey };
    if (pageToken) params.pageToken = pageToken;
    const { data } = await axios.get(GEMINI_MODELS_URL, {
      params,
      timeout: 15_000,
    });
    if (Array.isArray(data.models)) {
      models.push(...data.models);
    }
    pageToken = data.nextPageToken || null;
  } while (pageToken);

  const seen = new Set();
  return models
    .filter(isTextGenerationModel)
    .map(formatModel)
    .filter((model) => {
      if (seen.has(model.id)) return false;
      seen.add(model.id);
      return true;
    })
    .sort(sortModels);
}

async function geminiModelsRoute(req, res) {
  const apiKey = String(req.body?.key || "").trim();
  try {
    const models = await listGeminiModels(apiKey);
    res.setHeader("Cache-Control", "no-store");
    res.json({ models, fallbackModels: FALLBACK_MODELS });
  } catch (err) {
    const status = err.response?.status || err.statusCode || 502;
    const message =
      err.response?.data?.error?.message ||
      err.message ||
      "failed to fetch Gemini models";
    res.status(status).json({
      error: message,
      models: FALLBACK_MODELS,
      fallbackModels: FALLBACK_MODELS,
    });
  }
}

module.exports = {
  FALLBACK_MODELS,
  geminiModelsRoute,
  listGeminiModels,
};
