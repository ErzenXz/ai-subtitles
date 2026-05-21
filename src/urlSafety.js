const dns = require("dns/promises");
const net = require("net");

function unsafeUrlError(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function isPrivateIPv4(ip) {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a === 169 && b === 254 ||
    a === 172 && b >= 16 && b <= 31 ||
    a === 192 && b === 168 ||
    a >= 224
  );
}

function isPrivateIPv6(ip) {
  const v = ip.toLowerCase();
  return (
    v === "::1" ||
    v === "::" ||
    v.startsWith("fc") ||
    v.startsWith("fd") ||
    v.startsWith("fe80:") ||
    v.startsWith("::ffff:127.") ||
    v.startsWith("::ffff:10.") ||
    v.startsWith("::ffff:192.168.")
  );
}

function isBlockedHost(hostname) {
  const host = hostname.toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  );
}

function assertSafeIp(address) {
  const family = net.isIP(address);
  if (family === 4 && isPrivateIPv4(address)) {
    throw unsafeUrlError("subtitle URL resolves to a private IPv4 address");
  }
  if (family === 6 && isPrivateIPv6(address)) {
    throw unsafeUrlError("subtitle URL resolves to a private IPv6 address");
  }
  if (!family) throw unsafeUrlError("subtitle URL did not resolve to an IP address");
}

async function assertSafeSubtitleUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw unsafeUrlError("invalid subtitle URL");
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw unsafeUrlError("subtitle URL must be http or https");
  }
  if (parsed.username || parsed.password) {
    throw unsafeUrlError("subtitle URL must not contain credentials");
  }
  if (isBlockedHost(parsed.hostname)) {
    throw unsafeUrlError("subtitle URL host is not allowed");
  }

  const directIp = net.isIP(parsed.hostname);
  if (directIp) {
    assertSafeIp(parsed.hostname);
    return parsed;
  }

  const resolved = await dns.lookup(parsed.hostname, { all: true });
  if (!resolved.length) throw unsafeUrlError("subtitle URL host did not resolve");
  for (const entry of resolved) assertSafeIp(entry.address);
  return parsed;
}

module.exports = { assertSafeSubtitleUrl };
