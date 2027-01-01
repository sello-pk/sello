// SELLO production SSR/SSG server (Node HTTP; framework-agnostic so it can mount in Express).
// Order of resolution per GET request:
//   1) known <Navigate> alias  -> 301 redirect (SSR redirect handling)
//   2) prerendered static page  -> serve dist-static/<route>.html (SSG)
//   3) hashed client asset       -> serve from dist-hydrate
//   4) everything else           -> SSR render() with per-request store + correct status
// Client bundle (hashed JS+CSS) is injected from the Vite manifest so every page hydrates.
// NOTE: data is fetched via the app's configured API at runtime; in this sandbox that host is
// unreachable, so this file is run against fixtures in the test harness. It is production-shaped.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const HYDRATE = path.join(ROOT, "dist-hydrate");
const STATIC = path.join(ROOT, "dist-static");

// Mirror the static <Navigate replace> redirects declared in AppRouter.jsx.
const REDIRECTS = new Map([
  ["/home", "/"], ["/cars", "/listings"], ["/cars/compare", "/car-compare"],
  ["/used-cars", "/listings"], ["/used-cars/new-satlitite-town-sargodha", "/used-cars/sargodha"],
  ["/petrol-prices", "/fuel-prices"], ["/auction-membership", "/business-membership"],
  ["/terms-condition", "/terms-conditions"], ["/terms-and-conditions", "/terms-conditions"],
]);

const manifest = JSON.parse(fs.readFileSync(path.join(HYDRATE, ".vite/manifest.json"), "utf8"));
const ck = Object.keys(manifest).find((k) => /entry-client/.test(k));
const assetTags = (manifest[ck].css || []).map((c) => `<link rel="stylesheet" href="/${c}">`).join("") +
  `<script type="module" src="/${manifest[ck].file}"></script>`;

const { render, renderDocument } = await import(path.join(ROOT, "dist-server/entry-server.js"));

const MIME = { ".js":"application/javascript", ".css":"text/css", ".svg":"image/svg+xml", ".png":"image/png",
  ".jpg":"image/jpeg", ".webp":"image/webp", ".ico":"image/x-icon", ".json":"application/json", ".woff2":"font/woff2" };

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const [pathname] = req.url.split("?");

      // 1) redirects
      if (REDIRECTS.has(pathname)) {
        const to = REDIRECTS.get(pathname) + (req.url.includes("?") ? "?" + req.url.split("?")[1] : "");
        res.writeHead(301, { location: to }); return res.end();
      }
      // 3) static hashed assets (check early; these are immutable)
      if (pathname.startsWith("/assets/")) {
        const fp = path.join(HYDRATE, pathname);
        if (fp.startsWith(HYDRATE) && fs.existsSync(fp)) {
          res.writeHead(200, { "content-type": MIME[path.extname(fp)] || "application/octet-stream",
            "cache-control": "public, max-age=31536000, immutable" });
          return res.end(fs.readFileSync(fp));
        }
        res.writeHead(404); return res.end();
      }
      // 2) SSG prerendered page
      const staticFile = pathname === "/" ? path.join(STATIC, "index.html") : path.join(STATIC, pathname + ".html");
      if (staticFile.startsWith(STATIC) && fs.existsSync(staticFile)) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate" });
        return res.end(fs.readFileSync(staticFile));
      }
      // 4) SSR dynamic route
      const out = await render(req.url);
      let doc = renderDocument(out);
      doc = doc.replace("</head>", assetTags + "</head>");
      res.writeHead(out.status, { "content-type": "text/html; charset=utf-8", "x-robots-tag": out.head.robots,
        "cache-control": "public, max-age=0, must-revalidate" });
      res.end(doc);
    } catch (e) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("SSR error: " + (e?.stack || e));
    }
  });
}

// When run directly, start on a port (0 = ephemeral) for local verification.
if (import.meta.url === `file://${process.argv[1]}`) {
  const srv = createServer();
  const port = process.env.PORT ? Number(process.env.PORT) : 0;
  srv.listen(port, "127.0.0.1", () => console.log("SSR_PORT=" + srv.address().port));
}
