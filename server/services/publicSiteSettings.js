import { normalizePakistanPhone } from "../../client/src/utils/pakistanPhone.js";

// Allow-list one public setting; never expose the generic settings collection.
export function publicContactSettings(setting, { database, environment } = {}) {
  const seeded = setting?._localSeedSource || setting?._qaRunPrefix;
  const localFixture = database === "sello_test" && environment !== "production";
  return { officialContactPhone: seeded && !localFixture
    ? null : normalizePakistanPhone(setting?.value) };
}

/** The email shown to customers. Seeded test values never reach a real site. */
export const publicContactEmail = (setting) => {
  const email = setting?._localSeedSource || setting?._qaRunPrefix ? "" : String(setting?.value || "").trim();
  return /^\S+@\S+\.\S+$/.test(email) ? email : null;
};
