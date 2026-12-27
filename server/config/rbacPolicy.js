export const PERMISSION_KEYS = [
  "manageUsers",
  "createRoles",
  "editRoles",
  "deleteRoles",
  "inviteUsers",
  "resetPasswords",
  "viewListings",
  "createListings",
  "approveListings",
  "editListings",
  "deleteListings",
  "featureListings",
  "viewDealers",
  "createDealers",
  "approveDealers",
  "editDealers",
  "deleteDealers",
  "manageDealerSubscriptions",
  "viewDealerPerformance",
  "manageBlogs",
  "publishBlogs",
  "deleteBlogs",
  "moderateComments",
  "managePromotions",
  "viewTestimonials",
  "manageTestimonials",
  "createPushNotifications",
  "sendPushNotifications",
  "accessChatbot",
  "viewChatbotLogs",
  "manageSupportTickets",
  "respondToInquiries",
  "escalateIssues",
  "managePlatformSettings",
  "manageLogo",
  "manageLanguage",
  "manageCurrency",
  "manageCommission",
  "manageIntegrations",
  "viewAnalytics",
  "viewFinancialReports",
  "managePayments",
  "viewAuctions",
  "manageAuctions",
  "createReports",
  "exportReports",
  "manageCategories",
  "viewCategories",
  "createCategories",
  "editCategories",
  "deleteCategories",
  "manageCarTypes",
  "editReports",
  "deleteReports",
  "createChatLogs",
  "editChatLogs",
  "deleteChatLogs",
  "createSupportTickets",
  "deleteSupportTickets",
  "viewInquiries",
  "createInquiries",
  "editInquiries",
  "deleteInquiries",
  "viewBlogs",
  "createBlogs",
  "editBlogs",
  "viewPromotions",
  "createPromotions",
  "editPromotions",
  "deletePromotions",
  "viewNotifications",
  "createNotifications",
  "editNotifications",
  "deleteNotifications",
  "viewSettings",
  "createSettings",
  "editSettings",
  "deleteSettings",
  "manageBanners",
  "viewAuditLogs",
  "viewUserProfiles",
  "viewFullUserProfiles",
  "accessSensitiveAreas",
];

const ALL_FALSE_PERMISSIONS = PERMISSION_KEYS.reduce((acc, key) => {
  acc[key] = false;
  return acc;
}, {});

const createPermissionMap = (enabled = []) => {
  const next = { ...ALL_FALSE_PERMISSIONS };
  enabled.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(next, key)) {
      next[key] = true;
    }
  });
  return next;
};

export const SYSTEM_FULL_ACCESS_ROLE_NAMES = ["Owner", "Super Admin"];
export const SYSTEM_ROLE_NAMES = [
  "Owner",
  "Admin Manager",
  "Finance Manager",
  "Content Manager",
  "Content Writer",
  "Listings Moderator",
  "Support Agent",
  "Marketing Manager",
  "Analytics Viewer",
];

export const LEGACY_ROLE_NAME_MAP = {
  "Super Admin": "Owner",
  "Marketing Team": "Marketing Manager",
  "Blogs/Content Agent": "Content Writer",
  Moderator: "Listings Moderator",
  "Dealer Manager": "Listings Moderator",
};

export const sanitizePermissionMap = (input = {}) =>
  PERMISSION_KEYS.reduce((acc, key) => {
    acc[key] = Boolean(input?.[key]);
    return acc;
  }, {});

export const isSystemRoleName = (roleName = "") =>
  SYSTEM_ROLE_NAMES.includes(roleName);

export const resolveCanonicalRoleName = (roleName = "") =>
  LEGACY_ROLE_NAME_MAP[roleName] || roleName;

export const hasAdminFullAccess = (user) => {
  if (!user || user.role !== "admin") return false;
  // An Admin account without a role has no staff access at all. "npm run check:prod" lists such accounts,
  // and "npm run assign:owner" names the first Owner on the server before a release.
  return SYSTEM_FULL_ACCESS_ROLE_NAMES.includes(resolveCanonicalRoleName(user.adminRole || ""));
};

/** What a staff member may do. A role is the whole truth: old copies saved on the account never add to it. */
export const resolveStaffPermissions = (user, roleDoc = null) => {
  if (!user || user.role !== "admin") return {};
  if (roleDoc?.isActive) return sanitizePermissionMap(roleDoc.permissions?.toObject?.() || roleDoc.permissions || {});
  if (!user.adminRole) return {}; // Rights saved on an account without a role do not count.
  const preset = CANONICAL_ROLE_PRESETS[resolveCanonicalRoleName(user.adminRole)];
  return preset ? { ...preset.permissions } : sanitizePermissionMap(user.permissions || {});
};

