// Local dev server: node src/server.js
const { createApp } = require("./app");

const PORT = process.env.PORT || 7000;
const PUBLIC_URL = process.env.PUBLIC_URL; // optional override

const app = createApp({ publicUrl: PUBLIC_URL });

app.listen(PORT, () => {
  console.log(`SubLingua addon listening on http://localhost:${PORT}`);
  console.log(`Configure UI: http://localhost:${PORT}/configure`);
  console.log(`Manifest:     http://localhost:${PORT}/manifest.json`);
});
