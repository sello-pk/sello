// Public inventory excludes local seeds and known integration/QA records.
export const nonPublicLabel = /\[local\]|\bintegration\b|\bfixture\b|\bdemo\b|^\s*(?:test|qa|sello_(?:qa|scope|admin))[-_\s]|(?:SELLO Okara office|Dealer [A-Z] inspections)\s+[a-f\d]{10,24}\b/i;
const nonPublicEmail = /@(?:[^@]+\.)?(?:example\.(?:test|com|org|net)|[^@]+\.(?:test|invalid))$|^(?:local|test|qa|fixture|demo)[-+_.]/i;
export function publicRecordFilter(fields = ["name"]) {
  return { $and: [
    ...["_localSeedSource", "_localSeedKey", "_qaRunPrefix", "_scopeAuditPrefix", "_adminQaPrefix", "_testRunPrefix"].map(key => ({ [key]: { $exists: false } })),
    ...fields.map(key => ({ [key]: { $not: nonPublicLabel } })),
    ...(fields.includes("email") ? [{ email: { $not: nonPublicEmail } }] : []),
  ] };
}
