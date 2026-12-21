const aliases = new Set([
  "/terms-condition", "/terms-condition/", "/terms-and-conditions",
  "/terms-and-conditions/", "/terms-conditions/",
]);

export function redirectTermsAliases(req, res, next) {
  if (!["GET", "HEAD"].includes(req.method) || !aliases.has(req.path)) return next();
  const query = req.originalUrl.indexOf("?");
  return res.redirect(301, `/terms-conditions${query < 0 ? "" : req.originalUrl.slice(query)}`);
}
