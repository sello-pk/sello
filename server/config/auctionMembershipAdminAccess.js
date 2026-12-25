export const AUCTION_MEMBERSHIP_ADMIN_PERMISSION = "managePayments";

export const hasAuctionMembershipAdminAccess = (permissions = {}) =>
  permissions[AUCTION_MEMBERSHIP_ADMIN_PERMISSION] === true;
