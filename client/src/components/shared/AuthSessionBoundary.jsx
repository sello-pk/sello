import { useSyncExternalStore } from "react";
import { invalidateAuthCaches } from "../../utils/authCacheInvalidate.js";
import { AUTH_SESSION_EVENT, AUTH_SESSION_REVISION, readAuthIdentity,
  clearTabAccountStorage, disableGoogleAutoSelect } from "../../utils/authSessionEvents.js";

function subscribe(listener) {
  const remote = event => {
    if (event.key !== AUTH_SESSION_REVISION && event.key !== null) return;
    clearTabAccountStorage();
    disableGoogleAutoSelect();
    invalidateAuthCaches();
    listener();
  };
  window.addEventListener(AUTH_SESSION_EVENT, listener);
  window.addEventListener("storage", remote);
  return () => {
    window.removeEventListener(AUTH_SESSION_EVENT, listener);
    window.removeEventListener("storage", remote);
  };
}

export default function AuthSessionBoundary({ children }) {
  const identity = useSyncExternalStore(subscribe, readAuthIdentity, () => "anonymous");
  // A stored identity is provisional, not proof of a valid server session.
  // Keep Login reachable for expired/rejected sessions and account switching.
  // Login owns navigation after the server has accepted fresh credentials.
  // Remount account-specific contexts, sockets, forms and permissions together.
  return <div key={identity} className="contents">{children}</div>;
}
