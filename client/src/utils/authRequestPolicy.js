// A rejected credential exchange is a form error, not an expired session.
// Resetting RTK state inside that mutation can erase its result before the
// login form receives it. Successful identity changes still reset all caches.
export function shouldClearAuthOnUnauthorized(url) {
  const path = String(url || "").split("?")[0].replace(/\/+$/, "");
  if (["/auth/login", "/auth/google", "/auth/register"].some(endpoint => path.endsWith(endpoint))) return false;
  return path.includes("/users/me") || path.includes("/auth/");
}
