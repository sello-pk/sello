import test from "node:test";
import assert from "node:assert/strict";
import { BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS, BUSINESS_MEMBERSHIP_ADMIN_ROUTES, businessMembershipActionCapability, hasBusinessMembershipAdminPermission } from "../config/businessMembershipAdminAccess.js";
import { CANONICAL_ROLE_PRESETS, hasAdminFullAccess } from "../config/rbacPolicy.js";
import { PERMISSION_ROUTE_ACCESS } from "../../client/src/constants/rbacPolicy.js";

const capabilities = ["read", "decide", "managePayments"];

test("Admin route policy and server guard definitions use the matching dealer/payment permissions", () => {
  assert.deepEqual(PERMISSION_ROUTE_ACCESS["/admin/dealers"], ["viewDealers", "approveDealers", "editDealers", "createDealers", "deleteDealers"]);
  assert.equal(BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.read, "viewDealers");
  assert.equal(BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.decide, "approveDealers");
  assert.equal(BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS.managePayments, "managePayments");
  assert.ok(BUSINESS_MEMBERSHIP_ADMIN_ROUTES.read.length >= 3);
  assert.ok(BUSINESS_MEMBERSHIP_ADMIN_ROUTES.decide.some((route) => route.includes("verification")));
  assert.ok(BUSINESS_MEMBERSHIP_ADMIN_ROUTES.managePayments.some((route) => route.includes("approveActivation")));
});

test("all preset roles and all view/decide/payment permission combinations match the server guard definitions", () => {
  const roles = Object.values(CANONICAL_ROLE_PRESETS);
  for (const role of roles) {
    for (let mask = 0; mask < 2 ** capabilities.length; mask += 1) {
      const permissions = { ...role.permissions };
      capabilities.forEach((capability, index) => {
        permissions[BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS[capability]] = Boolean(mask & (1 << index));
      });
      capabilities.forEach((capability) => {
        assert.equal(
          hasBusinessMembershipAdminPermission(permissions, capability),
          Boolean(permissions[BUSINESS_MEMBERSHIP_ADMIN_PERMISSIONS[capability]]),
          `${role.name} mask ${mask} ${capability}`,
        );
      });
    }
  }
});

test("combined membership action route selects the corresponding dealer or payment guard", () => {
  assert.equal(businessMembershipActionCapability({ verification: "approved" }), "decide");
  assert.equal(businessMembershipActionCapability({ disabledTools: [] }), "decide");
  assert.equal(businessMembershipActionCapability({ membership: "suspended" }), "managePayments");
  assert.equal(businessMembershipActionCapability({ approveActivation: true }), "managePayments");
});

test("only full-access owners and legacy unscoped admin accounts bypass permission guards", () => {
  assert.equal(hasAdminFullAccess({ role: "admin", adminRole: "Owner" }), true);
  assert.equal(hasAdminFullAccess({ role: "admin", adminRole: "Super Admin" }), true);
  assert.equal(hasAdminFullAccess({ role: "admin", adminRole: "Admin Manager", permissions: { viewDealers: true } }), false);
  assert.equal(hasAdminFullAccess({ role: "admin", adminRole: "Finance Manager", permissions: { managePayments: true } }), false);
  assert.equal(hasAdminFullAccess({ role: "admin" }), true);
  assert.equal(hasAdminFullAccess({ role: "dealer" }), false);
});
