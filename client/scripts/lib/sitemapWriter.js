import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rename, writeFile, rm } from "node:fs/promises";
import path from "node:path";

export async function createSitemapWriter(outputDir, { siteUrl, maxUrls = 50000 } = {}) {
  if (!Number.isSafeInteger(maxUrls) || maxUrls < 1 || maxUrls > 50000) throw new Error("Sitemap URL limit must be 1–50000.");
  const root = path.resolve(outputDir); await mkdir(root, { recursive: true });
  const scratch = await mkdtemp(path.join(root, ".sello-sitemap-"));
  const files = []; let stream, count = 0, total = 0, failure;
  const write = async text => {
    if (failure) throw failure;
    if (!stream.write(text)) await new Promise((resolve, reject) => {
      const clean = () => { stream.off("drain", done); stream.off("error", failed); };
      const done = () => { clean(); resolve(); }; const failed = error => { clean(); reject(error); };
      stream.once("drain", done); stream.once("error", failed);
    });
  };
  const end = async () => {
    if (!stream) return;
    await write("\n</urlset>\n");
    await new Promise((resolve, reject) => { stream.once("error", reject); stream.end(resolve); });
    stream = null;
  };
  const clean = async () => {
    if (!scratch.startsWith(root + path.sep) || !path.basename(scratch).startsWith(".sello-sitemap-")) throw new Error("Unsafe sitemap temporary path.");
    await rm(scratch, { recursive: true, force: true });
  };
  return {
    async add(block) {
      if (!stream || count === maxUrls) {
        await end(); count = 0;
        const file = path.join(scratch, `part-${files.length + 1}.xml`); files.push(file);
        stream = createWriteStream(file); stream.on("error", error => { failure = error; });
        await write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n');
      }
      await write(block + "\n"); count++; total++;
    },
    async finish() {
      if (!stream) {
        const file = path.join(scratch, "part-1.xml"); files.push(file);
        await writeFile(file, '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>');
      }
      await end();
      if (files.length === 1) await rename(files[0], path.join(root, "sitemap.xml"));
      else {
        const entries = [];
        for (let n = 0; n < files.length; n++) {
          const name = `sitemap-${n + 1}.xml`; await rename(files[n], path.join(root, name));
          entries.push(`<sitemap><loc>${new URL(name, siteUrl + "/").href}</loc></sitemap>`);
        }
        const index = path.join(scratch, "index.xml");
        await writeFile(index, '<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+entries.join("")+"</sitemapindex>");
        await rename(index, path.join(root, "sitemap.xml"));
      }
      await clean(); return { total, files: files.length };
    },
    async abort() { if (stream) { stream.destroy(); stream = null; } await clean(); },
  };
}
