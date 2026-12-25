import test from "node:test";
import assert from "node:assert/strict";
import { AUCTION_MEMBERSHIP_ADMIN_PERMISSION, hasAuctionMembershipAdminAccess } from "../config/auctionMembershipAdminAccess.js";
import { CANONICAL_ROLE_PRESETS, hasAdminFullAccess } from "../config/rbacPolicy.js";
import { PERMISSION_ROUTE_ACCESS as CLIENT_ROUTE_ACCESS, AUCTION_MEMBERSHIP_ADMIN_PERMISSION as CLIENT_PERMISSION } from "../../client/src/constants/rbacPolicy.js";
import { auctionMembershipSettingsView } from "../../client/src/utils/auctionMembershipAdminAccess.js";

test("Auction Membership route, server guard and Settings tab share one permission", () => {
  assert.equal(AUCTION_MEMBERSHIP_ADMIN_PERMISSION, "managePayments");
  assert.equal(CLIENT_PERMISSION, AUCTION_MEMBERSHIP_ADMIN_PERMISSION);
  assert.deepEqual(CLIENT_ROUTE_ACCESS["/admin/auction-membership"], [AUCTION_MEMBERSHIP_ADMIN_PERMISSION]);
});

test("every canonical role and managePayments combination agrees between server and Settings visibility", () => {
  for (const role of Object.values(CANONICAL_ROLE_PRESETS)) {
    for (const enabled of [false, true]) {
      const permissions = { ...role.permissions, managePayments: enabled, viewSettings: !enabled };
      const user = { role: "admin", adminRole: role.name, permissions };
      const serverAllows = hasAdminFullAccess(user) || hasAuctionMembershipAdminAccess(permissions);
      const tab = auctionMembershipSettingsView(user);
      assert.equal(tab.showTab, serverAllows, `${role.name} managePayments=${enabled}`);
      assert.equal(tab.readOnly, !serverAllows, `${role.name} managePayments=${enabled}`);
      assert.equal(serverAllows, enabled || hasAdminFullAccess(user), `${role.name} must not gain access from viewSettings`);
    }
  }
});
