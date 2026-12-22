import assert from "node:assert/strict";
import test from "node:test";
import { publicContactSettings } from "../services/publicSiteSettings.js";

test("public contact settings allow-list one Admin setting and never invent a fallback", () => {
  assert.deepEqual(publicContactSettings(), { officialContactPhone: null });
  for (const value of ["", "bad", null]) assert.deepEqual(publicContactSettings({ value }), { officialContactPhone: null });
  const value = ["+92", "300", "0000000"].join(" ");
  assert.deepEqual(publicContactSettings({ value, privateKey: "must not escape", updatedBy: "private" }),
    { officialContactPhone: value.replaceAll(" ", "") });
});

test("seeded official contacts can be served only from sello_test outside production", () => {
  const setting = { value: ["+92", "300", "0000000"].join(" "), _localSeedSource: "local" };
  assert.ok(publicContactSettings(setting, { database: "sello_test", environment: "development" }).officialContactPhone);
  for (const options of [{ database: "sello_test", environment: "production" }, { database: "sello_db", environment: "development" }, {}]) {
    assert.equal(publicContactSettings(setting, options).officialContactPhone, null);
  }
});
