// Only explicit internal markers exclude records from public reads.
// Names, titles, addresses and email domains never determine visibility.
export const PUBLIC_RECORD_MARKERS = Object.freeze([
  "_localSeedSource", "_localSeedKey", "_qaRunPrefix",
  "_scopeAuditPrefix", "_adminQaPrefix", "_testRunPrefix",
]);
export function publicRecordFilter() {
  return { $and: PUBLIC_RECORD_MARKERS.map(key => ({ [key]: { $exists: false } })) };
}
