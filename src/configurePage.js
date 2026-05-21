// Lightweight HTML page served at "/configure" and "/" so users can build their
// own personalized addon install URL with their Gemini key + target language.
const { LANGUAGES } = require("./languages");
const {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_SOURCE_LANG,
  DEFAULT_TARGET_LANG,
} = require("./constants");
const { FALLBACK_MODELS } = require("./geminiModels");

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function langOptions(selected) {
  return LANGUAGES.map(
    (l) =>
      `<option value="${escapeHtml(l.iso2)}"${l.iso2 === selected ? " selected" : ""}>${escapeHtml(l.name)}</option>`,
  ).join("");
}

function modelOptions(selected) {
  return FALLBACK_MODELS.map((model) => {
    const label = `${model.id}${model.id === DEFAULT_GEMINI_MODEL ? " (default)" : ""}`;
    return `<option value="${escapeHtml(model.id)}"${model.id === selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
  }).join("");
}

function safeConfig(config) {
  return {
    geminiApiKey: typeof config.geminiApiKey === "string" ? config.geminiApiKey : "",
    targetLang: typeof config.targetLang === "string" ? config.targetLang : DEFAULT_TARGET_LANG,
    preferredSourceLang:
      typeof config.preferredSourceLang === "string"
        ? config.preferredSourceLang
        : DEFAULT_SOURCE_LANG,
    model: typeof config.model === "string" ? config.model : DEFAULT_GEMINI_MODEL,
    wyzieApiKey: typeof config.wyzieApiKey === "string" ? config.wyzieApiKey : "",
    osUsername: typeof config.osUsername === "string" ? config.osUsername : "",
    osPassword: typeof config.osPassword === "string" ? config.osPassword : "",
  };
}

function renderConfigurePage({ config = {} } = {}) {
  const initial = safeConfig(config);
  const initialJson = JSON.stringify(initial).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SubLingua - AI Subtitles for Stremio</title>
  <style>
    :root { color-scheme: dark; --bg:#0c0c10; --panel:#16161c; --border:#262631;
            --text:#e6e6ea; --muted:#8a8a96; --accent:#6e7bff; --danger:#ff7878; --ok:#8ee6aa; }
    * { box-sizing: border-box; }
    html,body { margin:0; padding:0; background:var(--bg); color:var(--text);
                font:15px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Inter,sans-serif; }
    .wrap { max-width: 680px; margin: 6vh auto 12vh; padding: 0 24px; }
    h1 { font-size: 28px; margin: 0 0 6px; letter-spacing: 0; }
    p.lead { color: var(--muted); margin: 0 0 28px; }
    .card { background: var(--panel); border:1px solid var(--border); border-radius: 8px;
            padding: 22px; }
    label { display:block; margin: 14px 0 6px; font-size: 13px; color: var(--muted); }
    input, select {
      width:100%; padding: 10px 12px; background:#0f0f15; color:var(--text);
      border:1px solid var(--border); border-radius: 8px; font: inherit;
    }
    input:focus, select:focus { outline: none; border-color: var(--accent); }
    .row { display:grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .actions { display:flex; flex-wrap:wrap; gap: 10px; margin-top: 22px; }
    button, a.btn {
      display:inline-flex; align-items:center; justify-content:center;
      padding: 10px 16px; border-radius: 8px; border:1px solid var(--border);
      background:#1c1c24; color: var(--text); font: inherit; text-decoration: none;
      cursor: pointer;
    }
    button.primary, a.btn.primary { background: var(--accent); border-color: var(--accent); color:#fff; }
    button:disabled { cursor:not-allowed; opacity:.52; }
    code.url { display:block; word-break:break-all; padding: 10px 12px;
               background:#0f0f15; border:1px solid var(--border); border-radius: 8px;
               color: var(--muted); margin-top: 14px; font-size: 12px; }
    .hint { font-size: 12px; color: var(--muted); margin-top: 6px; }
    .status { min-height: 18px; font-size: 12px; color: var(--muted); margin-top: 8px; }
    .status.ok { color: var(--ok); }
    .status.err { color: var(--danger); }
    a { color: var(--accent); }
    @media (max-width: 640px) {
      .row { grid-template-columns: 1fr; }
      .actions button { width: 100%; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>SubLingua</h1>
    <p class="lead">AI subtitles, on demand, in any language. Brings your own Gemini key, picks any target language.</p>

    <div class="card">
      <label for="key">Google Gemini API key
        <span class="hint">- free at <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">aistudio.google.com</a></span>
      </label>
      <input id="key" type="password" placeholder="AIza..." autocomplete="off" value="${escapeHtml(initial.geminiApiKey)}" />
      <p class="hint">Required. Each user brings their own key; the deployed addon has no shared Gemini key.</p>

      <div class="row">
        <div>
          <label for="target">Translate into</label>
          <select id="target">${langOptions(initial.targetLang)}</select>
        </div>
        <div>
          <label for="source">Preferred source language</label>
          <select id="source">
            <option value="auto"${initial.preferredSourceLang === "auto" ? " selected" : ""}>Auto (best available)</option>
            ${langOptions(initial.preferredSourceLang)}
          </select>
        </div>
      </div>

      <label for="model">Gemini model</label>
      <select id="model">${modelOptions(initial.model)}</select>
      <div id="modelStatus" class="status">Enter your Gemini key to load models available to your account.</div>

      <details class="sources">
        <summary>Subtitle sources (optional, but recommended for real subtitles)</summary>
        <p class="hint" style="margin-top:10px">
          Without at least one of these the addon may only return placeholder subtitles
          (e.g. OpenSubtitles' anonymous &quot;Become VIP Member&quot; line). Use either
          a free Wyzie key, OpenSubtitles credentials, or both.
        </p>

        <label for="wyzie">Wyzie API key
          <span class="hint">- claim a free key at <a href="https://store.wyzie.io/redeem" target="_blank" rel="noreferrer">store.wyzie.io/redeem</a></span>
        </label>
        <input id="wyzie" type="password" placeholder="(optional, falls back to deployer's WYZIE_KEY env var)" autocomplete="off" value="${escapeHtml(initial.wyzieApiKey)}" />

        <div class="row">
          <div>
            <label for="osUser">OpenSubtitles username
              <span class="hint">- free at <a href="https://www.opensubtitles.org/newuser" target="_blank" rel="noreferrer">opensubtitles.org</a></span>
            </label>
            <input id="osUser" type="text" autocomplete="off" value="${escapeHtml(initial.osUsername)}" />
          </div>
          <div>
            <label for="osPass">OpenSubtitles password</label>
            <input id="osPass" type="password" autocomplete="new-password" value="${escapeHtml(initial.osPassword)}" />
          </div>
        </div>
      </details>

      <div class="actions">
        <button id="install" class="primary">Install in Stremio</button>
        <button id="copy">Copy install URL</button>
        <button id="reloadModels" type="button">Reload models</button>
      </div>

      <code class="url" id="urlOut">Configure to see install URL.</code>
      <p class="hint">Your API key is encoded into the install URL and stored in your Stremio addon configuration. It is only sent to this addon when fetching Gemini models or translating subtitles, then forwarded to Google's Gemini API.</p>
    </div>
  </div>

  <script>
    const initialConfig = ${initialJson};
    const fallbackModels = ${JSON.stringify(FALLBACK_MODELS).replace(/</g, "\\u003c")};

    const els = {
      key: document.getElementById('key'),
      target: document.getElementById('target'),
      source: document.getElementById('source'),
      model: document.getElementById('model'),
      modelStatus: document.getElementById('modelStatus'),
      install: document.getElementById('install'),
      copy: document.getElementById('copy'),
      reloadModels: document.getElementById('reloadModels'),
      urlOut: document.getElementById('urlOut'),
      wyzie: document.getElementById('wyzie'),
      osUser: document.getElementById('osUser'),
      osPass: document.getElementById('osPass'),
    };

    function setStatus(text, type) {
      els.modelStatus.textContent = text;
      els.modelStatus.className = 'status' + (type ? ' ' + type : '');
    }

    function setModelOptions(models, selected) {
      const wanted = selected || els.model.value || initialConfig.model;
      const list = Array.isArray(models) && models.length ? models : fallbackModels;
      els.model.innerHTML = '';
      for (const model of list) {
        const opt = document.createElement('option');
        opt.value = model.id;
        opt.textContent = model.id + (model.name && model.name !== model.id ? ' - ' + model.name : '');
        els.model.appendChild(opt);
      }
      if (list.some((model) => model.id === wanted)) {
        els.model.value = wanted;
      }
    }

    function hasKey() {
      return els.key.value.trim().length > 0;
    }

    function buildUrl() {
      const cfg = {
        geminiApiKey: els.key.value.trim(),
        targetLang: els.target.value,
        preferredSourceLang: els.source.value,
        model: els.model.value,
      };
      const wyzie = els.wyzie.value.trim();
      const osUser = els.osUser.value.trim();
      const osPass = els.osPass.value;
      if (wyzie) cfg.wyzieApiKey = wyzie;
      if (osUser) cfg.osUsername = osUser;
      if (osPass) cfg.osPassword = osPass;
      const encoded = encodeURIComponent(JSON.stringify(cfg));
      const proto = location.protocol === 'https:' ? 'https' : 'http';
      return proto + '://' + location.host + '/' + encoded + '/manifest.json';
    }

    function refresh() {
      const ready = hasKey();
      els.install.disabled = !ready;
      els.copy.disabled = !ready;
      els.urlOut.textContent = ready ? buildUrl() : 'Enter a Gemini API key to generate your install URL.';
    }

    let loadTimer = null;
    let loadSeq = 0;
    async function loadModels() {
      const key = els.key.value.trim();
      refresh();
      if (!key) {
        setModelOptions(fallbackModels, initialConfig.model);
        setStatus('Enter your Gemini key to load models available to your account.', '');
        return;
      }

      const seq = ++loadSeq;
      els.reloadModels.disabled = true;
      setStatus('Loading Gemini models...', '');
      try {
        const resp = await fetch('/gemini-models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key }),
        });
        const data = await resp.json();
        if (seq !== loadSeq) return;
        setModelOptions(data.models, els.model.value);
        if (resp.ok) {
          setStatus('Loaded ' + data.models.length + ' Gemini text models for this key.', 'ok');
        } else {
          setStatus(data.error || 'Could not load models. Showing fallback models.', 'err');
        }
      } catch (err) {
        if (seq !== loadSeq) return;
        setModelOptions(fallbackModels, els.model.value);
        setStatus('Could not reach the model list endpoint. Showing fallback models.', 'err');
      } finally {
        if (seq === loadSeq) els.reloadModels.disabled = false;
        refresh();
      }
    }

    function scheduleModelLoad() {
      clearTimeout(loadTimer);
      loadTimer = setTimeout(loadModels, 450);
    }

    ['input','change'].forEach(ev => {
      [els.key, els.target, els.source, els.model, els.wyzie, els.osUser, els.osPass].forEach(el => el.addEventListener(ev, refresh));
    });
    els.key.addEventListener('input', scheduleModelLoad);
    els.reloadModels.addEventListener('click', loadModels);

    els.install.addEventListener('click', () => {
      if (!hasKey()) return;
      window.location.href = buildUrl().replace(/^https?:/, 'stremio:');
    });
    els.copy.addEventListener('click', async () => {
      if (!hasKey()) return;
      try {
        await navigator.clipboard.writeText(buildUrl());
        els.copy.textContent = 'Copied!';
        setTimeout(() => els.copy.textContent = 'Copy install URL', 1200);
      } catch {}
    });

    setModelOptions(fallbackModels, initialConfig.model);
    refresh();
    if (hasKey()) loadModels();
  </script>
</body>
</html>`;
}

module.exports = { renderConfigurePage };
