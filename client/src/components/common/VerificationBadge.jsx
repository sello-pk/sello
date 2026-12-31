import { FaUserCheck, FaStore } from "react-icons/fa";

/**
 * SELLO verification badges — two DISTINCT trust signals that must never be
 * confused, combined or auto-granted through the same process:
 *
 *   Verified User     — an individual account whose identity SELLO has verified
 *                        (reflects user.profileIdentityVerified / verified).
 *   Verified Business — a business/dealer that SELLO Admin has reviewed and
 *                        approved (reflects dealerInfo.verified, which only the
 *                        Admin verifyDealer flow can set).
 *
 * Business verification is NEVER derived from paying for a Business Membership,
 * submitting documents, or holding a membership "badge". Those are separate
 * signals and must not render as "Verified Business".
 */

const SIZES = {
  sm: { pill: "px-2 py-0.5 text-[11px] gap-1", icon: 11 },
  md: { pill: "px-2.5 py-1 text-xs gap-1.5", icon: 13 },
  lg: { pill: "px-3 py-1 text-sm gap-1.5", icon: 15 },
};

export function VerifiedUserBadge({ size = "sm", className = "" }) {
  const s = SIZES[size] || SIZES.sm;
  return (
    <span
      className={`inline-flex items-center rounded-full border border-blue-200 bg-blue-50 font-semibold text-blue-700 ${s.pill} ${className}`}
      title="Verified User — this individual's identity has been verified by SELLO"
      aria-label="Verified User"
    >
      <FaUserCheck size={s.icon} aria-hidden="true" />
      Verified User
    </span>
  );
}

export function VerifiedBusinessBadge({ size = "sm", className = "" }) {
  const s = SIZES[size] || SIZES.sm;
  return (
    <span
      className={`inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 font-semibold text-emerald-700 ${s.pill} ${className}`}
      title="Verified Business — this business has been reviewed and approved by SELLO Admin"
      aria-label="Verified Business"
    >
      <FaStore size={s.icon} aria-hidden="true" />
      Verified Business
    </span>
  );
}

/**
 * Chooses the correct badge for a public seller object.
 * Priority: an admin-approved business shows Verified Business; otherwise an
 * identity-verified individual shows Verified User. Anything else renders
 * nothing. The two statuses are independent and never inferred from each other.
 */
export function SellerVerificationBadge({ seller, size = "sm", className = "" }) {
  if (!seller) return null;
  const isBusiness = seller.role === "dealer" && seller?.dealerInfo?.verified === true;
  const isUser = seller?.profileIdentityVerified === true;
  if (!isBusiness && !isUser) return null;
  // The two statuses are independent: show both when both hold, never drop one.
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      {isBusiness && <VerifiedBusinessBadge size={size} />}
      {isUser && <VerifiedUserBadge size={size} />}
    </span>
  );
}

export default SellerVerificationBadge;
