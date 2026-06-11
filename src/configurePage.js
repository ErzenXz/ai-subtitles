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
  <title>SubLingua &mdash; AI Subtitles for Stremio</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0a0a0f;
      --panel: #141420;
      --panel-2: #0f0f17;
      --border: #272736;
      --border-focus: #5865f2;
      --text: #ecedf2;
      --muted: #9094a6;
      --accent: #5865f2;
      --accent-2: #8b5cf6;
      --danger: #ff7878;
      --ok: #4ade80;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; background: var(--bg); color: var(--text);
      font: 15px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Inter, sans-serif;
    }
    body::before {
      content: ""; position: fixed; inset: 0; pointer-events: none;
      background:
        radial-gradient(600px 300px at 15% -5%, rgba(88,101,242,.18), transparent 70%),
        radial-gradient(500px 280px at 90% 0%, rgba(139,92,246,.14), transparent 70%);
    }
    .wrap { position: relative; max-width: 700px; margin: 0 auto; padding: 7vh 24px 12vh; }
    .brand { display: flex; align-items: center; gap: 14px; margin-bottom: 10px; }
    .logo {
      width: 46px; height: 46px; border-radius: 12px; flex: none;
      display: grid; place-items: center; font-weight: 800; font-size: 19px; color: #fff;
      background: linear-gradient(135deg, var(--accent), var(--accent-2));
      box-shadow: 0 8px 24px rgba(88,101,242,.35);
    }
    h1 { font-size: 30px; margin: 0; letter-spacing: -.02em; }
    p.lead { color: var(--muted); margin: 4px 0 30px; max-width: 56ch; }
    .card {
      background: var(--panel); border: 1px solid var(--border); border-radius: 14px;
      padding: 24px; margin-bottom: 16px;
    }
    .card h2 {
      display: flex; align-items: center; gap: 10px;
      font-size: 15px; margin: 0 0 4px; letter-spacing: 0;
    }
    .step {
      width: 22px; height: 22px; border-radius: 7px; flex: none;
      display: grid; place-items: center; font-size: 12px; font-weight: 700;
      background: rgba(88,101,242,.18); color: #aab4ff;
    }
    .card .sub { color: var(--muted); font-size: 13px; margin: 0 0 14px; }
    label { display: block; margin: 14px 0 6px; font-size: 13px; color: var(--muted); }
    input, select {
      width: 100%; padding: 10px 12px; background: var(--panel-2); color: var(--text);
      border: 1px solid var(--border); border-radius: 9px; font: inherit;
    }
    input:focus, select:focus { outline: none; border-color: var(--border-focus); }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 4px; }
    button, a.btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      padding: 11px 18px; border-radius: 9px; border: 1px solid var(--border);
      background: #1d1d2b; color: var(--text); font: inherit; font-weight: 600;
      text-decoration: none; cursor: pointer; transition: filter .12s ease;
    }
    button:hover:not(:disabled), a.btn:hover { filter: brightness(1.15); }
    button.primary {
      background: linear-gradient(135deg, var(--accent), var(--accent-2));
      border-color: transparent; color: #fff;
    }
    button.ghost { background: transparent; }
    button:disabled { cursor: not-allowed; opacity: .45; }
    code.url {
      display: block; word-break: break-all; padding: 10px 12px;
      background: var(--panel-2); border: 1px solid var(--border); border-radius: 9px;
      color: var(--muted); margin-top: 14px; font-size: 12px;
    }
    .hint { font-size: 12px; color: var(--muted); margin-top: 6px; }
    .hint a, p.lead a { color: #aab4ff; }
    .status { min-height: 18px; font-size: 12px; color: var(--muted); margin-top: 8px; }
    .status.ok { color: var(--ok); }
    .status.err { color: var(--danger); }
    details { margin-top: 4px; }
    summary { cursor: pointer; color: var(--muted); font-size: 14px; }
    .footer { color: var(--muted); font-size: 12px; margin-top: 18px; text-align: center; }
    @media (max-width: 640px) {
      .row { grid-template-columns: 1fr; }
      .actions button, .actions a.btn { width: 100%; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="brand">
      <div class="logo">SL</div>
      <h1>SubLingua</h1>
    </div>
    <p class="lead">AI subtitles, on demand, in any language. Bring your own
      <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">free Gemini key</a>,
      pick a target language, install &mdash; SubLingua finds real subtitles and translates them while you watch.</p>

    <div class="card">
      <h2><span class="step">1</span> Gemini API key</h2>
      <p class="sub">Free at <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">aistudio.google.com</a>.
        Each user brings their own key; the deployed addon has no shared key.</p>
      <input id="key" type="password" placeholder="AIza..." autocomplete="off" value="${escapeHtml(initial.geminiApiKey)}" />
      <div id="modelStatus" class="status">Paste your key &mdash; available models are detected automatically.</div>
    </div>

    <div class="card">
      <h2><span class="step">2</span> Languages &amp; model</h2>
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
      <label for="model">Gemini model <span class="hint">&mdash; auto-detected from your key; Flash models are fastest</span></label>
      <select id="model"></select>
      <div id="modelHint" class="hint"></div>
    </div>

    <div class="card">
      <h2><span class="step">3</span> Subtitle sources</h2>
      <p class="sub">Strongly recommended. Without one of these, OpenSubtitles only serves an anonymous
        rate-limit placeholder instead of real subtitles. Both are free.</p>

      <label for="wyzie">Wyzie API key
        <span class="hint">&mdash; claim free at <a href="https://store.wyzie.io/redeem" target="_blank" rel="noreferrer">store.wyzie.io/redeem</a></span>
      </label>
      <input id="wyzie" type="password" placeholder="(optional)" autocomplete="off" value="${escapeHtml(initial.wyzieApiKey)}" />

      <div class="row">
        <div>
          <label for="osUser">OpenSubtitles username
            <span class="hint">&mdash; free at <a href="https://www.opensubtitles.org/newuser" target="_blank" rel="noreferrer">opensubtitles.org</a></span>
          </label>
          <input id="osUser" type="text" autocomplete="off" value="${escapeHtml(initial.osUsername)}" />
        </div>
        <div>
          <label for="osPass">OpenSubtitles password</label>
          <input id="osPass" type="password" autocomplete="new-password" value="${escapeHtml(initial.osPassword)}" />
        </div>
      </div>
    </div>

    <div class="card">
      <h2><span class="step">4</span> Install</h2>
      <p class="sub">Installs into the Stremio app on this device, or use Stremio Web / copy the URL for another device.</p>
      <div class="actions">
        <button id="install" class="primary">Install in Stremio</button>
        <a id="installWeb" class="btn" href="#" target="_blank" rel="noreferrer">Open in Stremio Web</a>
        <button id="copy" class="ghost">Copy install URL</button>
      </div>
      <code class="url" id="urlOut">Enter a Gemini API key to generate your install URL.</code>
      <p class="hint">Your API key is encoded into the install URL and stored in your Stremio addon
        configuration. It is only sent to this addon when fetching Gemini models or translating
        subtitles, then forwarded to Google's Gemini API.</p>
    </div>

    <p class="footer">SubLingua &middot; open source &middot; subtitles via OpenSubtitles &amp; Wyzie &middot; translation via Google Gemini</p>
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
      modelHint: document.getElementById('modelHint'),
      install: document.getElementById('install'),
      installWeb: document.getElementById('installWeb'),
      copy: document.getElementById('copy'),
      urlOut: document.getElementById('urlOut'),
      wyzie: document.getElementById('wyzie'),
      osUser: document.getElementById('osUser'),
      osPass: document.getElementById('osPass'),
    };

    let knownModels = fallbackModels;

    function setStatus(text, type) {
      els.modelStatus.textContent = text;
      els.modelStatus.className = 'status' + (type ? ' ' + type : '');
    }

    function familyLabel(model) {
      const m = /^gemini-(\\d+(?:\\.\\d+)?)/.exec(model.id);
      return m ? 'Gemini ' + m[1] : 'Other';
    }

    function fmtTokens(n) {
      if (!n) return '';
      return n >= 1000000 ? Math.round(n / 1000000) + 'M' : Math.round(n / 1000) + 'k';
    }

    function setModelOptions(models, selected) {
      const wanted = selected || els.model.value || initialConfig.model;
      const list = Array.isArray(models) && models.length ? models : fallbackModels;
      knownModels = list;
      els.model.innerHTML = '';
      const groups = new Map();
      for (const model of list) {
        const label = familyLabel(model);
        if (!groups.has(label)) {
          const og = document.createElement('optgroup');
          og.label = label;
          groups.set(label, og);
          els.model.appendChild(og);
        }
        const opt = document.createElement('option');
        opt.value = model.id;
        const ctx = fmtTokens(model.inputTokenLimit);
        opt.textContent = (model.name && model.name !== model.id ? model.name : model.id)
          + (ctx ? ' (' + ctx + ' ctx)' : '');
        if (model.description) opt.title = model.description;
        groups.get(label).appendChild(opt);
      }
      if (list.some((model) => model.id === wanted)) {
        els.model.value = wanted;
      }
      updateModelHint();
    }

    function updateModelHint() {
      const m = knownModels.find((x) => x.id === els.model.value);
      els.modelHint.textContent = m && m.description ? m.description : '';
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
      if (ready) {
        const url = buildUrl();
        els.urlOut.textContent = url;
        els.installWeb.href = 'https://web.stremio.com/#/addons?addon=' + encodeURIComponent(url);
        els.installWeb.style.pointerEvents = '';
        els.installWeb.style.opacity = '';
      } else {
        els.urlOut.textContent = 'Enter a Gemini API key to generate your install URL.';
        els.installWeb.href = '#';
        els.installWeb.style.pointerEvents = 'none';
        els.installWeb.style.opacity = '.45';
      }
    }

    let loadTimer = null;
    let loadSeq = 0;
    async function loadModels() {
      const key = els.key.value.trim();
      refresh();
      if (!key) {
        setModelOptions(fallbackModels, initialConfig.model);
        setStatus('Paste your key — available models are detected automatically.', '');
        return;
      }

      const seq = ++loadSeq;
      setStatus('Detecting Gemini models for your key…', '');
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
          setStatus('Key OK — found ' + data.models.length + ' Gemini text models on your account.', 'ok');
        } else {
          setStatus(data.error || 'Could not load models. Showing fallback models.', 'err');
        }
      } catch (err) {
        if (seq !== loadSeq) return;
        setModelOptions(fallbackModels, els.model.value);
        setStatus('Could not reach the model list endpoint. Showing fallback models.', 'err');
      } finally {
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
    els.model.addEventListener('change', updateModelHint);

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
