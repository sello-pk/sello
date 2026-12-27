import Role from "../models/roleModel.js";
import Logger from "../utils/logger.js";
import { hasAdminFullAccess, resolveStaffPermissions } from "../config/rbacPolicy.js";

const PERMISSION_ALIASES = {
  // Backward compatibility for legacy checks
  manageListings: [
    "approveListings",
    "editListings",
    "deleteListings",
    "featureListings",
  ],
  manageTestimonials: ["viewTestimonials", "manageTestimonials"],
  manageCategories: [
    "manageCategories",
    "createCategories",
    "editCategories",
    "deleteCategories",
  ],
  managePromotions: [
    "managePromotions",
    "createPromotions",
    "editPromotions",
    "deletePromotions",
  ],
};

const hasResolvedPermission = (userPermissions, permission) => {
  if (!permission) return false;
  const aliases = PERMISSION_ALIASES[permission] || [permission];
  return aliases.some((perm) => Boolean(userPermissions?.[perm]));
};

/** The permissions of a staff member, read from their role. Kept on the request's account so they are read once. */
export const getUserPermissions = async (user) => {
  if (!user || user.role !== "admin") return {};
  if (user.staffPermissions) return user.staffPermissions;
  const role = user.roleId ? await Role.findById(user.roleId).lean() : null;
  const permissions = resolveStaffPermissions(user, role);
  Object.defineProperty(user, "staffPermissions", { value: permissions, configurable: true });
  return permissions;
};

/** A staff account that has no role, or a role without any rights. It can sign in and see its own account, nothing else. */
export const isStaffWithoutRights = async (user) => Boolean(user && user.role === "admin") && !hasAdminFullAccess(user) &&
  !Object.values(await getUserPermissions(user)).some(Boolean);

export const userHasPermission = async (user, permission) => {
  if (await hasFullAccessRole(user)) return true;
  return hasResolvedPermission(await getUserPermissions(user), permission);
};

/** Staff who may read and answer support chats. */
export const handlesSupport = async (user) => await userHasPermission(user, "manageSupportTickets") || userHasPermission(user, "respondToInquiries");

const hasFullAccessRole = async (user) => {
  return hasAdminFullAccess(user);
};

/**
 * Check if user has specific permission
 */
export const hasPermission = (permission) => {
  return async (req, res, next) => {
    try {
      if (await hasFullAccessRole(req.user)) {
        return next();
      }

      // Get user's role and permissions
      const userPermissions = await getUserPermissions(req.user);

      // Check if user has the required permission
      if (!hasResolvedPermission(userPermissions, permission)) {
        return res.status(403).json({
          success: false,
          message: `Access denied. You don't have permission to ${permission}.`,
        });
      }

      next();
    } catch (error) {
      Logger.error("Permission Check Error", error, {
        permission,
        userId: req.user?._id,
      });
      return res.status(500).json({
        success: false,
        message: "Permission check failed. Please try again.",
        error:
          process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  };
};

/**
 * Check if user has any of the specified permissions
 */
export const hasAnyPermission = (...permissions) => {
  return async (req, res, next) => {
    try {
      if (await hasFullAccessRole(req.user)) {
        return next();
      }

      // Get user's role and permissions
      const userPermissions = await getUserPermissions(req.user);

      // Check if user has any of the required permissions
      const hasAny = permissions.some((permission) =>
        hasResolvedPermission(userPermissions, permission)
      );

      if (!hasAny) {
        return res.status(403).json({
          success: false,
          message: "Access denied. Insufficient permissions.",
        });
      }

      next();
    } catch (error) {
      Logger.error("Permission Check Error", error, {
        permissions,
        userId: req.user?._id,
      });
      return res.status(500).json({
        success: false,
        message: "Permission check failed. Please try again.",
        error:
          process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  };
};

/**
 * Check if user has all of the specified permissions
 */
export const hasAllPermissions = (...permissions) => {
  return async (req, res, next) => {
    try {
      if (await hasFullAccessRole(req.user)) {
        return next();
      }

      // Get user's role and permissions
      const userPermissions = await getUserPermissions(req.user);

      // Check if user has all of the required permissions
      const hasAll = permissions.every(
        (permission) => hasResolvedPermission(userPermissions, permission)
      );

      if (!hasAll) {
        return res.status(403).json({
          success: false,
          message: "Access denied. Insufficient permissions.",
        });
      }

      next();
    } catch (error) {
      Logger.error("Permission Check Error", error, {
        permissions,
        userId: req.user?._id,
      });
      return res.status(500).json({
        success: false,
        message: "Permission check failed. Please try again.",
        error:
          process.env.NODE_ENV === "development" ? error.message : undefined,
      });
    }
  };
};

/**
 * Check if user is Admin
 */
export const isAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({
      success: false,
      message: "Only admin can perform this action.",
    });
  }
  next();
};
