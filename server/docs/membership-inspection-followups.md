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
