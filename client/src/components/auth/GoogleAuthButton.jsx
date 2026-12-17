import { useEffect, useMemo, useRef, useState } from "react";
import { useGoogleLogin, useGoogleOAuth } from "@react-oauth/google";
import { mountGoogleIdentityButton } from "../../utils/googleIdentityButton.js";

function GoogleIdentityButton({ text, disabled, onSuccess, onError }) {
  const { clientId, scriptLoadedSuccessfully } = useGoogleOAuth();
  const container = useRef(null), handlers = useRef({});
  handlers.current = { disabled, onSuccess, onError };
  useEffect(() => {
    if (!scriptLoadedSuccessfully || !window.google?.accounts?.id) return;
    return mountGoogleIdentityButton({ identity: window.google.accounts.id, clientId, container: container.current, text,
      onSuccess: response => { if (!handlers.current.disabled) handlers.current.onSuccess?.(response); },
      onError: () => handlers.current.onError?.(),
    });
  }, [clientId, scriptLoadedSuccessfully, text]);
  return <div ref={container} aria-disabled={disabled} inert={disabled ? "" : undefined} style={{ minHeight: 40, pointerEvents: disabled ? "none" : undefined }} />;
}

/**
 * Phones open Google's button iframe as a full page (accounts.google.com/gsi/transform),
 * which stays blank. On those browsers, open Google's normal account window instead.
 * Desktop keeps the official button and the ID-token callback unchanged.
 */
function isPhoneBrowser() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isAppleTouchDesktop =
    navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || isAppleTouchDesktop;
}

const GoogleMark = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34.2 6.1 29.4 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z" />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 16 19 12 24 12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34.2 6.1 29.4 4 24 4 16.3 4 9.6 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 10-2 13.6-5.2l-6.3-5.3C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-1.1 3.2-3.5 5.7-6.7 7.2l6.3 5.3C37.4 38.4 44 33 44 24c0-1.2-.1-2.3-.4-3.5z" />
  </svg>
);

export default function GoogleAuthButton({
  text = "signin_with",
  disabled = false,
  onSuccess,
  onError,
}) {
  const useAccountWindow = useMemo(() => isPhoneBrowser(), []);
  const [busy, setBusy] = useState(false);
  const label = text === "signup_with" ? "Sign up with Google" : "Sign in with Google";

  const openGoogleAccount = useGoogleLogin({
    flow: "implicit",
    overrideScope: true,
    scope: "openid email profile",
    prompt: "select_account",
    onSuccess: (tokenResponse) => {
      setBusy(false);
      if (!tokenResponse?.access_token) {
        onError?.({ type: "missing_token" });
        return;
      }
      onSuccess?.({ accessToken: tokenResponse.access_token });
    },
    onError: () => {
      setBusy(false);
      onError?.({ type: "oauth_error" });
    },
    onNonOAuthError: (error) => {
      setBusy(false);
      onError?.(error);
    },
  });

  if (!useAccountWindow) {
    return (
      <div className="googleBtn">
        <GoogleIdentityButton
          onSuccess={onSuccess}
          onError={onError}
          disabled={disabled}
          text={text}
        />
      </div>
    );
  }

  return (
    <div className="googleBtn">
      <button
        type="button"
        className="flex h-12 w-full items-center justify-center gap-2 rounded-lg border-2 border-gray-300 bg-white text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={disabled || busy}
        onClick={() => {
          setBusy(true);
          openGoogleAccount();
        }}
      >
        <GoogleMark />
        {label}
      </button>
    </div>
  );
}
