export const AUTH_SESSION_EVENT = "sello:auth-session-changed";
export const AUTH_SESSION_REVISION = "sello.auth.session-revision";

export function getAuthSessionRevision() {
  try { return globalThis.localStorage?.getItem(AUTH_SESSION_REVISION) || ""; } catch { return ""; }
}

// Client-side identity consistency only; the API still verifies every JWT.
export function accessTokenSubject(token) {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")));
    return typeof payload.id === "string" && payload.id ? payload.id : null;
  } catch { return null; }
}

export function readAuthIdentity() {
  try {
    const token = globalThis.localStorage?.getItem("token");
    if (!token) return "anonymous";
    const subject = accessTokenSubject(token);
    if (subject) return subject;
    const cached = JSON.parse(globalThis.localStorage.getItem("user") || "null");
    const id = cached?._id || cached?.id;
    if (typeof id === "string") return id;
    return "anonymous";
  } catch { return "anonymous"; }
}

export function clearAccountStorage() {
  // Keep consent, theme and public settings; erase account/profile/history data.
  for (const key of ["user", "userId", "email", "carValuations", "recentlyViewedCars", "sello_auction_saved_searches_v1"]) {
    try { globalThis.localStorage?.removeItem(key); } catch { /* unavailable storage */ }
  }
  clearTabAccountStorage();
}

export function clearTabAccountStorage() {
  try { globalThis.sessionStorage?.clear(); } catch { /* unavailable storage */ }
}

export function disableGoogleAutoSelect() {
  try { globalThis.google?.accounts?.id?.disableAutoSelect?.(); } catch { /* SDK can be absent */ }
}

export function announceAuthSessionChange(reason) {
  try { globalThis.localStorage?.setItem(AUTH_SESSION_REVISION, `${Date.now()}:${Math.random()}:${reason}`); } catch { /* storage disabled */ }
  // Some route guards clear a rejected session during render. Notify afterwards.
  queueMicrotask(() => globalThis.window?.dispatchEvent(new Event(AUTH_SESSION_EVENT)));
}

export const authSessionChangedResult = () => ({ error: {
  status: "CUSTOM_ERROR", error: "Account session changed.", data: { code: "SESSION_CHANGED" },
} });
