import PaymentOrder from "../models/paymentOrderModel.js";
import Promotion from "../models/promotionModel.js";

const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
/** What a code can be used for. A code works nowhere until staff choose at least one. */
export const PROMOTION_PRODUCTS = { featured: "Featured listings", membership: "Business membership" };
/** A code is used when its payment is confirmed. Unfinished payments of the last day also hold a place. */
const usesFilter = (ids) => ({ "promotion.id": { $in: ids }, $or: [
  { status: { $in: ["paid", "refunded", "disputed", "manual_review"] } },
  { status: { $in: ["draft", "awaiting_payment"] }, createdAt: { $gte: new Date(Date.now() - 86400000) } },
] });

/** Confirmed uses for each code, counted from the payments themselves. */
export async function promotionUses(ids) {
  const rows = await PaymentOrder.aggregate([{ $match: { "promotion.id": { $in: ids }, status: { $in: ["paid", "refunded", "disputed"] } } },
    { $group: { _id: "$promotion.id", used: { $sum: 1 }, discount: { $sum: "$promotion.discountPaisas" } } }]);
  return new Map(rows.map((row) => [String(row._id), { used: row.used, discountPkr: Math.round(row.discount / 100) }]));
}

const audienceMatches = (audience, user) => audience === "all" || (audience === "dealers" ? user.role === "dealer" : user.role === "individual");

/** Work out the price with a code, or explain why the code does not work. The server always decides, never the browser. */
export async function priceWithPromotion({ code, user, product, amountPaisas }) {
  const promoCode = typeof code === "string" ? code.trim().toUpperCase().slice(0, 40) : "";
  if (!promoCode) return { amountPaisas };
  const promotion = await Promotion.findOne({ promoCode }).lean();
  const now = new Date();
  if (!promotion || !promotion.isActive || promotion.status !== "active" || promotion.startDate > now || promotion.endDate < now) refuse("This promo code is not valid or has ended.");
  if (!(promotion.appliesTo || []).includes(product)) refuse("This promo code cannot be used for this purchase.");
  if (!audienceMatches(promotion.targetAudience, user)) refuse("This promo code is not for your type of account.");
  if (await PaymentOrder.countDocuments(usesFilter([promotion._id])) >= promotion.usageLimit) refuse("This promo code has been used up.");
  if (amountPaisas < promotion.minPurchaseAmount * 100) refuse(`This promo code needs a purchase of at least PKR ${promotion.minPurchaseAmount.toLocaleString()}.`);
  let discountPaisas = promotion.discountType === "percentage" ? Math.floor(amountPaisas * promotion.discountValue / 100) : Math.round(promotion.discountValue * 100);
  if (promotion.maxDiscountAmount) discountPaisas = Math.min(discountPaisas, promotion.maxDiscountAmount * 100);
  // Safepay works with whole rupees here, and a payment of zero cannot be made.
  discountPaisas = Math.floor(discountPaisas / 100) * 100;
  if (discountPaisas <= 0 || amountPaisas - discountPaisas < 100) refuse("This promo code cannot be used for this price.");
  return { amountPaisas: amountPaisas - discountPaisas, promotion: { id: promotion._id, code: promotion.promoCode, discountPaisas, fullPricePaisas: amountPaisas } };
}

const FIELDS = ["title", "description", "promoCode", "discountType", "discountValue", "usageLimit", "startDate", "endDate", "targetAudience", "status", "minPurchaseAmount", "maxDiscountAmount", "appliesTo"];
/** Only the fields of the form, checked before they are saved. */
export const promotionInput = (body = {}) => {
  const input = Object.fromEntries(FIELDS.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));
  if (input.appliesTo !== undefined && (!Array.isArray(input.appliesTo) || input.appliesTo.some((key) => !Object.hasOwn(PROMOTION_PRODUCTS, key)))) refuse("Choose where the code can be used.");
  if (input.promoCode !== undefined && !/^[A-Z0-9_-]{3,40}$/i.test(String(input.promoCode).trim())) refuse("Use 3 to 40 letters, numbers, - or _ for the code.");
  if (input.maxDiscountAmount === "" || Number(input.maxDiscountAmount) === 0) input.maxDiscountAmount = null;
  return input;
};
export const checkPromotion = (promotion) => {
  if (promotion.discountType === "percentage" && !(promotion.discountValue > 0 && promotion.discountValue <= 90)) refuse("A percentage must be between 1 and 90.");
  if (!(promotion.discountValue > 0)) refuse("Enter a discount above zero.");
  if (!(promotion.endDate > promotion.startDate)) refuse("The end must be after the start.");
};
