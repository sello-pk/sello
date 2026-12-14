# Split-out follow-up PRs

These changes are intentionally excluded from this feature branch. The patches below restore the excluded proposals when applied to main-compatible files. Extract one fenced patch and use `git apply --ignore-space-change --unidiff-zero` in a separate follow-up branch; do not apply them to this feature branch.

## GuideCards redesign

Review the shared design separately across the eight requested guide pages. Inspection does not use GuideCards.

```diff
diff --git a/client/src/components/common/GuideCards.jsx b/client/src/components/common/GuideCards.jsx
index 45c1a7a..a8c6b5c 100644
--- a/client/src/components/common/GuideCards.jsx
+++ b/client/src/components/common/GuideCards.jsx
@@ -235 +235,10 @@ export default function GuideCards({
-              <div className="relative h-72 w-full overflow-hidden bg-slate-900/5 sm:h-80 lg:h-auto lg:min-h-[360px] lg:w-[480px] lg:flex-shrink-0 lg:self-stretch xl:w-[520px]">
+              <div className="relative aspect-[2/1] w-full overflow-hidden bg-slate-900/5 lg:aspect-auto lg:h-auto lg:min-h-[360px] lg:w-[520px] lg:flex-shrink-0 lg:self-stretch xl:w-[600px]">
+                {/* Blurred fill: keeps the column full-height so the card never shows an empty strip below the image */}
+                <img
+                  src={post.image}
+                  alt=""
+                  aria-hidden="true"
+                  className="absolute inset-0 h-full w-full scale-110 object-cover object-center blur-2xl"
+                  loading="lazy"
+                />
+                <div className="absolute inset-0 bg-slate-950/25" aria-hidden="true" />
@@ -239 +248 @@ export default function GuideCards({
-                  className="absolute inset-0 block h-full w-full object-cover object-center opacity-90"
+                  className="relative block h-full w-full object-contain object-center opacity-90"
```

## Non-dealer auction enforcement default

Main defaults to off. Dealer eligibility is enforced independently in the dealer route guard. DEBUG_AUTH already defaults to false on main; no working production path changes from that setting. Evaluate a stricter non-dealer default separately.

```diff
--- a/server/config/index.js
+++ b/server/config/index.js
@@ -160 +160 @@
-  AUCTION_ACCESS_ENFORCEMENT: process.env.AUCTION_ACCESS_ENFORCEMENT || "off", // off | soft | hard
+  AUCTION_ACCESS_ENFORCEMENT: process.env.AUCTION_ACCESS_ENFORCEMENT || (process.env.NODE_ENV === "production" ? "hard" : "off"), // off | soft | hard
```

## Runtime dependency upgrades

Keep Playwright dev-only additions in this branch. Evaluate runtime upgrades separately. This patch contains only the original SASLprep/semver changes against main.

```diff
--- a/server/package-lock.json
+++ b/server/package-lock.json
@@ -498,9 +498,9 @@
       "license": "MIT"
     },
     "node_modules/@mongodb-js/saslprep": {
-      "version": "1.4.6",
-      "resolved": "https://registry.npmjs.org/@mongodb-js/saslprep/-/saslprep-1.4.6.tgz",
-      "integrity": "sha512-y+x3H1xBZd38n10NZF/rEBlvDOOMQ6LKUTHqr8R9VkJ+mmQOYtJFxIlkkK8fZrtOiL6VixbOBWMbZGBdal3Z1g==",
+      "version": "1.6.5",
+      "resolved": "https://registry.npmjs.org/@mongodb-js/saslprep/-/saslprep-1.6.5.tgz",
+      "integrity": "sha512-MTNAZgvIvwTvtlrO2kvvdbI2NsGwBsEvBgTOSu8QelLlqbILl5xu7HyketKDgbvfsKFVkCTbAbZrWZKEuJlJsw==",
       "license": "MIT",
       "dependencies": {
         "sparse-bitfield": "^3.0.3"
@@ -2258,18 +2258,6 @@
       "integrity": "sha512-6FlzubTLZG3J2a/NVCAleEhjzq5oxgHyaCU9yYXvcLsvoVaHJq/s5xXI6/XXP6tz7R9xAOtHnSO/tXtF3WRTlA==",
       "license": "MIT"
     },
-    "node_modules/jsonwebtoken/node_modules/semver": {
-      "version": "7.7.4",
-      "resolved": "https://registry.npmjs.org/semver/-/semver-7.7.4.tgz",
-      "integrity": "sha512-vFKC2IEtQnVhpT78h1Yp8wzwrf8CM+MzKMHGJZfBtzhZNycRFnXsHk6E5TxIkkMsgNS7mdX3AGB7x2QM2di4lA==",
-      "license": "ISC",
-      "bin": {
-        "semver": "bin/semver.js"
-      },
-      "engines": {
-        "node": ">=10"
-      }
-    },
     "node_modules/jwa": {
       "version": "2.0.1",
       "resolved": "https://registry.npmjs.org/jwa/-/jwa-2.0.1.tgz",
@@ -3167,6 +3155,18 @@
       "deprecated": "Just use Node.js's crypto.timingSafeEqual()",
       "license": "BSD-3-Clause"
     },
+    "node_modules/semver": {
+      "version": "7.8.6",
+      "resolved": "https://registry.npmjs.org/semver/-/semver-7.8.6.tgz",
+      "integrity": "sha512-9lpSSU4Mly3mrtruwLs1eLK6+gzbzqeBFwRNjIjE+9LuDpWdYctrQlQ3ej1Ilgi7gknpsTRnPoLP8DpCHqHIJw==",
+      "license": "ISC",
+      "bin": {
+        "semver": "bin/semver.js"
+      },
+      "engines": {
+        "node": ">=10"
+      }
+    },
     "node_modules/send": {
       "version": "0.19.2",
       "resolved": "https://registry.npmjs.org/send/-/send-0.19.2.tgz",
```
