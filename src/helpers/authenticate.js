const { STATUS_CODE } = require("../constants/statusCode");
const { ROLE } = require("../constants/user");
const { accountFromToken, bearerToken } = require("./session");

// Routes that work without a login (logout only needs the token it ends)
const EMPLOYEE_PUBLIC = [
  "/user/login",
  "/user/logout",
  "/user/forgot-password",
  "/user/reset-password",
  "/user/verify-email",
];
const ADMIN_PUBLIC = [
  "/company/register",
  "/company/search",
  "/country",
  "/user/login",
  "/user/logout",
  "/user/forgot-password",
  "/user/reset-password",
  "/user/verify-email",
];

// Lets a request through only with a live login of one of these roles
const requireLogin = (roles, publicPaths = []) => async (req, res, next) => {
  if (publicPaths.includes(req.path)) return next();
  let account = null;
  try {
    account = await accountFromToken(bearerToken(req));
  } catch (error) {
    // a wrong or expired token; anything else is a real fault
    if (!["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(error.name)) {
      return next(error);
    }
  }
  if (!account || !roles.includes(account.role)) {
    return res.status(STATUS_CODE.UNAUTHORIZED).json({
      status: false,
      message: "Please login to continue",
      data: null,
    });
  }
  req.user = account;
  next();
};

const HR = [ROLE.ADMIN, ROLE.LIGHT_ADMIN];

module.exports.authenticateEmployee = requireLogin([ROLE.EMPLOYEE], EMPLOYEE_PUBLIC);
module.exports.authenticateAdmin = requireLogin(HR, ADMIN_PUBLIC);
// For routes shared by both portals (file upload)
module.exports.authenticateAnyone = requireLogin([...HR, ROLE.EMPLOYEE]);
