// SSG prerender: render stable, non-per-listing routes to static HTML at build time.
// Output: dist-static/<route>.html, each with injected hashed client bundle so it hydrates.
// Data is fixtured (no DB); stable pages are mostly static content anyway.
import fs from "node:fs";
import path from "node:path";

const noop = () => {};
globalThis.localStorage = { getItem:()=>null, setItem:noop, removeItem:noop, clear:noop, key:()=>null, length:0 };
globalThis.sessionStorage = globalThis.localStorage;
const J = (b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{"content-type":"application/json"}});
globalThis.fetch = async (i)=>{ const u=String(i?.url||i||""); if(/\/users\/me\b/.test(u)) return J({success:false},401);
  if(/\/cars\/filter|\/cars\?/.test(u)) return J({success:true,data:{cars:[],total:0}});
  if(/\/listing-feedback\/.*\/reviews/.test(u)) return new Response(JSON.stringify({success:true,data:[],own:null,hasMore:false}),{status:200,headers:{"content-type":"application/json"}});
  return J({success:true,data:[]}); };

const { render, renderDocument } = await import("./dist-server/entry-server.js?v=" + Date.now());
const man = JSON.parse(fs.readFileSync("dist-hydrate/.vite/manifest.json","utf8"));
const ck = Object.keys(man).find(k=>/entry-client/.test(k));
const assetTags = (man[ck].css||[]).map(c=>`<link rel="stylesheet" href="/${c}">`).join("") + `<script type="module" src="/${man[ck].file}"></script>`;

// Stable routes suitable for SSG (no per-listing data). Dynamic vehicle/category/city stay SSR-at-request.
// Stable content routes. (Redirect aliases like /petrol-prices are handled by the server, not SSG.)
const ROUTES = [
  "/", "/become-a-dealer", "/business-membership", "/car-loan-calculator", "/car-insurance",
  "/fuel-prices", "/vehicle-verification", "/driving-licence", "/car-estimator",
  "/view-all-brands", "/car-compare",
];

fs.mkdirSync("dist-static", { recursive: true });
let ok=0, skip=0; const rows=[];
for (const route of ROUTES) {
  try {
    const out = await render(route);
    if (out.status !== 200) { rows.push(`SKIP ${route} (status ${out.status})`); skip++; continue; }
    // Do not SSG a page whose SSR <title> is the not-found fallback: its per-route SEO
    // isn't wired into getRouteSeo yet (set client-side only). Prerendering it would ship
    // a wrong title. Flag for the getRouteSeo fix instead.
    if (/Page Not Found/i.test(out.head.title)) { rows.push(`SKIP ${route}  (SEO title missing in getRouteSeo -> FIX REQUIRED)`); skip++; continue; }
    let doc = renderDocument(out);
    doc = doc.replace("</head>", assetTags + "</head>");
    const file = route === "/" ? "dist-static/index.html" : `dist-static${route}.html`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, doc);
    const bytes = Buffer.byteLength(doc);
    const title = (doc.match(/<title>([^<]*)<\/title>/)||[])[1] || "";
    const hasH1 = /<h1/i.test(out.bodyHtml||"");
    rows.push(`OK   ${route.padEnd(22)} ${String(bytes).padStart(7)}B  h1=${hasH1?"y":"n"}  title="${title.slice(0,50)}"`);
    ok++;
  } catch (e) { rows.push(`FAIL ${route}  ${e?.message||e}`); skip++; }
}
console.log(rows.join("\n"));
console.log(`\nSSG prerendered ${ok} stable routes to dist-static/ (${skip} skipped).`);
