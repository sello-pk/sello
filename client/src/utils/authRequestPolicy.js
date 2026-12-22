// A rejected credential exchange is a form error, not an expired session.
// Resetting RTK state inside that mutation can erase its result before the
// login form receives it. Successful identity changes still reset all caches.
export function shouldClearAuthOnUnauthorized(url) {
  const path = String(url || "").split("?")[0].replace(/\/+$/, "");
  if (["/auth/login", "/auth/google", "/auth/register"].some(endpoint => path.endsWith(endpoint))) return false;
  return path.includes("/users/me") || path.includes("/auth/");
}

export function readRateLimitDelayMs(response, now = Date.now()) {
  try {
    const headers = response?.headers;
    if (!headers || typeof headers.get !== "function") return 0;
    const retryAfter = headers.get("retry-after");
    if (retryAfter) {
      const seconds = Number(retryAfter);
      if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
      const date = Date.parse(retryAfter);
      if (Number.isFinite(date)) return Math.max(0, date - now);
    }
    for (const name of ["ratelimit-reset", "x-ratelimit-reset"]) {
      const value = Number(headers.get(name));
      if (!Number.isFinite(value) || value <= 0) continue;
      return name === "x-ratelimit-reset" && value >= 1_000_000_000
        ? Math.max(0, value * 1000 - now) : value * 1000;
    }
    return 0;
  } catch { return 0; }
}

// This only schedules client requests. The server still enforces authentication,
// permissions and its own rate limits on every request, including account Retry.
export function createReadRequestCooldown({ now = Date.now, baseDelay = 60_000, maxDelay = 900_000, maxEntries = 128 } = {}) {
  let currentSession;
  const entries = new Map();
  const scope = (args) => {
    const method = String(args?.method || "GET").toUpperCase();
    if (!["GET", "HEAD"].includes(method)) return null;
    const url = typeof args === "string" ? args : args?.url || "";
    return new URL(url, "https://request.invalid").pathname.replace(/\/+$/, "").replace(/^\/api(?=\/)/, "");
  };
  const sync = (session) => {
    if (session !== currentSession) { entries.clear(); currentSession = session; }
    for (const [key, entry] of entries) if (entry.retryAt + maxDelay <= now()) entries.delete(key);
  };
  return {
    get(args, session) {
      sync(session);
      const key = scope(args);
      if (!key) return null;
      const entry = entries.get(key);
      return entry?.retryAt > now() ? entry : null;
    },
    success(args, session) { sync(session); entries.delete(scope(args)); },
    limited(args, session, serverDelay = 0, message) {
      sync(session);
      const serverMs = Number.isFinite(serverDelay) && serverDelay > 0 ? serverDelay : 0;
      const key = scope(args);
      if (!key) {
        return { message, retryAt: now() + Math.min(maxDelay, serverMs || 5_000) };
      }
      const streak = (entries.get(key)?.streak || 0) + 1;
      // Account subscribers can mount together. Share only its own server
      // deadline, so another subscriber cannot retry it before Retry is enabled.
      const delay = Math.min(maxDelay, key === "/users/me" ? serverMs || 5_000
        : Math.max(serverMs, baseDelay * 2 ** Math.min(streak - 1, 10)));
      const entry = { message, retryAt: now() + delay, streak };
      if (!entries.has(key) && entries.size >= maxEntries) entries.delete(entries.keys().next().value);
      entries.set(key, entry);
      return entry;
    },
  };
}
