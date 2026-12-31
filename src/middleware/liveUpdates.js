const { emitToCompany } = require("../config/initsocket");

// Requests that change nothing anyone else can see
const QUIET = [/\/user\/logout$/, /\/dashboard\/send-report$/];

/**
 * After every successful change, tells the open screens of that company to reload.
 * The message carries no data: each screen asks the API again, with its own permissions.
 * Use it after authentication, which sets req.user.
 */
module.exports.liveUpdates = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  res.on("finish", () => {
    const companyId = req.user?.company_id;
    const path = req.originalUrl.split("?")[0].replace(/\/+$/, "");
    if (!companyId || res.statusCode >= 400 || QUIET.some((re) => re.test(path))) return;
    try {
      emitToCompany(companyId, "data:changed", {});
    } catch (error) {
      console.error("Could not send the live update:", error.message);
    }
  });
  next();
};
