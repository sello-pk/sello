// Core of the seller-contact privacy fix (no DB required): the public
// serializer must strip listing phone numbers and dealer phone numbers while
// preserving non-sensitive fields and the verification flag used by badges.
import test from "node:test";
import assert from "node:assert/strict";
import { publicListing, publicSeller } from "../services/publicRecordVisibility.js";

test("publicListing strips contactNumber / whatsappNumber from public output", () => {
  const out = publicListing({
    _id: "x", title: "Toyota Corolla", price: 100, city: "Lahore",
    contactNumber: "+923001234567", whatsappNumber: "+923007654321",
    postedBy: { _id: "u", name: "Ali", role: "individual", profileIdentityVerified: true },
  });
  assert.equal(out.contactNumber, undefined, "listing contactNumber must not be public");
  assert.equal(out.whatsappNumber, undefined, "listing whatsappNumber must not be public");
  assert.equal(out.title, "Toyota Corolla", "non-sensitive fields preserved");
  assert.equal(out.postedBy.profileIdentityVerified, true, "individual verification flag preserved for badge");
});

test("publicSeller hides dealer phones but keeps business name + verification", () => {
  const seller = publicSeller({
    _id: "u", name: "ABC Motors", role: "dealer",
    dealerInfo: {
      businessName: "ABC Motors", businessAddress: "Mall Rd", city: "Lahore",
      businessPhone: "+923001234567", whatsappNumber: "+923007654321", verified: true,
    },
  });
  assert.equal(seller.dealerInfo.businessPhone, undefined, "dealer businessPhone must not be public");
  assert.equal(seller.dealerInfo.whatsappNumber, undefined, "dealer whatsappNumber must not be public");
  assert.equal(seller.dealerInfo.verified, true, "verification flag preserved for Verified Business badge");
  assert.equal(seller.dealerInfo.businessName, "ABC Motors", "public business info preserved");
});
