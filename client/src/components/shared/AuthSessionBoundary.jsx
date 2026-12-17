import { useEffect, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router-dom";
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
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    // A tab logged in elsewhere should not remain on an anonymous login form.
    if (identity !== "anonymous" && location.pathname === "/login") navigate("/", { replace: true });
  }, [identity, location.pathname, navigate]);
  // Remount account-specific contexts, sockets, forms and permissions together.
  return <div key={identity} className="contents">{children}</div>;
}
