/**
 * Google Analytics key events. An event is sent only on the live website, only after cookie consent, and only for an action that worked.
 * Names, phone numbers, emails, CNIC, search words and payment references are never sent: anything not in SAFE is dropped.
 */
import { hasCookieConsent } from "../components/ads/consent.js";
import { GA_ID, isAnalyticsEnabled } from "../components/ads/loadMarketingScripts.js";

const SAFE = ["vehicle_type", "make", "model", "year", "city", "price", "value", "currency", "method", "contact_target", "payment_for", "results", "transaction_id"];
const AWAITING = "sello-awaiting-payment", NEWEST = "newest-membership-order";

export const trackEvent = (name, details = {}) => {
  if (typeof window === "undefined" || typeof window.gtag !== "function" || !isAnalyticsEnabled() || !hasCookieConsent()) return;
  const safe = Object.fromEntries(SAFE.filter((key) => !["", null, undefined].includes(details[key])).map((key) => [key, details[key]]));
  try { window.gtag("event", name, { ...safe, send_to: GA_ID }); } catch { /* tracking never breaks a page */ }
};

export const vehicleDetails = (car = {}) => ({ vehicle_type: car.vehicleType || car.category || "Car", make: car.make, model: car.model, year: Number(car.year) || undefined, city: car.city, price: Number(car.price) || undefined });

/** One contact is one contact_seller, and the channel has its own event. */
export const trackSellerContact = (channel, car) => {
  trackEvent(channel === "whatsapp" ? "whatsapp_click" : "phone_click", { ...vehicleDetails(car || {}), contact_target: "seller" });
  trackEvent("contact_seller", { ...vehicleDetails(car || {}), method: channel });
};

const read = () => { try { return JSON.parse(localStorage.getItem(AWAITING)) || {}; } catch { return {}; } };
const write = (orders) => { try { localStorage.setItem(AWAITING, JSON.stringify(orders)); } catch { /* private mode */ } };
/** The payment is confirmed later by the server, often after a visit to Safepay. So the order is remembered until then, and counted once. */
const awaitPayment = (id, paymentFor) => { if (id) write(Object.fromEntries([...Object.entries(read()), [String(id), paymentFor]].slice(-20))); };
const settle = (id, paid, amountPaisas) => {
  const orders = read(), paymentFor = orders[id];
  if (!paid || !paymentFor) return;
  delete orders[id]; write(orders);
  const details = { payment_for: paymentFor, value: Number(amountPaisas) / 100 || undefined, currency: "PKR", transaction_id: String(id) };
  trackEvent("payment_success", details);
  if (paymentFor === "featured_listing") trackEvent("featured_purchase", details);
  if (paymentFor === "inspection") trackEvent("inspection_booking_complete", details);
};

const isCustomer = (user) => Boolean(user) && String(user.role || "").toLowerCase() !== "admin";
const answers = {
  registerUser: () => trackEvent("sign_up", { method: "email" }),
  loginUser: (data) => isCustomer(data?.user) && trackEvent("login", { method: "email" }),
  googleLogin: (data) => isCustomer(data?.user) && trackEvent(data.isNewUser ? "sign_up" : "login", { method: "google" }),
  createCar: (data, arg) => { const form = arg instanceof FormData ? arg : arg?.formData; trackEvent("ad_posted", vehicleDetails(Object.fromEntries(["vehicleType", "make", "model", "year", "city", "price"].map((key) => [key, form?.get?.(key)])))); },
  createValuation: (data, arg) => !data?.insufficient && !data?.data?.insufficient && trackEvent("estimator_complete", vehicleDetails({ ...arg, price: undefined, city: arg?.registrationCity })),
  placeBid: () => trackEvent("auction_bid"),
  bookInspectionVisit: (data) => data?.status === "confirmed" ? trackEvent("inspection_booking_complete") : awaitPayment(data?.id, "inspection"),
  startFeaturedCheckout: (data, id) => awaitPayment(id, "featured_listing"),
  submitFeaturedReceipt: (data, arg) => awaitPayment(arg?.orderId, "featured_listing"),
  startInspectionCheckout: (data, id) => awaitPayment(id, "inspection"),
  sendInspectionReceipt: (data, arg) => awaitPayment(arg?.id, "inspection"),
  // These answers carry no order number, so the newest order is used when the membership page loads next.
  businessCheckout: () => awaitPayment(NEWEST, "membership"),
  sendMembershipReceipt: () => awaitPayment(NEWEST, "membership"),
  getFeaturedOrder: (data) => settle(data?._id, data?.status === "paid", data?.amountPaisas),
  myInspectionVisits: (data) => (Array.isArray(data) ? data : []).forEach((visit) => settle(visit.id, visit.paymentStatus === "paid", visit.totalPaisas)),
  myBusinessMembership: (data) => {
    const rows = data?.orders || [], waiting = read();
    if (waiting[NEWEST] && rows[0]) { const { [NEWEST]: paymentFor, ...rest } = waiting; write({ ...rest, [rows[0]._id]: paymentFor }); }
    rows.forEach((order) => settle(order._id, order.status === "paid", order.amountPaisas));
  },
};
/** Listens to answers of the API that already succeeded, so no screen has to send these events itself. */
export const analyticsMiddleware = () => (next) => (action) => {
  const result = next(action);
  if (action?.type?.endsWith("/fulfilled") && Object.hasOwn(answers, action.meta?.arg?.endpointName || "")) {
    try { answers[action.meta.arg.endpointName](action.payload, action.meta.arg.originalArgs); } catch { /* tracking never breaks a page */ }
  }
  return result;
};
