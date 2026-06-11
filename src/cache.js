// Two-tier cache for translated SRTs.
//   L1: in-memory LRU — instant, but per-process (Vercel instances are recycled).
//   L2: Upstash Redis via REST — shared across all instances/regions, survives
//       cold starts. Enabled automatically when the standard env vars from the
//       Vercel "Upstash for Redis" integration are present; otherwise the cache
//       silently runs memory-only (e.g. local dev).
//
// Env vars (either pair works — the marketplace integration provisions both):
//   UPSTASH_REDIS_REST_URL  / UPSTASH_REDIS_REST_TOKEN
//   KV_REST_API_URL         / KV_REST_API_TOKEN
//   CACHE_TTL_SECONDS       (optional, default 14 days)
const MEM_MAX = 32;
const MEM_TTL_MS = 24 * 60 * 60 * 1000;
const memStore = new Map();

const REDIS_URL = (
  process.env.UPSTASH_REDIS_REST_URL ||
  process.env.KV_REST_API_URL ||
  ""
).replace(/\/+$/, "");
const REDIS_TOKEN =
  process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
const redisEnabled = Boolean(REDIS_URL && REDIS_TOKEN);

const REDIS_TTL_S =
  parseInt(process.env.CACHE_TTL_SECONDS || "", 10) || 14 * 24 * 60 * 60;
// Upstash free tier caps request size at ~1MB; skip L2 for oversized values.
const REDIS_MAX_VALUE_BYTES = 900_000;

let warnedRedisDown = false;
function warnRedis(err) {
  if (warnedRedisDown) return;
  warnedRedisDown = true;
  console.warn("[cache] redis unavailable, falling back to memory:", err.message);
}

function memGet(key) {
  const e = memStore.get(key);
  if (!e) return null;
  if (Date.now() - e.at > MEM_TTL_MS) {
    memStore.delete(key);
    return null;
  }
  // bump recency
  memStore.delete(key);
  memStore.set(key, e);
  return e.value;
}

function memSet(key, value) {
  if (memStore.size >= MEM_MAX) {
    const firstKey = memStore.keys().next().value;
    if (firstKey) memStore.delete(firstKey);
  }
  memStore.set(key, { value, at: Date.now() });
}

async function redisGet(key) {
  const res = await fetch(`${REDIS_URL}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
    signal: AbortSignal.timeout(3_000),
  });
  if (!res.ok) throw new Error(`redis GET ${res.status}`);
  const data = await res.json();
  return typeof data.result === "string" ? data.result : null;
}

async function redisSet(key, value) {
  const res = await fetch(
    `${REDIS_URL}/set/${encodeURIComponent(key)}?EX=${REDIS_TTL_S}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
      body: value,
      signal: AbortSignal.timeout(5_000),
    },
  );
  if (!res.ok) throw new Error(`redis SET ${res.status}`);
}

// Returns the cached string or null. Never throws.
async function get(key) {
  const mem = memGet(key);
  if (mem != null) return mem;
  if (!redisEnabled) return null;
  try {
    const value = await redisGet(key);
    if (value != null) memSet(key, value); // promote to L1
    return value;
  } catch (err) {
    warnRedis(err);
    return null;
  }
}

// Stores in both tiers. Never throws; redis write is best-effort.
async function set(key, value) {
  memSet(key, value);
  if (!redisEnabled) return;
  if (Buffer.byteLength(value, "utf8") > REDIS_MAX_VALUE_BYTES) return;
  try {
    await redisSet(key, value);
  } catch (err) {
    warnRedis(err);
  }
}

module.exports = { get, set, redisEnabled };
