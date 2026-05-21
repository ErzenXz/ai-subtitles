// Simple in-memory LRU cache. On Vercel each invocation may get a fresh
// process so this is best-effort; for a persistent cache plug Vercel KV / Redis.
const MAX = 32;
const ttlMs = 24 * 60 * 60 * 1000;
const store = new Map();

function get(key) {
  const e = store.get(key);
  if (!e) return null;
  if (Date.now() - e.at > ttlMs) {
    store.delete(key);
    return null;
  }
  // bump recency
  store.delete(key);
  store.set(key, e);
  return e.value;
}

function set(key, value) {
  if (store.size >= MAX) {
    const firstKey = store.keys().next().value;
    if (firstKey) store.delete(firstKey);
  }
  store.set(key, { value, at: Date.now() });
}

module.exports = { get, set };
