import React, { Suspense, lazy, useEffect, useState } from "react";
import { Route, Routes, Navigate, useLocation } from "react-router-dom";
import RouteLoader from "../components/common/RouteLoader";
import { lazyImport } from "../utils/lazyImports.js";
import {
  ProtectedRoute,
  AdminRoute,
  AuctionCapabilityRoute,
  DealerRoute,
} from "../components/shared/RouteGuards.jsx";

/**
 * Eager imports for high-traffic public URLs — these routes do not suspend on
 * first paint, which removes the large RouteLoader → page layout swap (CLS).
 */
import Home from "../pages/Home.jsx";
import { RefundPolicy, ServicePolicy } from "../pages/ourPages/ServicePolicies.jsx";
import Login from "../pages/auth/Login.jsx";
import CarListings from "../pages/listings/CarListings.jsx";
import CarDetails from "../pages/listings/CarDetails.jsx";
import AuctionsActions from "../pages/features/auctions/Actions.jsx";
// Public core routes (Lazy)
// The estimator and its animation library are a third of the main script, so other pages do not download them.
const LazyCarEstimator = lazyImport(() => import("../pages/features/CarEstimator.jsx"));
let readyEstimator = null;
/** A visit that starts on the estimator loads its code before the first paint, so the page does not jump (main.jsx). */
export const prepareEstimator = () => import("../pages/features/CarEstimator.jsx").then((page) => { readyEstimator = page.default; });
const CarEstimator = () => {
  const [Page] = useState(() => readyEstimator || LazyCarEstimator);
  return <Page />;
};
const Signup = lazyImport(() => import("../pages/auth/SignUp.jsx"));
const Blog = lazyImport(() => import("../pages/blog/Blog.jsx"));
const AllBlog = lazyImport(() => import("../pages/blog/AllBlog.jsx"));
const VehicleVerification = lazyImport(() => import("../pages/features/VehicleVerification.jsx"));
const VehicleVerificationProvincePage = lazyImport(
  () =>
    import(
      "../components/features/VehicleVerification/VehicleVerificationProvincePage.jsx"
    ),
);
const DrivingLicenceLandingPage = lazyImport(
  () =>
    import(
      "../components/features/DrivingLicence/DrivingLicenceLandingPage.jsx"
    ),
);
const DrivingLicenceProvincePage = lazyImport(
  () =>
    import(
      "../components/features/DrivingLicence/DrivingLicenceProvincePage.jsx"
    ),
);
const FuelPrices = lazyImport(() => import("../pages/FuelPrices.jsx"));
const CarCompare = lazyImport(() => import("../pages/CarCompare.jsx"));
const CarInsurance = lazyImport(() => import("../pages/CarInsurance.jsx"));
const InspectionMarketplace = lazyImport(() => import("../pages/features/InspectionMarketplace.jsx"));
const SharedInspectionReport = lazyImport(() => import("../pages/features/SharedInspectionReport.jsx"));
const InspectionMarketplaceAdmin = lazyImport(() => import("../pages/admin/InspectionMarketplaceAdmin.jsx"));
const BusinessMembership = lazyImport(() => import("../pages/features/BusinessMembership.jsx"));
const BecomeDealer = lazyImport(() => import("../pages/BecomeDealer.jsx"));
const PublicBusinessMembership = lazyImport(async () => ({ default: (await import("../pages/features/BusinessMembership.jsx")).PublicBusinessMembership }));

