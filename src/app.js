// Express app — used both by local server and the Vercel serverless wrapper.
const express = require("express");
const cors = require("cors");
const { manifest } = require("./manifest");
const { handleSubtitles } = require("./addon");
const { translateRoute, subtitleProxyRoute } = require("./translateRoute");
const { renderConfigurePage } = require("./configurePage");
const { geminiModelsRoute } = require("./geminiModels");

function decodeConfig(configParam) {
  if (!configParam) return {};
  const raw = String(configParam);
  const candidates = [raw];
  try {
    candidates.push(decodeURIComponent(raw));
  } catch {
    // Express usually decodes route params already.
  }
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      // Try next form.
    }
  }
  return {};
}

function applyAddonCacheHeaders(res, payload) {
  if (!payload.cacheMaxAge) return;
  // s-maxage opts the response into Vercel's edge cache (max-age alone is
  // client-only there).
  const parts = [
    `max-age=${payload.cacheMaxAge}`,
    `s-maxage=${payload.cacheMaxAge}`,
  ];
  if (payload.staleRevalidate) {
    parts.push(`stale-while-revalidate=${payload.staleRevalidate}`);
  }
  if (payload.staleError) {
    parts.push(`stale-if-error=${payload.staleError}`);
  }
  res.setHeader("Cache-Control", parts.join(", "));
}

function createApp({ publicUrl } = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "8kb" }));

  // Resolve a publicUrl from request if not given (Vercel doesn't know it ahead of time)
  app.use((req, res, next) => {
    const proto =
      req.headers["x-forwarded-proto"] ||
      (req.connection.encrypted ? "https" : "http");
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    req.publicUrl = publicUrl || `${proto}://${host}`;
    next();
  });

  // Configure / landing page
  app.get(["/", "/configure"], (req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(renderConfigurePage({ config: {} }));
  });
  // Configured form also reachable inside Stremio via /<config>/configure
  app.get("/:config/configure", (req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(renderConfigurePage({ config: decodeConfig(req.params.config) }));
  });

  app.post("/gemini-models", (req, res, next) => {
    geminiModelsRoute(req, res).catch(next);
  });

  // Translate + sub-proxy endpoints (must be before Stremio JSON routes)
  app.get("/translate.srt", (req, res, next) => {
    translateRoute(req, res).catch(next);
  });
  app.get("/sub.srt", (req, res, next) => {
    subtitleProxyRoute(req, res).catch(next);
  });

  app.get(["/manifest.json", "/:config/manifest.json"], (req, res) => {
    res.json(manifest);
  });

  app.get(
    [
      "/subtitles/:type/:id.json",
      "/subtitle/:type/:id.json",
      "/:config/subtitles/:type/:id.json",
      "/:config/subtitle/:type/:id.json",
      "/subtitles/:type/:id/:extra.json",
      "/subtitle/:type/:id/:extra.json",
      "/:config/subtitles/:type/:id/:extra.json",
      "/:config/subtitle/:type/:id/:extra.json",
    ],
    async (req, res, next) => {
      try {
        const payload = await handleSubtitles({
          type: req.params.type,
          id: req.params.id,
          extra: req.params.extra,
          config: decodeConfig(req.params.config),
          publicUrl: req.publicUrl,
        });
        applyAddonCacheHeaders(res, payload);
        res.json(payload);
      } catch (err) {
        next(err);
      }
    },
  );

  app.use((req, res) => {
    res.status(404).json({ error: "not found" });
  });

  return app;
}

// Vercel's Express auto-detector treats `src/app.js` as the function entrypoint
// and requires the module to export a callable Express app. Export a default app
// instance, while still exposing `createApp` for the local server / tests.
const defaultApp = createApp();
defaultApp.createApp = createApp;

module.exports = defaultApp;
module.exports.createApp = createApp;