/** The Super Admin only: an active account whose role is Owner (shown as Super Admin). */
export const isSuperAdmin = (user) => user?.role === "admin" && user.status === "active" &&
  SYSTEM_FULL_ACCESS_ROLE_NAMES.includes(resolveCanonicalRoleName(user.adminRole || ""));

export const isFullAccessRoleName = (roleName = "") =>
  SYSTEM_FULL_ACCESS_ROLE_NAMES.some((name) => name.toLowerCase() === String(roleName).trim().toLowerCase());

/**
 * Why this admin may not give, change or remove this access, or null when it is allowed.
 * Only the Owner manages Owner access. Nobody can change their own role, and nobody can give a right they do not hold.
 */
export const staffRoleRefusal = (actor, { target, roleNames = [], permissions } = {}, held = actor?.staffPermissions || actor?.permissions || {}) => {
  if (target && String(target._id) === String(actor._id)) return "You cannot change your own role. Another Owner must do this.";
  if (hasAdminFullAccess(actor)) return null;
  if (roleNames.some(isFullAccessRoleName)) return "Only the Owner can give or change Owner access.";
  if (target) {
    if (hasAdminFullAccess(target)) return "Only the Owner can change this account.";
    if (target.status && target.status !== "active") return "This account is suspended or inactive. Only the Owner can make it active staff.";
  }
  const added = PERMISSION_KEYS.filter((key) => permissions?.[key] && !held[key]);
  return added.length ? `You cannot give rights you do not have yourself (${added.slice(0, 3).join(", ")}${added.length > 3 ? ", …" : ""}). Ask the Owner.` : null;
};

const ownerPermissions = createPermissionMap(PERMISSION_KEYS);

const adminManagerPermissions = createPermissionMap([
  "manageUsers",
  "inviteUsers",
  "resetPasswords",
  "viewListings",
  "createListings",
  "approveListings",
  "editListings",
  "deleteListings",
  "featureListings",
  "viewDealers",
  "createDealers",
  "approveDealers",
  "editDealers",
  "deleteDealers",
  "manageDealerSubscriptions",
  "viewDealerPerformance",
  "viewBlogs",
  "createBlogs",
  "editBlogs",
  "deleteBlogs",
  "manageBlogs",
  "publishBlogs",
  "moderateComments",
  "viewCategories",
  "createCategories",
  "editCategories",
  "deleteCategories",
  "manageCategories",
  "manageCarTypes",
  "viewPromotions",
  "createPromotions",
  "editPromotions",
  "deletePromotions",
  "managePromotions",
  "viewTestimonials",
  "manageTestimonials",
  "viewNotifications",
  "createNotifications",
  "editNotifications",
  "deleteNotifications",
  "createPushNotifications",
  "sendPushNotifications",
  "accessChatbot",
  "viewChatbotLogs",
  "createChatLogs",
  "editChatLogs",
  "deleteChatLogs",
  "manageSupportTickets",
  "createSupportTickets",
  "deleteSupportTickets",
  "respondToInquiries",
  "escalateIssues",
  "viewInquiries",
  "createInquiries",
  "editInquiries",
  "deleteInquiries",
  "viewAnalytics",
  "viewFinancialReports",
  "createReports",
  "exportReports",
  "viewAuditLogs",
  "viewAuctions",
  "manageAuctions",
  "viewSettings",
  "managePlatformSettings",
  "manageLogo",
  "manageLanguage",
  "manageCurrency",
  "manageBanners",
  "viewUserProfiles",
  "viewFullUserProfiles",
]);

const financeManagerPermissions = createPermissionMap([
  "viewAnalytics",
  "viewFinancialReports",
  "createReports",
  "exportReports",
  "managePayments",
  "manageCommission",
  "viewSettings",
]);

const contentManagerPermissions = createPermissionMap([
  "viewAnalytics",
  "viewCategories",
  "editCategories",
  "viewBlogs",
  "createBlogs",
  "editBlogs",
  "deleteBlogs",
  "manageBlogs",
  "publishBlogs",
  "moderateComments",
  "viewTestimonials",
  "manageTestimonials",
]);