const CarLoanCalculator = lazyImport(() => import("../pages/CarLoanCalculator.jsx"));
const OurPrivacyPolicy = lazyImport(() => import("../pages/ourPages/OurPrivacyPolicy.jsx"));
const TermsCondition = lazyImport(() => import("../pages/ourPages/TermsCondition.jsx"));
const About = lazyImport(() => import("../pages/about/About.jsx"));
const Contact = lazyImport(() => import("../pages/contact/Contact.jsx"));
const HelpCenter = lazyImport(() => import("../pages/help/HelpCenter.jsx"));
const MyRequests = lazyImport(() => import("../pages/help/MyRequests.jsx"));
const FAQs = lazyImport(() => import("../pages/help/FAQs.jsx"));
const CategoryListings = lazyImport(
  () => import("../pages/listings/CategoryListings.jsx"),
);
const GenericVehicleCategoryPage = lazyImport(
  () => import("../pages/listings/GenericVehicleCategoryPage.jsx"),
);
const BlogDetails = lazyImport(() => import("../pages/blog/BlogDetails.jsx"));
const AuctionGuideDetail = lazyImport(
  () => import("../pages/features/AuctionGuideDetail.jsx"),
);
const CategoryGuideDetail = lazyImport(
  () => import("../pages/listings/CategoryGuideDetail.jsx"),
);
const LiveAuction = lazyImport(() => import("../pages/features/auctions/LiveAuction.jsx"));
const AuctionSchedule = lazyImport(
  () => import("../pages/features/auctions/AuctionSchedule.jsx"),
);
const TrustLegal = lazyImport(() => import("../pages/features/auctions/TrustLegal.jsx"));
const AuctionResult = lazyImport(
  () => import("../pages/features/auctions/AuctionResult.jsx"),
);
const BuyerTransactions = lazyImport(
  () => import("../pages/features/auctions/BuyerTransactions.jsx"),
);
const CarDetail = lazyImport(() => import("../pages/features/auctions/CarDetail.jsx"));
const TokenPayment = lazyImport(
  () => import("../pages/features/auctions/TokenPayment.jsx"),
);
const Watchlist = lazyImport(() => import("../pages/features/auctions/Watchlist.jsx"));
const CompareVehicles = lazyImport(
  () => import("../pages/features/auctions/CompareVehicles.jsx"),
);
const BuyerDashboardAuction = lazyImport(
  () => import("../pages/features/auctions/BuyerDashboard.jsx"),
);
const WalletDashboardAuction = lazyImport(
  () => import("../pages/features/auctions/WalletDashboard.jsx"),
);
const SellerAuctionDashboard = lazyImport(
  () => import("../pages/features/auctions/SellerAuctionDashboard.jsx"),
);
const FilteredResults = lazyImport(
  () => import("../pages/listings/FilteredResults.jsx"),
);
const NotFound = lazyImport(() => import("../pages/NotFound.jsx"));

// Auth (Lazy)
const ForgotPassword = lazyImport(() => import("../pages/auth/ForgotPassword.jsx"));
const VerifyOTP = lazyImport(() => import("../pages/auth/VerifyOTP.jsx"));
const ResetPassword = lazyImport(() => import("../pages/auth/ResetPassword.jsx"));
const ResetSuccess = lazyImport(() => import("../pages/auth/ResetSuccess.jsx"));
const AcceptInvite = lazyImport(() => import("../pages/auth/AcceptInvite.jsx"));

// Public (Lazy)
const AllBrands = lazyImport(() => import("../pages/AllBrands.jsx"));
const FilterPage = lazyImport(() => import("../pages/filter/FilterPage.jsx"));
const CategoryPage = lazyImport(() => import("../pages/categories/CategoryPage.jsx"));

// Protected User (Lazy)
const CreatePost = lazyImport(() => import("../pages/posts/CreatePost.jsx"));
const EditCar = lazyImport(() => import("../pages/posts/EditCar.jsx"));
const EditAuctionCar = lazyImport(() => import("../pages/posts/EditAuctionCar.jsx"));
const UserListingPage = lazyImport(
  () => import("../pages/userListings/UserListingPage.jsx"),
);
const ProfilePage = lazyImport(() => import("../pages/profile/ProfilePage.jsx"), {
  timeout: 15000,
});
const SavedCars = lazyImport(() => import("../pages/SavedCars.jsx"));
const MyChats = lazyImport(() => import("../pages/chats/MyChats.jsx"));
const SellerChats = lazyImport(() => import("../pages/seller/SellerChats.jsx"));
const DealerDashboard = lazyImport(
  () => import("../pages/dashboards/DealerDashboard.jsx"),
);
const SellerDashboard = lazyImport(
  () => import("../pages/dashboards/SellerDashboard.jsx"),
);

