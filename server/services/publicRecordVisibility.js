// Public queries must not publish records created by local seeds or integration harnesses.
// Keep these exclusions independent of membership, verification and bidding rules.
export const nonPublicLabel = /\[local\]|\bintegration\b|\bfixture\b|\bdemo\b|^\s*(?:test|qa|sello_(?:qa|scope|admin))[-_\s]|(?:SELLO Okara office|Dealer [A-Z] inspections)\s+[a-f\d]{10,24}\b/i;
export const nonPublicEmail = /@(?:[^@]+\.)?(?:example\.(?:test|com|org|net)|[^@]+\.(?:test|invalid))$|^(?:local|test|qa|fixture|demo)[-+_.]/i;
const markers = ["_localSeedSource", "_localSeedKey", "_qaRunPrefix", "_scopeAuditPrefix", "_adminQaPrefix", "_testRunPrefix"];

export function publicRecordFilter(textFields = ["name"]) {
  return { $and: [
    ...markers.map(field => ({ [field]: { $exists: false } })),
    ...textFields.map(field => ({ [field]: { $not: nonPublicLabel } })),
    ...(textFields.includes("email") ? [{ email: { $not: nonPublicEmail } }] : []),
  ] };
}