const contentWriterPermissions = createPermissionMap([
  "viewBlogs",
  "createBlogs",
  "editBlogs",
  "moderateComments",
]);

const listingsModeratorPermissions = createPermissionMap([
  "viewAnalytics",
  "viewListings",
  "approveListings",
  "editListings",
  "featureListings",
  "viewDealers",
  "viewAuctions",
]);

const supportAgentPermissions = createPermissionMap([
  "viewAnalytics",
  "viewListings",
  "viewDealers",
  "viewUserProfiles",
  "accessChatbot",
  "viewChatbotLogs",
  "manageSupportTickets",
  "respondToInquiries",
  "viewInquiries",
  "createInquiries",
  "editInquiries",
]);

const marketingManagerPermissions = createPermissionMap([
  "viewAnalytics",
  "viewListings",
  "viewPromotions",
  "createPromotions",
  "editPromotions",
  "deletePromotions",
  "managePromotions",
  "viewNotifications",
  "createNotifications",
  "editNotifications",
  "deleteNotifications",
  "createPushNotifications",
  "sendPushNotifications",
]);

const analyticsViewerPermissions = createPermissionMap([
  "viewAnalytics",
  "viewFinancialReports",
  "viewAuditLogs",
]);

export const CANONICAL_ROLE_PRESETS = {
  Owner: {
    name: "Owner",
    displayName: "Owner",
    accessLevel: "FULL",
    purpose:
      "Full ownership control. Can manage all modules including roles, payments, and integrations.",
    permissions: ownerPermissions,
    restrictions: [],
    isPreset: true,
  },
  "Admin Manager": {
    name: "Admin Manager",
    displayName: "Admin Manager",
    accessLevel: "FULL",
    purpose:
      "Runs day-to-day operations with broad control except ultra-sensitive owner-only actions.",
    permissions: adminManagerPermissions,
    restrictions: [
      "Cannot create, edit, or delete system roles unless explicitly granted",
      "Cannot manage payment settings or API integrations by default",
    ],
    isPreset: true,
  },
  "Finance Manager": {
    name: "Finance Manager",
    displayName: "Finance Manager",
    accessLevel: "MEDIUM_HIGH",
    purpose: "Manages payments, financial reporting, and finance-related dashboards.",
    permissions: financeManagerPermissions,
    restrictions: ["No listing, content, or user administration access by default"],
    isPreset: true,
  },
  "Content Manager": {
    name: "Content Manager",
    displayName: "Content Manager",
    accessLevel: "MEDIUM_HIGH",
    purpose: "Owns editorial operations for blogs, categories, and testimonials.",
    permissions: contentManagerPermissions,
    restrictions: ["No payment or role management access"],
    isPreset: true,
  },
  "Content Writer": {
    name: "Content Writer",
    displayName: "Content Writer",
    accessLevel: "MEDIUM",
    purpose: "Creates and edits blog content with limited editorial permissions.",
    permissions: contentWriterPermissions,
    restrictions: ["No role, payment, or platform settings access"],
    isPreset: true,
  },
  "Listings Moderator": {
    name: "Listings Moderator",
    displayName: "Listings Moderator",
    accessLevel: "MEDIUM_HIGH",
    purpose: "Moderates listings. Can see auctions, but cannot start, end or change them.",
    permissions: listingsModeratorPermissions,
    restrictions: ["No role, payment, or platform settings access"],
    isPreset: true,
  },
  "Support Agent": {
    name: "Support Agent",
    displayName: "Support Agent",
    accessLevel: "MEDIUM",
    purpose: "Handles customer support, request resolution, and chat oversight.",
    permissions: supportAgentPermissions,
    restrictions: ["No role, payment, or platform settings access"],
    isPreset: true,
  },
  "Marketing Manager": {
    name: "Marketing Manager",
    displayName: "Marketing Manager",
    accessLevel: "MEDIUM_HIGH",
    purpose: "Owns campaigns, promotions, and customer communication.",
    permissions: marketingManagerPermissions,
    restrictions: ["No role, payment, or platform settings access"],
    isPreset: true,
  },
  "Analytics Viewer": {
    name: "Analytics Viewer",
    displayName: "Analytics Viewer",
    accessLevel: "MEDIUM",
    purpose: "Read-only analytics and audit visibility.",
    permissions: analyticsViewerPermissions,
    restrictions: ["Read-only role; no create/edit/delete operations"],
    isPreset: true,
  },
};
