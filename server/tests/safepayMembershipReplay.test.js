import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { safepayWebhook } from "../controllers/safepayWebhookController.js";
import PaymentOrder from "../models/paymentOrderModel.js";

test("signed Safepay replay acknowledges an already fulfilled membership without writing it again", async (t) => {
  const env = {
    NODE_ENV: "test",
    SAFEPAY_SANDBOX_ENABLED: "true",
    SAFEPAY_SANDBOX_SECRET_KEY: "test",
    SAFEPAY_SANDBOX_PUBLIC_KEY: "test",
    SAFEPAY_SANDBOX_INTENT: "CYBERSOURCE",
    SAFEPAY_SANDBOX_RETURN_URL: "http://localhost:5173/profile",
    SAFEPAY_SANDBOX_WEBHOOK_SECRET: "unit-test-signing-secret",
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const order = { amountPaisas: 100_000, currency: "PKR", status: "paid",
    type: "business_membership", fulfillment: { status: "active" } };
  const lookup = t.mock.method(PaymentOrder, "findOne", () => ({
    select: () => ({ lean: async () => order }),
  }));
  const write = t.mock.method(PaymentOrder, "updateOne", () => assert.fail("Replay attempted a payment write"));
  const body = Buffer.from(JSON.stringify({
    type: "payment.succeeded", token: "evt_test",
    data: { tracker: "track_test", state: "TRACKER_ENDED", amount: order.amountPaisas, currency: order.currency },
  }));
  const signature = createHmac("sha512", env.SAFEPAY_SANDBOX_WEBHOOK_SECRET).update(body).digest("hex");
  const statuses = [];
  await safepayWebhook({ body, get: () => signature }, { sendStatus: (status) => statuses.push(status) }, assert.ifError);
  await safepayWebhook({ body, get: () => signature }, { sendStatus: (status) => statuses.push(status) }, assert.ifError);
  assert.deepEqual(statuses, [204, 204]);
  assert.equal(lookup.mock.callCount(), 2);
  assert.equal(write.mock.callCount(), 0);
});
