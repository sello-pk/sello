import test from "node:test";
import assert from "node:assert/strict";
import { canReviewProfileVerification, getIdentityImageType } from "../services/profileVerificationRules.js";

test("Blue Tick review permits only the supported transitions", () => {
  for (const [from, to] of [["pending", "approved"], ["pending", "rejected"], ["approved", "suspended"], ["approved", "revoked"], ["suspended", "approved"], ["suspended", "revoked"]]) {
    assert.equal(canReviewProfileVerification(from, to), true);
  }
  for (const [from, to] of [["rejected", "approved"], ["revoked", "approved"], ["approved", "rejected"], ["pending", "revoked"], ["toString", "approved"]]) {
    assert.equal(canReviewProfileVerification(from, to), false);
  }
});

test("identity uploads reject non-images and truncated headers", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=", "base64");
  assert.equal(getIdentityImageType(png), "image/png");
  assert.equal(getIdentityImageType(png.subarray(0, 8)), null);
  assert.equal(getIdentityImageType(Buffer.from("<svg/>")), null);
  assert.equal(getIdentityImageType(undefined), null);
});
