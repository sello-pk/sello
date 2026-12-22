import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

test("Admin gap report never renders a previous cursor as the current page and locks controls during refetch", async () => {
  const { build } = await import("../../client/node_modules/esbuild/lib/main.js");
  const root = fileURLToPath(new URL("../../client/", import.meta.url));
  const page = { scanned: 10, missing: [], next: "next-cursor", backfillAllowed: true };
  for (const [state, expected] of [
    [{ data: page, currentData: undefined, isFetching: true }, "loading"],
    [{ data: page, currentData: page, isFetching: false }, "ready"],
    [{ data: page, currentData: page, isFetching: true }, "refetch"],
  ]) {
    const compiled = await build({ stdin: { resolveDir: root, contents: `import React from "react"; import {renderToStaticMarkup} from "react-dom/server"; import Report from "./src/pages/admin/InspectionProviderGaps.jsx"; export const html=renderToStaticMarkup(React.createElement(Report));` },
      bundle: true, write: false, platform: "node", format: "esm", jsx: "automatic",
      banner: { js: `import {createRequire} from "node:module"; const require=createRequire(${JSON.stringify(root + "package.json")});` },
      plugins: [{ name: "query-state-boundary", setup(builder) {
        builder.onResolve({ filter: /redux\/services\/inspectionApi$/ }, () => ({ path: "query", namespace: "fixture" }));
        builder.onResolve({ filter: /inspectionStyles$/ }, () => ({ path: "styles", namespace: "fixture" }));
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path === "styles" ? "export const inspectionSecondary='button';" :
          `export const inspectionApi={useInspectionProviderGapsQuery:()=>(${JSON.stringify(state)}),useBackfillInspectionProvidersMutation:()=>[()=>{}, {isLoading:false}]};` }));
      } }],
    });
    const { html } = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`);
    if (expected === "loading") {
      assert.ok(html.includes("Loading read-only gap report")); assert.ok(!html.includes("dealer accounts scanned")); assert.ok(!html.includes("Next report page"));
    } else {
      assert.ok(html.includes("dealer accounts scanned")); assert.ok(html.includes("Next report page"));
      const next = html.match(/<button[^>]*>Next report page<\/button>/)?.[0];
      assert.equal(next.includes("disabled"), expected === "refetch");
    }
  }
});
