import { hasRolePermission } from "./roleAccess.js";
import { AUCTION_MEMBERSHIP_ADMIN_PERMISSION } from "../constants/rbacPolicy.js";

export const canManageAuctionMembership = (user) => hasRolePermission(user, AUCTION_MEMBERSHIP_ADMIN_PERMISSION);

export const auctionMembershipSettingsView = (user) => ({
  showTab: canManageAuctionMembership(user),
  readOnly: !canManageAuctionMembership(user),
});
