/**
 * Puts a finished build live, goes back to an earlier one, and keeps the vehicle pages of the live site up to date.
 *
 *   node scripts/site-release.js publish    checks dist and makes it the live site
 *   node scripts/site-release.js rollback   makes the release before this one live again
 *   node scripts/site-release.js rollback code   makes the last release with an earlier source live again, also after many nightly builds
 *   node scripts/site-release.js refresh    makes the list, city, vehicle and blog pages whose data changed, and the sitemap
 *   node scripts/site-release.js nightly    makes a complete new build of the same source and publishes it
 *   node scripts/site-release.js watch      refreshes every 5 minutes, and once a night after 3 am in Pakistan runs the nightly build
 *   node scripts/site-release.js status     shows the live release and the last refresh. Ends with an error when the last good refresh is older than 30 minutes
 *
 * SELLO_SITE_DIR is the folder of the live site. The web server reads SELLO_SITE_DIR/current, which is a link to one complete release.
 * A build or a check that fails changes nothing: the link still points to the last good release.
 * The API reads refresh-status.json every minute and tells the Admin team when the refresh or the nightly build has a problem.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { API_BASE_URL, CLIENT_ROOT, SITE_URL, fetchJson } from "./lib/api.js";

const SITE = path.resolve(process.env.SELLO_SITE_DIR || "/var/www/sello");
const DIST = path.join(CLIENT_ROOT, "dist"), RELEASES = path.join(SITE, "releases"), CURRENT = path.join(SITE, "current");
const STATUS = path.join(SITE, "refresh-status.json"), LOCK = path.join(SITE, "release.lock");
const KEEP = 3, MINUTE = 60_000;
const say = (...words) => console.log(`[site] ${new Date().toISOString()}`, ...words);
const readJson = (file, other = null) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return other; } };
const live = () => { try { return fs.realpathSync(CURRENT); } catch { return ""; } };
const releases = () => fs.existsSync(RELEASES) ? fs.readdirSync(RELEASES).filter((name) => fs.existsSync(path.join(RELEASES, name, "release.json"))).sort() : [];

/** A short code of the website source. The refresh works only with the source that made the live release. */
function sourceCode() {
  const hash = createHash("sha1");
  const add = (folder) => { for (const row of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { const file = path.join(folder, row.name); if (row.isDirectory()) add(file); else hash.update(row.name).update(fs.readFileSync(file)); } };
  add(path.join(CLIENT_ROOT, "src")); add(path.join(CLIENT_ROOT, "scripts"));
  for (const name of ["index.html", "package-lock.json", "vite.config.js"]) if (fs.existsSync(path.join(CLIENT_ROOT, name))) hash.update(name).update(fs.readFileSync(path.join(CLIENT_ROOT, name)));
  return hash.digest("hex");
}

/** Which start of a process this is. After a restart of the computer another program can get the same process number. */
function processRun(id) {
  try {
    const stat = fs.readFileSync(`/proc/${id}/stat`, "utf8");
    return `${fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()}-${stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]}`;
  } catch { return ""; }
}

/** True only when the job that made the lock is still working. */
function lockIsUsed() {
  const lock = readJson(LOCK);
  if (!lock?.id) return fs.existsSync(LOCK) && Date.now() - fs.statSync(LOCK).mtimeMs < 10_000; // Not completely written yet.
  try { process.kill(lock.id, 0); } catch (error) { if (error.code !== "EPERM") return false; }
  // A computer without /proc cannot tell two starts apart. There a lock counts for two hours, which is longer than any job.
  return lock.run ? lock.run === processRun(lock.id) : Date.now() - lock.at < 120 * MINUTE;
}

/** One job at a time. A lock that a stopped process or a restart left behind is removed. */
async function alone(work) {
  fs.mkdirSync(SITE, { recursive: true });
  const busy = () => new Error(`Another job is running (process ${readJson(LOCK)?.id || "unknown"}). Try again when it is finished.`);
  if (fs.existsSync(LOCK)) {
    if (lockIsUsed()) throw busy();
    say("an old lock of a stopped job was removed");
    fs.rmSync(LOCK, { force: true });
  }
  try { fs.writeFileSync(LOCK, JSON.stringify({ id: process.pid, run: processRun(process.pid), at: Date.now() }), { flag: "wx" }); }
  catch (error) { throw error.code === "EEXIST" ? busy() : error; }
  try { return await work(); } finally { fs.rmSync(LOCK, { force: true }); }
}

/** Adds to refresh-status.json in one step, so the API never reads half a file. */
function note(values) {
  fs.mkdirSync(SITE, { recursive: true });
  fs.writeFileSync(`${STATUS}.next`, JSON.stringify({ ...readJson(STATUS, {}), ...values }));
  fs.renameSync(`${STATUS}.next`, STATUS);
}

/** The link moves to the new release in one step. */
function point(name) {
  const next = `${CURRENT}.next`;
  fs.rmSync(next, { force: true });
  fs.symlinkSync(path.join("releases", name), next, "dir");
  fs.renameSync(next, CURRENT);
}

const find = (html, pattern) => (html.match(pattern) || [])[1] || "";
/** Every check has to pass before a build can be live. Returns the problems. */
export async function checkBuild(root, before = "") {
  const problems = [], file = (name) => path.join(root, name), read = (name) => fs.readFileSync(file(name), "utf8");
  for (const name of ["index.html", "app-shell.html", "404.html", "robots.txt", "sitemap.xml", "prepared-pages.json"]) if (!fs.existsSync(file(name)) || !fs.statSync(file(name)).size) problems.push(`${name} is missing`);
  if (problems.length) return problems;
  const assets = (html) => [...html.matchAll(/(?:src|href)="\/(assets\/[^"?#]+)"/g)].map((row) => row[1]);
  for (const name of new Set([...assets(read("index.html")), ...assets(read("app-shell.html"))])) if (!fs.existsSync(file(name))) problems.push(`${name} is missing`);
  const pages = Object.keys(readJson(file("prepared-pages.json"), {})), vehicles = pages.filter((address) => /^\/cars\/.+-[a-f0-9]{24}$/i.test(address));
  const seen = new Map();
  for (const address of pages) {
    const name = `${address.slice(1)}/index.html`;
    if (!fs.existsSync(file(name))) { problems.push(`${address} has no page`); continue; }
    const html = read(name), canonical = find(html, /<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]*)"/) || find(html, /<link\b[^>]*\bhref="([^"]*)"[^>]*\brel="canonical"/);
    if (canonical !== `${SITE_URL}${address}`) problems.push(`${address} names ${canonical || "nothing"} as its address`);
    if (seen.has(canonical)) problems.push(`${address} and ${seen.get(canonical)} have the same address`); else seen.set(canonical, address);
    if (/<div id="root">\s*<\/div>/.test(html) || !/<h1[\s>]/.test(html)) problems.push(`${address} has no content`);
  }
  for (const [address] of [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((row) => [row[1]])) if (address !== `${SITE_URL}/` && address.replace(/\?.*$/, "").endsWith("/")) problems.push(`The sitemap has a slash at the end of ${address}`);
  const { total } = (await fetchJson(`${API_BASE_URL}/cars/pages?limit=1`, { retries: 2, timeoutMs: 30_000 })).data;
  if (Math.abs(total - vehicles.length) > Math.max(3, total * 0.02)) problems.push(`The build has ${vehicles.length} vehicle pages, the API has ${total} vehicles`);
  const old = before ? Object.keys(readJson(path.join(before, "prepared-pages.json"), {})).length : 0;
  if (old >= 10 && pages.length < old * 0.8) problems.push(`The build has ${pages.length} prepared pages, the live site has ${old}`);
  return problems;
}

const sourceOf = (name) => readJson(path.join(RELEASES, name, "release.json"), {}).source;
/** The last release before this one that was made from other source code. */
const earlierCode = (name) => releases().filter((row) => row < name && sourceOf(row) !== sourceOf(name)).pop();

export async function publish() {
  return alone(async () => {
    const before = live(), problems = await checkBuild(DIST, before);
    if (problems.length) throw new Error(`The build is not live. The site did not change.\n- ${problems.slice(0, 20).join("\n- ")}${problems.length > 20 ? `\n- and ${problems.length - 20} more` : ""}`);
    const name = new Date().toISOString().replace(/\D/g, "").slice(0, 17), target = path.join(RELEASES, name), draft = path.join(RELEASES, `.${name}`);
    fs.mkdirSync(RELEASES, { recursive: true });
    // A publish that was cut off leaves its unfinished copy behind.
    for (const row of fs.readdirSync(RELEASES)) if (row.startsWith(".")) fs.rmSync(path.join(RELEASES, row), { recursive: true, force: true });
    fs.cpSync(DIST, draft, { recursive: true });
    const own = fs.readdirSync(path.join(draft, "assets"));
    // A visitor who opened the site before the change still needs the old files for a while.
    if (before) for (const asset of readJson(path.join(before, "release.json"), {}).assets || []) {
      const from = path.join(before, "assets", asset), to = path.join(draft, "assets", asset);
      if (!fs.existsSync(to) && fs.existsSync(from)) fs.cpSync(from, to, { recursive: true });
    }
    fs.writeFileSync(path.join(draft, "release.json"), JSON.stringify({ name, source: sourceCode(), assets: own }));
    fs.renameSync(draft, target);
    point(name);
    // The last release with an earlier source is always kept. Without it, some nightly builds would remove the way back from an update.
    const others = releases().filter((row) => row !== name), keep = new Set([...others.slice(-(KEEP - 1)), earlierCode(name)]);
    for (const old of others) if (!keep.has(old)) fs.rmSync(path.join(RELEASES, old), { recursive: true, force: true });
    note({ published: new Date().toISOString(), nightlyFailed: "", nightlyError: "" });
    say(`release ${name} is live`);
    return name;
  });
}

export async function rollback(to = "") {
  if (to && to !== "code") throw new Error('Use "rollback" or "rollback code".');
  return alone(async () => {
    const now = path.basename(live()), earlier = to ? earlierCode(now) : releases().filter((name) => name < now).pop();
    if (!earlier) throw new Error(to ? "There is no release with an earlier source." : "There is no earlier release.");
    point(earlier); say(`release ${earlier} is live again, instead of ${now}`);
    return earlier;
  });
}

export async function refresh() {
  try {
    const result = await alone(async () => {
      const root = live();
      if (!root) throw new Error("There is no live release yet. Publish a build first.");
      if (readJson(path.join(root, "release.json"), {}).source !== sourceCode()) throw new Error("The website source is not the one of the live release. Build and publish first.");
      const { refreshPages } = await import("./render-static-html.js");
      const done = await refreshPages(root);
      const sitemap = spawnSync(process.execPath, [path.join(CLIENT_ROOT, "scripts", "generate-sitemap.js")], { env: { ...process.env, SELLO_SITEMAP_OUTPUT_DIR: root }, encoding: "utf8" });
      if (sitemap.status !== 0) throw new Error(`The sitemap was not made: ${String(sitemap.stderr).slice(-300)}`);
      return done;
    });
    const { lastGood, published, failures } = readJson(STATUS, {}), before = lastGood || published, now = new Date().toISOString();
    note({ lastGood: now, changed: result.changed.length, removed: result.removed.length, vehicles: result.vehicles, failures: 0, error: "", ...((failures || Date.now() - Date.parse(before) > 30 * MINUTE) && { outage: before || "", outageEnded: now }) });
    say(`refresh: ${result.changed.length} page(s) made, ${result.removed.length} removed, ${result.vehicles} vehicles`);
    return result;
  } catch (error) {
    note({ failures: (readJson(STATUS, {}).failures || 0) + 1, lastFailure: new Date().toISOString(), error: error.message });
    throw error;
  }
}

/** The nightly build is due when the live release is older than the last 3 am in Pakistan (10 pm UTC). A night that was missed is made up for later. */
export function nightlyDue(now = Date.now()) {
  const root = live(), name = path.basename(root);
  // After a rollback the older release stays until a person publishes. New source also waits for a person.
  if (!root || name !== releases().pop() || readJson(path.join(root, "release.json"), {}).source !== sourceCode()) return false;
  const night = new Date(now); night.setUTCHours(22, 0, 0, 0);
  if (+night > now) night.setUTCDate(night.getUTCDate() - 1);
  const made = Date.parse(name.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d).*/, "$1-$2-$3T$4:$5:$6Z"));
  return made < +night && now - Date.parse(readJson(STATUS, {}).nightlyTried || 0) > 180 * MINUTE;
}

export async function nightly() {
  const tried = new Date().toISOString();
  note({ nightlyTried: tried });
  try {
    const { status } = spawnSync("npm run build", { cwd: CLIENT_ROOT, shell: true, stdio: "inherit", timeout: 45 * MINUTE });
    if (status !== 0) throw new Error("The nightly build stopped with an error. See the log of the refresh job.");
    const name = await publish();
    note({ nightlyGood: new Date().toISOString(), nightlyFailed: "", nightlyError: "" });
    return name;
  } catch (error) {
    note({ nightlyFailed: tried, nightlyError: error.message });
    throw error;
  }
}

async function watch() {
  // Each turn is its own process, so a new build is always read again. A crash or a job that hangs stops only this turn.
  const turn = (job, minutes) => spawnSync(process.execPath, [process.argv[1], job], { stdio: "inherit", timeout: minutes * MINUTE, killSignal: "SIGKILL" }).status === 0;
  for (;;) {
    if (nightlyDue() && !turn("nightly", 60)) say("the nightly build failed. The live site stays as it was. The next try is in 3 hours");
    if (!turn("refresh", 20)) say("the refresh failed. The live pages stay as they were. The next try is in 5 minutes");
    await new Promise((resolve) => setTimeout(resolve, 5 * MINUTE));
  }
}

function showStatus() {
  const { lastGood, failures = 0, error, vehicles, nightlyGood, nightlyError } = readJson(STATUS, {}), late = !lastGood || Date.now() - Date.parse(lastGood) > 30 * MINUTE;
  console.log(JSON.stringify({ live: path.basename(live()) || "none", releases: releases(), earlierCode: earlierCode(path.basename(live())) || "none", lastGood: lastGood || "never", vehicles, failures, error: error || "none", nightlyGood: nightlyGood || "never", nightlyError: nightlyError || "none", ok: !late }, null, 2));
  if (late) process.exitCode = 1;
}

if (process.argv[1] && path.basename(process.argv[1]) === "site-release.js") {
  const jobs = { publish, rollback, refresh, nightly, watch, status: showStatus }, job = jobs[process.argv[2]];
  if (!job) { console.error(`Use one of: ${Object.keys(jobs).join(", ")}`); process.exit(1); }
  Promise.resolve(job(process.argv[3])).then(() => process.exit()).catch((error) => { console.error(`[site] ${error.message}`); process.exit(1); });
}
