/**
 * Centralized token + session management.
 * Refresh token is httpOnly on server; access token in localStorage (SPA tradeoff).
 * Logout / login-as-other-user must reset RTK caches or getMe keeps showing previous user.
 */
import { getAccessToken, setAccessToken, clearTokens } from "./tokenRefresh.js";
import { invalidateAuthCaches } from "./authCacheInvalidate.js";

import { clearAccountStorage, disableGoogleAutoSelect, announceAuthSessionChange, accessTokenSubject } from "./authSessionEvents.js";

const USER_STORAGE_KEY = "user";

/** Clear the whole account session, including private API caches and drafts. */
export function clearAuthSession() {
  clearTokens();
  clearAccountStorage();
  disableGoogleAutoSelect();
  announceAuthSessionChange("logout");
  queueMicrotask(invalidateAuthCaches);
}

/** Persist a fresh identity before resetting all account-specific UI/cache state. */
export function applyLoginSession(accessToken, user) {
  if (!accessToken) { clearAuthSession(); return; }
  clearAccountStorage();
  disableGoogleAutoSelect();
  setAccessToken(accessToken);
  if (user) {
    try { localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user)); } catch { /* storage disabled */ }
  }
  announceAuthSessionChange("login");
  invalidateAuthCaches();
}

/**
 * Check if access token is expired (client-side check)
 */
export const isTokenExpired = (token) => {
  if (!token) return true;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return true;
    const payload = JSON.parse(atob(parts[1]));
    if (payload.exp && payload.exp * 1000 < Date.now()) return true;
    return false;
  } catch {
    return true;
  }
};

export const getValidAccessToken = () => {
  const token = getAccessToken();
  if (!token) return null;
  // Keep a structurally valid expired identity while the API attempts cookie refresh.
  // This is provisional UI state only: the server still verifies every request.
  if (!accessTokenSubject(token)) {
    clearAuthSession();
    return null;
  }
  return token;
};

export const isAuthenticated = () => !!getValidAccessToken();

export const getUser = () => {
  try {
    const userStr = localStorage.getItem("user");
    if (!userStr) return null;
    return JSON.parse(userStr);
  } catch {
    return null;
  }
};

export const clearAuth = () => clearAuthSession();

export const storeAuth = (accessToken, _refreshToken, user) => {
  applyLoginSession(accessToken, user);
};

export default {
  isTokenExpired,
  getValidAccessToken,
  isAuthenticated,
  getUser,
  clearAuth,
  storeAuth,
  clearAuthSession,
  applyLoginSession,
  getAccessToken,
  setAccessToken,
  clearTokens,
};
