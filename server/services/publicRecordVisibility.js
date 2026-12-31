// Only explicit internal markers exclude records from public reads.
// Names, titles, addresses and email domains never determine visibility.
export const PUBLIC_RECORD_MARKERS = Object.freeze([
  "_localSeedSource", "_localSeedKey", "_qaRunPrefix",
  "_scopeAuditPrefix", "_adminQaPrefix", "_testRunPrefix",
]);
export function publicRecordFilter() {
  return { $and: PUBLIC_RECORD_MARKERS.map(key => ({ [key]: { $exists: false } })) };
}

// What a visitor may see about a person. Account emails, account phones, staff names and
// dealer paperwork stay out of every public response. Admin screens read them separately.
const STAFF_NAME = "SELLO";
export const PUBLIC_BLOG_AUTHOR = Object.freeze({ name: "SELLO Editorial Team" });
const BUSINESS_FIELDS = ["businessName", "businessAddress", "businessPhone", "whatsappNumber", "city", "verified"];
const PUBLIC_BUSINESS_FIELDS = ["businessName", "businessAddress", "city", "verified"]; // visitor-visible; dealer phones are revealed only via the secure contact endpoint
const SELLER_FIELDS = ["_id", "name", "role", "avatar", "sellerRating", "reviewCount", "isVerified", "profileIdentityVerified", "createdAt"];
export const PUBLIC_SELLER_SELECT = [...SELLER_FIELDS.slice(1), ...BUSINESS_FIELDS.map((key) => `dealerInfo.${key}`)].join(" ");
const PRIVATE_LISTING_FIELDS = ["approvedBy", "approvedAt", "rejectionReason", "deletedBy", "deletedAt", "actualSalePrice",
  "mileageFlagged", "mileageFlagReason", "isPotentialDuplicate", "duplicateCheckedAt",
  "contactNumber", "whatsappNumber"];
const pick = (source, keys) => Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));

/** Seller shown with a listing. A listing posted by staff shows SELLO, not the staff member. */
export function publicSeller(user) {
  if (!user?.name) return user;
  if (user.role === "admin") return { _id: user._id, name: STAFF_NAME, isVerified: user.isVerified };
  return { ...pick(user, SELLER_FIELDS),
    ...(user.role === "dealer" && user.dealerInfo && { dealerInfo: pick(user.dealerInfo, PUBLIC_BUSINESS_FIELDS) }) };
}
export function publicListing(car) {
  const data = { ...(car.toObject?.() ?? car) };
  for (const key of PRIVATE_LISTING_FIELDS) delete data[key];
  // Older versions saved car details such as four doors on every bike. A bike has none, so visitors never see them.
  if (["Bike", "E-bike"].includes(data.vehicleType)) for (const key of ["carDoors", "horsepower", "numberOfCylinders"]) if (key === "carDoors" || !data[key]) delete data[key];
  data.postedBy = publicSeller(data.postedBy);
  return data;
}
/** Person who wrote a public comment. */
export function publicMember(user) {
  if (!user?.name) return user;
  return user.role === "admin" ? { _id: user._id, name: STAFF_NAME } : pick(user, ["_id", "name", "avatar"]);
}
/** Auction vehicle without its owner, buyer, registration papers, report link or internal records. */
export function publicAuctionCar(lot) {
  const { submittedBy: _owner, winner: _buyer, floorWinner: _yardBuyer, documentUrls: _papers, inspectionReportPdfUrl: file,
    inspectionBooking: report, saleFeeTerms: _fee, noticesSent: _notices, ...data } = lot;
  return { ...data, currentBidder: null, inspectionReportType: report ? "sello" : file ? "file" : null };
}
