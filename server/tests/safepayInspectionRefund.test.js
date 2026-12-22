import assert from "node:assert/strict";
import test from "node:test";
import { createSafepayCheckout } from "../services/safepayCheckout.js";

test("inspection refund submits the order tracker and full amount in its original currency", async () => {
  const calls = [];
  const sdk = { order: { cancel: { refund: async (...args) => { calls.push(args); } } } };
  const checkout = createSafepayCheckout({}, sdk);
  await checkout.requestFullRefund({ safepayTracker: "track_fixture", currency: "PKR", amountPaisas: 100001 });
  assert.deepEqual(calls, [["track_fixture", { currency: "PKR", amount: 100001 }]]);
});
