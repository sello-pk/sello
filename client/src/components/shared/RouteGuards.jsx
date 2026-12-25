import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useGetMeQuery, useGetMyAuctionAccessStatusQuery } from "../../redux/services/api";
import { canAccessMenu } from "../../utils/roleAccess";
import { useEffect, useMemo, useState } from "react";
import { clearAuthSession, isAuthenticated } from "../../utils/tokenManager";

function AccountLoadError({ error, isFetching, retry }) {
  const deadline = error?.status === 429 && Number.isFinite(error?.data?.retryAt) ? error.data.retryAt : 0;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (deadline <= Date.now()) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const message = error?.status === 429
    ? "Your account request was rate limited. Please wait before trying again."
    : error?.status === "TIMEOUT_ERROR"
      ? "Loading your account timed out. Please try again."
      : Number(error?.originalStatus ?? error?.status) >= 500
        ? "The server couldn’t load your account. Please try again."
        : error?.status === "PARSING_ERROR"
          ? "The account service returned an unexpected response. Please try again."
        : "Could not reach SELLO. Check your connection and try again.";
  return <div className="min-h-[40vh] flex items-center justify-center bg-gray-50 px-4">
    <div className="max-w-md text-center">
      <h1 className="text-xl font-semibold text-gray-900">Couldn’t load your account</h1>
      <p role="status" className="mt-2 text-sm text-gray-600">
        {isFetching ? "Trying again…" : seconds ? `${message} Retry in ${seconds} seconds.` : message}
      </p>
      <button type="button" onClick={retry} disabled={isFetching || seconds > 0}
        className="mt-4 rounded-lg bg-primary-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-60">Retry</button>
    </div>
  </div>;
}

/**
 * Protected Route Component
 * Ensures user is authenticated
 */
const ProtectedRoute = ({ children }) => {
  const authed = isAuthenticated();
  const {
    data: user,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useGetMeQuery(undefined, {
    skip: !authed,
  });

  if (!authed) {
    return <Navigate to="/login" replace />;
  }

  // Show loading state - don't redirect while loading
  if (isLoading || (isFetching && !user)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center">
          <div className="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-gray-600 font-medium">Loading...</p>
        </div>
      </div>
    );
  }

  const authRejected = error?.status === 401 || error?.status === 403;
  if (authRejected || (!isError && !user)) {
    clearAuthSession();
    return <Navigate to="/login" replace />;
  }

  if (isError) {
    return <AccountLoadError error={error} isFetching={isFetching} retry={refetch} />;
  }

  return children || <Outlet />;
};

/**
 * Admin Route Component
 * Ensures user is authenticated and has admin role
 */
const AdminRoute = () => {
  const authed = isAuthenticated();
  const location = useLocation();
  const {
    data: currentUser,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useGetMeQuery(undefined, {
    skip: !authed,
  });

  const outletKey = useMemo(() => {
    return `${location.pathname}${location.search}${location.hash}`;
  }, [location.pathname, location.search, location.hash]);

  if (!authed) {
    return <Navigate to="/login" replace />;
  }

  // Show loading state - don't redirect while loading
  if (isLoading || (isFetching && !currentUser)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div className="text-center">
          <div className="inline-block w-8 h-8 border-4 border-primary-500 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  // Handle errors - check if it's a network error or auth error
  if (isError) {
    if (
      error?.status === 401 ||
      error?.status === 403 ||
      error?.originalStatus === 401 ||
      error?.originalStatus === 403
    ) {
      // For auth errors (401, 403), clear session and redirect
      clearAuthSession();
      return <Navigate to="/login" replace />;
    }
    // Never render Admin routes using cached identity after a failed lookup.
    return <AccountLoadError error={error} isFetching={isFetching} retry={refetch} />;
  }

  // Check if user data exists
  if (!currentUser) {
    clearAuthSession();
    return <Navigate to="/login" replace />;
  }

  // Check if user is admin or team member with admin role
  if (currentUser?.role !== "admin") {
    return <Navigate to="/" replace />;
  }

  // Check if user has access to the current route based on their role
  const currentPath = location.pathname;

  // Allow dashboard for all admins
  if (currentPath === "/admin/dashboard") {
    return <Outlet key={outletKey} />;
  }

  // Check role-based access for other routes
  if (!canAccessMenu(currentUser, currentPath)) {
    // Redirect to dashboard if user doesn't have access
    return <Navigate to="/admin/dashboard" replace />;
  }

  return <Outlet key={outletKey} />;
};

/**
 * Auction Capability Route
 * Restricts routes to users with approved auction access.
 */
const AuctionCapabilityRoute = () => {
  const authed = isAuthenticated();
  const { data: user, isLoading: userLoading, isFetching: userFetching, isError: userError, error: userFailure, refetch: refetchUser } = useGetMeQuery(
    undefined,
    { skip: !authed },
  );
  const {
    data: auctionAccess,
    isLoading: accessLoading,
    isError: accessError,
  } = useGetMyAuctionAccessStatusQuery(undefined, {
    skip: !authed || !user,
  });

  if (!authed) {
    return <Navigate to="/login" replace />;
  }

  if (userLoading || accessLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center">
          <div className="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-gray-600 font-medium">Loading...</p>
        </div>
      </div>
    );
  }

  if (userError && ![401, 403].includes(userFailure?.status)) {
    return <AccountLoadError error={userFailure} isFetching={userFetching} retry={refetchUser} />;
  }

  if (userError || !user) {
    clearAuthSession();
    return <Navigate to="/login" replace />;
  }

  // Do not forcibly log out on auction-access lookup errors.
  if (accessError) {
    if (user.role === "admin" || (user.role === "dealer" && user?.dealerInfo?.verified)) {
      return <Outlet />;
    }
    return <Navigate to="/profile?section=auction-access" replace />;
  }

  if (user.role === "admin") {
    return <Outlet />;
  }

  const bidderStatus =
    auctionAccess?.auctionCapabilities?.auctionBidder?.status || "not_requested";
  const dealerStatus =
    auctionAccess?.auctionCapabilities?.auctionDealer?.status || "not_requested";
  const hasAccess = auctionAccess?.dealerFeatureEligibility
    ? Boolean(auctionAccess?.dealerFeatureEligibility?.auctions || auctionAccess?.dealerFeatureEligibility?.auctionSubmissions)
    : bidderStatus === "approved" || dealerStatus === "approved";

  if (!hasAccess) {
    return <Navigate to="/profile?section=auction-access" replace />;
  }

  return <Outlet />;
};

/**
 * Dealer Route Component
 * Ensures user is authenticated, is a dealer, and is verified.
 */
const DealerRoute = () => {
  const authed = isAuthenticated();
  const { data: user, isLoading, isFetching, isError, error, refetch } = useGetMeQuery(undefined, { skip: !authed });

  if (!authed) {
    return <Navigate to="/login" replace />;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center">
          <div className="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-gray-600 font-medium">Loading...</p>
        </div>
      </div>
    );
  }

  if (isError && ![401, 403].includes(error?.status)) {
    return <AccountLoadError error={error} isFetching={isFetching} retry={refetch} />;
  }

  if (isError || !user) {
    clearAuthSession();
    return <Navigate to="/login" replace />;
  }

  if (user.role !== "dealer") {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
};

// Re-export both names unchanged for backward compatibility
export { ProtectedRoute, AdminRoute, AuctionCapabilityRoute, DealerRoute };
export default ProtectedRoute;
