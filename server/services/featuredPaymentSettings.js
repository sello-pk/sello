import Settings from "../models/settingsModel.js";
import { getSafepayConfig } from "./safepayCheckout.js";

export const featuredPaymentSettingsKey = "featuredPaymentMethods";
export const manualFeaturedMethods = ["jazzcash", "easypaisa", "bank_transfer"];

export const readFeaturedPaymentSettings = async () => {
  const settings = await Settings.findOne({ key: featuredPaymentSettingsKey }).lean();
  return settings?.value || {};
};

export const featuredSafepayAvailable = (settings) =>
  settings.safepay === true && Boolean(getSafepayConfig()?.webhookSecret);
