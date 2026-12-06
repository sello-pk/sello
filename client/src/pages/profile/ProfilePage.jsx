import ProfileHero from "../../components/sections/profile/ProfileHero";
import SEO from "../../components/common/SEO";
import { useSearchParams } from "react-router-dom";
import { featuredCheckoutEnabled } from "../../components/features/listings/FeaturedListingOffer";
import { useGetFeaturedOrderQuery } from "../../redux/services/api";

const ProfilePage = () => {
  const [params] = useSearchParams();
  const checkout = params.get("checkout");
  const orderId = params.get("orderId");
  const showCheckout = featuredCheckoutEnabled && /^[a-f\d]{24}$/i.test(orderId || "") &&
    ["returned", "cancelled", "manual"].includes(checkout);
  const { currentData: order, isFetching, isError, refetch } = useGetFeaturedOrderQuery(orderId, {
    skip: !showCheckout,
    refetchOnMountOrArgChange: true,
  });

  let checkoutMessage = "Payment verification is pending.";
  if (isFetching && !order) checkoutMessage = "Checking payment status…";
  else if (isError) checkoutMessage = "Could not check payment status.";
  else if (order?.status === "manual_review") checkoutMessage = "Receipt submitted. An Admin will review your payment.";
  else if (order?.status === "rejected") checkoutMessage = `Receipt rejected. ${order.manualPayment?.reason || ""}`;
  else if (order?.status === "refunded") checkoutMessage = "Payment refunded. The paid Featured placement ended.";
  else if (order?.status === "disputed") checkoutMessage = "Payment is disputed. Featured placement is paused.";
  else if (order?.status === "cancelled" || order?.status === "expired") checkoutMessage = "This checkout has closed. Open Make Featured on the listing to start a new order.";
  else if (order?.fulfillment?.status === "needs_review") checkoutMessage = "Payment verified. Your order needs review before Featured placement can start.";
  else if (order?.fulfillment?.status === "active") {
    const expiresAt = new Date(order.fulfillment.expiresAt);
    checkoutMessage = expiresAt > new Date()
      ? `Featured placement is active until ${expiresAt.toLocaleString()}.`
      : "Featured placement has ended.";
  } else if (order?.status === "paid") checkoutMessage = "Payment verified. Featured placement is pending.";
  else if (order?.payment?.lastFailureAt) checkoutMessage = "The last payment attempt failed. You can retry from Make Featured.";
  else if (checkout === "cancelled") checkoutMessage = "You left Safepay checkout. Check the payment status before retrying.";

  return (
    <>
      <SEO
        title="My Profile - Account Settings & Preferences | Sello.pk"
        description="Manage your profile settings, update personal information, change password, and customize your Sello account preferences."
        keywords="profile, account settings, user profile, manage account, personal information"
        canonical="https://sello.pk/profile"
      />
      <div className="min-h-screen bg-gray-50">
        {/* Hidden H1 for SEO */}
        <h1 className="sr-only">My Profile - Account Settings</h1>
        {showCheckout && (
          <p role="status" className="mx-auto max-w-7xl px-4 pt-5 text-sm text-gray-700">
            {checkoutMessage}
            {!order?.fulfillment?.status && !isFetching && (
              <button type="button" onClick={refetch} className="ml-2 font-semibold underline">
                Check again
              </button>
            )}
          </p>
        )}
        <ProfileHero />
      </div>
    </>
  );
};

export default ProfilePage;
