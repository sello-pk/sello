import Settings from "../models/settingsModel.js";
import { getSafepayConfig } from "./safepayCheckout.js";

export const featuredPaymentSettingsKey = "featuredPaymentMethods";
export const manualFeaturedMethods = ["jazzcash", "easypaisa", "bank_transfer"];

export const paymentSwitchEnabled = value => value !== false && value !== "false";
export const platformPaymentsEnabled = async () => paymentSwitchEnabled((await Settings.findOne({ key: "paymentSystemEnabled" }).lean())?.value);

// The existing master setting governs new paid checkouts across all products.
// Previously verified payments must still reconcile and fulfill while it is off.
export async function requirePaymentsEnabled(_req, res, next) {
  try {
    if (!await platformPaymentsEnabled()) return res.status(503).json({ success: false, code: "PAYMENTS_DISABLED", message: "New payments are disabled in Admin Settings." });
    next();
  } catch (error) { next(error); }
}

export const readFeaturedPaymentSettings = async () => {
  const settings = await Settings.findOne({ key: featuredPaymentSettingsKey }).lean();
  return settings?.value || {};
};

export const featuredSafepayAvailable = (settings) =>
  settings.safepay === true && Boolean(getSafepayConfig()?.webhookSecret);
