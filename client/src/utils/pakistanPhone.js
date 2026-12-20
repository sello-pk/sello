// One normalizer for published seller contacts and, once configured, official site contacts.
export function normalizePakistanPhone(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  let digits = String(value).trim().replace(/[\s().-]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("0092")) digits = digits.slice(2);
  if (/^0[2-9]\d{9}$/.test(digits)) digits = `92${digits.slice(1)}`;
  else if (/^[2-9]\d{9}$/.test(digits)) digits = `92${digits}`;
  return /^92[2-9]\d{9}$/.test(digits) ? `+${digits}` : null;
}

export function sellerContactLinks(listing, pageUrl) {
  const business = listing?.postedBy?.role === "dealer" ? listing.postedBy.dealerInfo : undefined;
  // Published listing contact first; only already-public business contacts are fallbacks.
  // Never expose the private User.phone field as a new public fallback.
  const phone = [listing?.contactNumber, listing?.whatsappNumber, business?.businessPhone, business?.whatsappNumber]
    .map(normalizePakistanPhone).find(Boolean);
  const whatsapp = [listing?.whatsappNumber, business?.whatsappNumber, phone]
    .map(normalizePakistanPhone).find(Boolean);
  const title = listing?.title || [listing?.make, listing?.model, listing?.year].filter(Boolean).join(" ") || "this listing";
  const message = `Hi, I am interested in ${title} on SELLO. ${pageUrl}`;
  return {
    tel: phone ? `tel:${phone}` : null,
    whatsapp: whatsapp ? `https://wa.me/${whatsapp.slice(1)}?text=${encodeURIComponent(message)}` : null,
  };
}
