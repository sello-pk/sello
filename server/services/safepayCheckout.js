import createSafepay from "@sfpy/node-core";

const sandboxHost = "https://sandbox.api.getsafepay.com";
const liveHost = "https://api.getsafepay.com";

export function getSafepaySandboxConfig(env = process.env) {
  if (env.NODE_ENV === "production" || env.SAFEPAY_SANDBOX_ENABLED !== "true") return null;
  const {
    SAFEPAY_SANDBOX_SECRET_KEY: secretKey,
    SAFEPAY_SANDBOX_PUBLIC_KEY: publicKey,
    SAFEPAY_SANDBOX_INTENT: intent,
    SAFEPAY_SANDBOX_RETURN_URL: returnUrl,
  } = env;
  if (!secretKey || !publicKey || !["CYBERSOURCE", "MPGS"].includes(intent) || !returnUrl) return null;

  let url;
  try {
    url = new URL(returnUrl);
  } catch {
    return null;
  }
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password) return null;
  return { secretKey, publicKey, intent, returnUrl: url.href, environment: "sandbox", host: sandboxHost, webhookSecret: env.SAFEPAY_SANDBOX_WEBHOOK_SECRET };
}

export function getSafepayConfig(env = process.env) {
  if (env.NODE_ENV !== "production") return getSafepaySandboxConfig(env);
  if (env.SAFEPAY_LIVE_ENABLED !== "true") return null;
  const {
    SAFEPAY_LIVE_SECRET_KEY: secretKey, SAFEPAY_LIVE_PUBLIC_KEY: publicKey,
    SAFEPAY_LIVE_INTENT: intent, SAFEPAY_LIVE_WEBHOOK_SECRET: webhookSecret,
    SAFEPAY_LIVE_RETURN_URL: returnUrl,
  } = env;
  if (!secretKey || !publicKey || !webhookSecret || !["CYBERSOURCE", "MPGS"].includes(intent)) return null;
  try {
    const url = new URL(returnUrl);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return { secretKey, publicKey, intent, webhookSecret, returnUrl: url.href, environment: "production", host: liveHost };
  } catch {
    return null;
  }
}

export function createSafepayCheckout(config, sdk = createSafepay(config.secretKey, {
  authType: "secret",
  host: config.host,
})) {
  return {
    async requestFullRefund(order) {
      await sdk.order.cancel.refund(order.safepayTracker, {
        currency: order.currency, amount: order.amountPaisas,
      });
    },
    async fetchTracker(token) {
      const response = await sdk.reporter.payments.fetch(token);
      return response?.data?.tracker ?? response?.data;
    },

    async createTracker(order) {
      const response = await sdk.payments.session.setup({
        merchant_api_key: config.publicKey,
        intent: config.intent,
        mode: "payment",
        entry_mode: "raw",
        currency: order.currency,
        amount: order.amountPaisas,
        metadata: { order_id: String(order._id) },
        include_fees: false,
      });
      const tracker = response?.data?.tracker;
      const quote = tracker?.purchase_totals?.quote_amount;
      if (!tracker?.token || tracker.environment !== config.environment ||
          quote?.currency !== order.currency || quote.amount !== order.amountPaisas) {
        throw new Error("Safepay returned an unexpected payment tracker");
      }
      return tracker.token;
    },

    async getHostedUrl(order, tracker, returnPath) {
      const { data: passport } = await sdk.client.passport.create();
      if (typeof passport !== "string" || !passport) throw new Error("Safepay passport missing");

      const redirect = new URL(config.returnUrl);
      if (returnPath) redirect.pathname = returnPath;
      redirect.searchParams.set("orderId", String(order._id));
      redirect.searchParams.set("checkout", "returned");
      const cancel = new URL(redirect);
      cancel.searchParams.set("checkout", "cancelled");
      return sdk.checkout.createCheckoutUrl({
        tracker,
        tbt: passport,
        env: config.environment,
        order_id: String(order._id),
        source: "hosted",
        redirect_url: redirect.href,
        cancel_url: cancel.href,
      });
    },
  };
}
