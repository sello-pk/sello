import assert from "node:assert/strict";
import test from "node:test";
import { normalizePakistanPhone, sellerContactLinks } from "../../client/src/utils/pakistanPhone.js";

test("Pakistan phone normalization handles local, international and formatted numbers", () => {
  for (const value of ["03122221474", "+923122221474", "923122221474", "00923122221474", "+92 (312) 222-1474"]) {
    assert.equal(normalizePakistanPhone(value), "+923122221474");
  }
  for (const value of ["", null, undefined, {}, "not available", "+14155551234", "0312", "03122221474 ext 4"]) {
    assert.equal(normalizePakistanPhone(value), null);
  }
});

test("seller links use published contacts, title and page URL without private profile fallbacks", () => {
  const url = "https://sello.pk/cars/corolla?id=abc";
  const links = sellerContactLinks({ title: "Toyota Corolla 2020", contactNumber: "03122221474" }, url);
  assert.equal(links.tel, "tel:+923122221474");
  assert.equal(new URL(links.whatsapp).pathname, "/923122221474");
  assert.match(new URL(links.whatsapp).searchParams.get("text"), /Toyota Corolla 2020/);
  assert.ok(new URL(links.whatsapp).searchParams.get("text").includes(url));
  assert.deepEqual(sellerContactLinks({ postedBy: { phone: "03122221474" } }, url), { tel: null, whatsapp: null });
  assert.equal(sellerContactLinks({ contactNumber: "bad", postedBy: { role: "dealer", dealerInfo: { businessPhone: "03122221474" } } }, url).tel, links.tel);
  assert.deepEqual(sellerContactLinks({ postedBy: { role: "individual", dealerInfo: { businessPhone: "03122221474" } } }, url), { tel: null, whatsapp: null });
});
