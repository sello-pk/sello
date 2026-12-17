/**
 * RTK Query cache invalidation for auth/session changes.
 * Keep imports lazy to avoid initialization cycles in production bundles.
 */
let resetCaches;

export function registerAuthCacheResetter(reset) { resetCaches = reset; }

export function invalidateAuthCaches() {
  if (resetCaches) { resetCaches(); return; }
  // Fallback for consumers outside the normal bootstrap; imports stay lazy.
  return Promise.all([
    import("../redux/store.js"), import("../redux/services/api.js"), import("../redux/services/adminApi.js"),
  ]).then(([storeMod, apiMod, adminMod]) => {
    storeMod.store.dispatch(apiMod.api.util.resetApiState());
    storeMod.store.dispatch(adminMod.adminApi.util.resetApiState());
  }).catch(() => {});
}