// Admin (Lazy)
const AdminDashboard = lazyImport(() => import("../pages/admin/Dashboard.jsx"));
const AdminUsers = lazyImport(() => import("../pages/admin/Users.jsx"));
const AdminListings = lazyImport(() => import("../pages/admin/Listings.jsx"));
const AdminDealers = lazyImport(() => import("../pages/admin/Dealers.jsx"));
const AdminCategories = lazyImport(() => import("../pages/admin/Categories.jsx"));
const AdminValuations = lazyImport(() => import("../pages/admin/Valuations.jsx"));
const AdminChatMonitoring = lazyImport(
  () => import("../pages/admin/ChatMonitoring.jsx"),
);
const AdminPromotions = lazyImport(() => import("../pages/admin/Promotions.jsx"));
const AdminPayments = lazyImport(() => import("../pages/admin/Payments.jsx"));
const AdminNotifications = lazyImport(
  () => import("../pages/admin/Notifications.jsx"),
);
const AdminReports = lazyImport(() => import("../pages/admin/Reports.jsx"));
const ActivityLog = lazyImport(() => import("../pages/admin/ActivityLog.jsx"));
const AccountDeletionRequests = lazyImport(
  () => import("../pages/admin/AccountDeletionRequests.jsx"),
);
const AuctionFinancialSettings = lazyImport(() => import("../pages/admin/AuctionFinancialSettings.jsx"));
const Settings = lazyImport(() => import("../pages/admin/Settings.jsx"));
const SupportChat = lazyImport(() => import("../pages/admin/SupportChat.jsx"));
const CustomerRequests = lazyImport(
  () => import("../pages/admin/CustomerRequests.jsx"),
);
const Banners = lazyImport(() => import("../pages/admin/Banners.jsx"));
const Testimonials = lazyImport(() => import("../pages/admin/Testimonials.jsx"));
const AuctionManagement = lazyImport(
  () => import("../pages/admin/AuctionManagement.jsx"),
);

// Blog Admin (Lazy)
const BlogsOverview = lazyImport(() => import("../pages/admin/BlogsOverview.jsx"));
const BlogCategories = lazyImport(() => import("../pages/admin/BlogCategories.jsx"));
const BlogCreateEnhanced = lazyImport(
  () => import("../pages/admin/BlogCreateEnhanced.jsx"),
);
const BlogEdit = lazyImport(() => import("../pages/admin/BlogEdit.jsx"));
const BlogComments = lazyImport(() => import("../pages/admin/BlogComments.jsx"));

// Google OAuth provider — lazy-loaded to prevent gsi/client (97 KiB) from loading on every page
const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const LazyGoogleOAuthProvider = lazy(() =>
  import("@react-oauth/google").then((m) => ({ default: m.GoogleOAuthProvider }))
);

function AuthRouteGuard({ children }) {
  if (!googleClientId) return <>{children}</>;
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <LazyGoogleOAuthProvider clientId={googleClientId}>
        {children}
      </LazyGoogleOAuthProvider>
    </Suspense>
  );
}

