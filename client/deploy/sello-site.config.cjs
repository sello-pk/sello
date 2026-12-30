// PM2: the job that keeps the live website up to date. Start it in client/ with: pm2 start deploy/sello-site.config.cjs && pm2 save
// It starts again by itself after a crash. "pm2 startup" (once per server) also starts it after a restart of the server.
module.exports = { apps: [{
  name: "sello-site-refresh",
  cwd: require("node:path").resolve(__dirname, ".."),
  // Started as "node scripts/site-release.js watch". PM2's own way of loading a file would open it without running the job.
  script: process.execPath,
  interpreter: "none",
  args: "scripts/site-release.js watch",
  instances: 1,
  exec_mode: "fork",
  autorestart: true,
  restart_delay: 10_000, // Not a crash loop: ten seconds between two starts.
  time: true,
  env: { NODE_ENV: "production", ...(process.env.SELLO_SITE_DIR && { SELLO_SITE_DIR: process.env.SELLO_SITE_DIR }) },
}] };
