# Split-out follow-up PRs

These changes are intentionally excluded from this feature branch. The patches below restore the excluded proposals when applied to main-compatible files.

## GuideCards redesign

Review the shared design separately across all eight existing consumers. Inspection does not use GuideCards.

```diff
diff --git a/client/src/components/common/GuideCards.jsx b/client/src/components/common/GuideCards.jsx
index 45c1a7a..a8c6b5c 100644
--- a/client/src/components/common/GuideCards.jsx
+++ b/client/src/components/common/GuideCards.jsx
@@ -232,11 +232,20 @@ export default function GuideCards({
               </div>
 
               {/* Image area */}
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
                 <img
                   src={post.image}
                   alt={post.imageAlt || post.title}
-                  className="absolute inset-0 block h-full w-full object-cover object-center opacity-90"
+                  className="relative block h-full w-full object-contain object-center opacity-90"
                   loading="lazy"
                 />
                 {post.category && <div className="absolute top-5 left-5">
```

## Non-dealer auction enforcement default

Main defaults to off. Dealer eligibility is enforced independently in the dealer route guard. DEBUG_AUTH already defaults to false on main, so that setting has no behavioral delta.

```diff
diff --git a/server/config/index.js b/server/config/index.js
index 3c146fb..328e2e3 100644
--- a/server/config/index.js
+++ b/server/config/index.js
@@ -157,7 +157,7 @@ export const FEATURE_CONFIG = {
   ENABLE_EMAIL_NOTIFICATIONS: process.env.ENABLE_EMAIL_NOTIFICATIONS === "true",
   ENABLE_IMAGE_QUALITY_VALIDATION:
     process.env.ENABLE_IMAGE_QUALITY_VALIDATION === "true",
-  AUCTION_ACCESS_ENFORCEMENT: process.env.AUCTION_ACCESS_ENFORCEMENT || "off", // off | soft | hard
+  AUCTION_ACCESS_ENFORCEMENT: process.env.AUCTION_ACCESS_ENFORCEMENT || (process.env.NODE_ENV === "production" ? "hard" : "off"), // off | soft | hard
   AUCTION_ACCESS_GRACE_DAYS: parseInt(process.env.AUCTION_ACCESS_GRACE_DAYS || "14"),
 };
 
```

## Runtime dependency upgrades

Keep Playwright dev-only additions in this branch. Evaluate runtime upgrades separately.

```diff
--- a/server/package-lock.json
+++ b/server/package-lock.json
@@ -501,9 +501,9 @@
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
@@ -2261,18 +2261,6 @@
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
@@ -3199,6 +3187,18 @@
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
@@ -3494,6 +3494,15 @@
         "node": ">=10.0.0"
       }
     },
+    "node_modules/string_decoder": {
+      "version": "1.3.0",
+      "resolved": "https://registry.npmjs.org/string_decoder/-/string_decoder-1.3.0.tgz",
+      "integrity": "sha512-hkRX8U1WjJFd8LsDJ2yQ/wWWxaopEsABU1XfkM8A+j0+85JAGppt16cr1Whg6KIbb4okU6Mql6BOj+uup/wKeA==",
+      "license": "MIT",
+      "dependencies": {
+        "safe-buffer": "~5.2.0"
+      }
+    },
     "node_modules/string-width": {
       "version": "4.2.3",
       "resolved": "https://registry.npmjs.org/string-width/-/string-width-4.2.3.tgz",
@@ -3521,15 +3530,6 @@
       },
       "engines": {
         "node": ">=8"
-      }
-    },
-    "node_modules/string_decoder": {
-      "version": "1.3.0",
-      "resolved": "https://registry.npmjs.org/string_decoder/-/string_decoder-1.3.0.tgz",
-      "integrity": "sha512-hkRX8U1WjJFd8LsDJ2yQ/wWWxaopEsABU1XfkM8A+j0+85JAGppt16cr1Whg6KIbb4okU6Mql6BOj+uup/wKeA==",
-      "license": "MIT",
-      "dependencies": {
-        "safe-buffer": "~5.2.0"
       }
     },
     "node_modules/strip-ansi": {
```
