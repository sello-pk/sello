import { accessTokenSubject, getAuthSessionRevision, clearAccountStorage, disableGoogleAutoSelect, announceAuthSessionChange } from "./authSessionEvents.js";
/**
 * Token Refresh Utility
 * Handles automatic token refresh when access tokens expire
 */

import { API_BASE_URL } from "@redux/config";
import { invalidateAuthCaches } from "./authCacheInvalidate.js";

const ACCESS_TOKEN_KEY = "token";

/**
 * Store access token
 */
export const setAccessToken = (token) => {
  if (token) {
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
  }
};

/**
 * Get access token from storage
 */
export const getAccessToken = () => {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
};

/**
 * Clear all tokens
 */
export const clearTokens = () => {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
};

/**
 * Refresh access token using refresh token
 * NOTE: Refresh token is now stored in httpOnly cookie
 * so it is NOT passed from client-side JS.
 * @returns {Promise<{accessToken: string}>} New access token (and rotated refresh cookie on server)
 */
export const refreshAccessToken = async () => {
  const revision = getAuthSessionRevision();
  const currentToken = getAccessToken();
  const expectedSubject = accessTokenSubject(currentToken);
  try {
    const response = await fetch(`${API_BASE_URL}/auth/refresh-token`, {
      method: "POST",
      headers: {
        // No body needed; backend reads refresh token from httpOnly cookie
        "Content-Type": "application/json",
        ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}),
      },
      credentials: "include",
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(10000),
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.message || "Failed to refresh token");
    }

    const newAccessToken =
      data?.data?.accessToken ||
      data?.data?.token ||
      data?.accessToken ||
      data?.token;

    if (!newAccessToken) {
      throw new Error("No access token in refresh response");
    }

    if (getAuthSessionRevision() !== revision) throw Object.assign(new Error("Session changed during refresh."), { name: "AuthSessionChanged" });
    if (!expectedSubject || accessTokenSubject(newAccessToken) !== expectedSubject) {
      throw Object.assign(new Error("Refresh identity does not match the signed-in account. Please sign in again."), { name: "AuthIdentityMismatch" });
    }
    // Never restore an older account after logout or an identity switch.
    setAccessToken(newAccessToken);

    return {
      accessToken: newAccessToken,
    };
  } catch (error) {
    if (getAuthSessionRevision() !== revision) throw error;
    if (error?.name === "TimeoutError" || error instanceof TypeError) {
      throw error;
    }
    clearTokens();
    clearAccountStorage();
    disableGoogleAutoSelect();
    announceAuthSessionChange("expired");
    invalidateAuthCaches();
    throw error;
  }
};

/**
 * Check if we should attempt token refresh
 * @param {number} status - HTTP status code
 * @param {string} url - Request URL
 * @returns {boolean}
 */
export const shouldRefreshToken = (status, url) => {
  // Don't refresh on auth endpoints (login, register, refresh-token itself)
  if (
    url?.includes("/auth/refresh-token") ||
    url?.includes("/auth/login") ||
    url?.includes("/auth/register") ||
    url?.includes("/auth/google")
  ) {
    return false;
  }

  // Only refresh on 401 errors
  return status === 401;
};

// Default export for backward compatibility
export default {
  setAccessToken,
  getAccessToken,
  clearTokens,
  refreshAccessToken,
  shouldRefreshToken,
};