const AppRouter = () => {
  const location = useLocation();
  const needsGoogle = ["/login", "/sign-up"].includes(location.pathname);
  const [googleRequested, setGoogleRequested] = useState(needsGoogle);
  useEffect(() => { if (needsGoogle) setGoogleRequested(true); }, [needsGoogle]);
  // Force route tree to remount when location changes (fixes production bug: URL updates but view stays, e.g. after leaving /filter)
  const routes = (
    <Suspense fallback={<RouteLoader />}>
      <Routes key={location.pathname === "/car-compare" ? location.pathname : (location.key ?? location.pathname)}>
        {/* Public Routes */}
        <Route path="/" element={<Home />} />
        <Route path="/home" element={<Navigate to="/" replace />} />
        <Route path="/login" element={<Login />} />
        <Route path="/sign-up" element={<Signup />} />
        <Route path="/become-a-dealer" element={<BecomeDealer />} />

        {/* Listings & Categories */}
        <Route path="/listings" element={<CarListings />} />
        <Route path="/listings/categories" element={<CategoryListings />} />
        <Route
          path="/listings/:categorySlug/guide/:blogId"
          element={<CategoryGuideDetail />}
        />
        <Route
          path="/listings/:categoryType"
          element={<GenericVehicleCategoryPage />}
        />
        <Route path="/cars" element={<Navigate to={`/listings${location.search}${location.hash}`} replace />} />
        <Route path="/cars/compare" element={<Navigate to={`/car-compare${location.search}${location.hash}`} replace />} />
        <Route path="/car-compare" element={<CarCompare />} />
        <Route path="/car-details/:id" element={<CarDetails />} />
        <Route path="/cars/:id" element={<CarDetails />} />
        <Route path="/filter" element={<FilterPage />} />
        <Route path="/search-results" element={<FilteredResults />} />
        <Route path="/used-cars/new-satlitite-town-sargodha" element={<Navigate to="/used-cars/sargodha" replace />} />
        <Route path="/used-cars" element={<Navigate to="/listings" replace />} />
        <Route path="/used-cars/:citySlug" element={<FilteredResults />} />
        <Route path="/view-all-brands" element={<AllBrands />} />

        {/* Features — Public Auction Pages */}
        <Route path="/car-estimator" element={<CarEstimator />} />
        <Route
          path="/car-estimator/guide/:blogId"
          element={<CarEstimator />}
        />
        <Route path="/vehicle-verification" element={<VehicleVerification />} />
        <Route path="/car-inspection" element={<InspectionMarketplace />} />
        <Route path="/inspection-report/:token" element={<SharedInspectionReport />} />
        <Route path="/businesses/:id" element={<PublicBusinessMembership />} />
        <Route
          path="/vehicle-verification/:provinceSlug"
          element={<VehicleVerificationProvincePage />}
        />
        <Route
          path="/driving-licence"
          element={<DrivingLicenceLandingPage />}
        />
        <Route
          path="/driving-licence/:provinceSlug"
          element={<DrivingLicenceProvincePage />}
        />
        <Route path="/fuel-prices" element={<FuelPrices />} />
        <Route path="/car-loan-calculator" element={<CarLoanCalculator />} />
        <Route path="/car-insurance" element={<CarInsurance />} />
        {/* Legacy URL: keep old links and indexed pages working. */}
        <Route
          path="/petrol-prices"
          element={<Navigate to="/fuel-prices" replace />}
        />
        <Route path="/auctions" element={<AuctionsActions />} />
        <Route path="/auctions/guide/:blogId" element={<AuctionGuideDetail />} />
        <Route path="/auctions/live" element={<LiveAuction />} />
        <Route path="/auctions/betting" element={<LiveAuction />} />
        <Route path="/auctions/schedule" element={<AuctionSchedule />} />
        <Route path="/auctions/trust-legal" element={<TrustLegal />} />
        <Route path="/auctions/car-detail" element={<CarDetail />} />
        <Route path="/auctions/compare" element={<CompareVehicles />} />
        <Route path="/auctions/buyer-dashboard" element={<BuyerDashboardAuction />} />
        <Route path="/auctions/wallet" element={<WalletDashboardAuction />} />
        <Route path="/auctions/seller-dashboard" element={<SellerAuctionDashboard />} />

        {/* Auth Flow */}
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/verify-otp" element={<VerifyOTP />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/reset-success" element={<ResetSuccess />} />
        <Route path="/accept-invite/:token" element={<AcceptInvite />} />

        {/* User Dashboard & Actions */}
        <Route element={<ProtectedRoute />}>
          <Route path="/create-post" element={<CreatePost />} />
          <Route path="/edit-car/:id" element={<EditCar />} />
          <Route path="/edit-auction-car/:id" element={<EditAuctionCar />} />
          <Route path="/my-listings" element={<UserListingPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/business-membership" element={<BusinessMembership />} />
          <Route path="/auction-membership" element={<Navigate replace to="/business-membership" />} />
          <Route path="/garage/dashboard" element={<DealerDashboard garage />} />
          <Route path="/saved-cars" element={<SavedCars />} />
          <Route path="/my-requests" element={<MyRequests />} />
          <Route path="/my-chats" element={<MyChats />} />
          <Route path="/seller/chats" element={<SellerChats />} />
          <Route element={<DealerRoute />}>
            <Route path="/dealer/dashboard" element={<DealerDashboard />} />
          </Route>
          <Route path="/seller/dashboard" element={<SellerDashboard />} />
          {/* Auction — Authenticated User Pages */}
          <Route path="/auctions/token-payment" element={<TokenPayment />} />
          <Route path="/auctions/transactions" element={<BuyerTransactions />} />
          <Route path="/auctions/result" element={<AuctionResult />} />
        </Route>
        <Route element={<AuctionCapabilityRoute />}>
          <Route path="/auctions/watchlist" element={<Watchlist />} />
        </Route>

        {/* Admin Panel */}
        <Route element={<AdminRoute />}>
          <Route path="/admin/dashboard" element={<AdminDashboard />} />
          <Route path="/admin/users" element={<AdminUsers />} />
          <Route path="/admin/users/:userId" element={<AdminUsers />} />
          <Route path="/admin/listings" element={<AdminListings />} />
          <Route path="/admin/valuations" element={<AdminValuations />} />
          <Route path="/admin/dealers" element={<AdminDealers />} />
          <Route path="/admin/categories" element={<AdminCategories />} />
          <Route path="/admin/blogs" element={<BlogsOverview />} />
          <Route path="/admin/blogs/categories" element={<BlogCategories />} />
          <Route path="/admin/blog-categories" element={<BlogCategories />} />
          <Route path="/admin/blogs/create" element={<BlogCreateEnhanced />} />
          <Route path="/admin/blogs/:id/edit" element={<BlogEdit />} />
          <Route path="/admin/blogs/comments" element={<BlogComments />} />
          <Route path="/admin/blog-comments" element={<BlogComments />} />
          <Route path="/admin/blogs/media" element={<Navigate to="/admin/blogs" replace />} />
          <Route path="/admin/promotions" element={<AdminPromotions />} />
          <Route path="/admin/notifications" element={<AdminNotifications />} />
          <Route path="/admin/payments" element={<AdminPayments />} />
          <Route path="/admin/subscriptions" element={<Navigate replace to={`/admin/settings?tab=memberships&view=listing${location.search ? `&${location.search.slice(1)}` : ""}`} />} />
          <Route path="/admin/inspection-marketplace" element={<InspectionMarketplaceAdmin />} />
          <Route path="/admin/business-membership" element={<Navigate replace to={`/admin/dealers?tab=verification${location.search ? `&${location.search.slice(1)}` : ""}`} />} />
          <Route path="/admin/auction-membership" element={<Navigate replace to="/admin/settings?tab=memberships&view=auction" />} />
          <Route path="/admin/analytics" element={<AdminReports />} />
          <Route path="/admin/activity-log" element={<ActivityLog />} />
          <Route
            path="/admin/account-deletion-requests"
            element={<AccountDeletionRequests />}
          />
          <Route
            path="/admin/chat-monitoring"
            element={<AdminChatMonitoring />}
          />
          <Route path="/admin/support-chat" element={<SupportChat />} />
          <Route
            path="/admin/customer-requests"
            element={<CustomerRequests />}
          />
          <Route path="/admin/banners" element={<Banners />} />
          <Route path="/admin/testimonials" element={<Testimonials />} />
          <Route path="/admin/auctions" element={<AuctionManagement />} />
          <Route path="/admin/settings" element={<Settings />} />
          <Route path="/admin/auction-financial-settings" element={<AuctionFinancialSettings />} />

          {/* Add other admin routes as needed */}
        </Route>

        {/* CMS & Info */}
        <Route path="/blog" element={<Blog />} />
        <Route path="/blog/all" element={<AllBlog />} />
        <Route path="/blog/:id" element={<BlogDetails />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/privacy-policy" element={<OurPrivacyPolicy />} />
        <Route path="/refund-policy" element={<RefundPolicy />} />
        <Route path="/service-policy" element={<ServicePolicy />} />
        <Route path="/terms-condition" element={<Navigate replace to={{ pathname: "/terms-conditions", search: location.search, hash: location.hash }} />} />
        <Route path="/terms-conditions" element={<TermsCondition />} />
        {/* Legacy links redirect; only the canonical route renders Terms content. */}
        <Route path="/terms-and-conditions" element={<Navigate replace to={{ pathname: "/terms-conditions", search: location.search, hash: location.hash }} />} />

        <Route path="/help-center" element={<HelpCenter />} />
        <Route path="/help" element={<HelpCenter />} />
        <Route path="/help/faqs" element={<FAQs />} />
        <Route path="/help/*" element={<HelpCenter />} />

        {/* 404 */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
  // Retain the SDK once requested; route-key remounts must not reload Google.
  return googleRequested || needsGoogle ? <AuthRouteGuard>{routes}</AuthRouteGuard> : routes;
};

export default AppRouter;
