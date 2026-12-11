//import { STATUS_CODE } from "../constants/statusCode.js";

const { STATUS_CODE } = require("../constants/statusCode");
const {
  userRepos,
  userSessionRepos,
  employeeRepos,
} = require("../repository/base");
const AppError = require("../utils/appError");
const { verifyToken } = require("./jwt");
const { isLightAdminAllowed } = require("./lightAdminPolicy");

// create a middleware to authenticate user and also whitelist routes like
module.exports.authenticateEmployee = async (req, res, next) => {
  try {
    const { path } = req;
    console.log({ employee: path });
    const whitelist = [
      "/user/login",
      "/user/forgot-password",
      "/user/reset-password",
      "/user/verify-email",
    ];
    if (whitelist.includes(path)) {
      next();
    } else {
      if (!req.header("authorization"))
        return res.status(STATUS_CODE.UNAUTHORIZED).json({
          status: false,
          message: "Token not found",
          data: null,
        });
      const token = req.header("authorization").split("Bearer ");
      const decoded = verifyToken(token[1]).sub;

      // token must belong to a live (not logged-out) session of this employee
      const session = await userSessionRepos.findOne({
        where: { token: token[1], employee_id: decoded?.id },
      });
      if (!session) {
        return res.status(STATUS_CODE.UNAUTHORIZED).json({
          status: false,
          message: "Session not found or expired",
          data: null,
        });
      }

      req.user = decoded;
      const user = await employeeRepos.findOne({
        where: {
          email: req.user?.email,
          company_id: req.user?.company_id,
          id: req.user?.id,
          role: "employee",
        },
      });
      if (!user) {
        return res.status(STATUS_CODE.UNAUTHORIZED).json({
          message: "invalid token or user not found",
          status: false,
          data: null,
        });
      }
      req.user = user;
      next();
    }
  } catch (error) {
    return res.status(STATUS_CODE.UNAUTHORIZED).json({
      status: false,
      message: error.message || "Error",
      data: null,
    });
  }
};

module.exports.authenticateAdmin = async (req, res, next) => {
  try {
    const { path } = req;
    console.log({ admin: path });
    const whitelist = [
      "/company/register",
      "/company/search",
      "/country",
      "/user/login",
      "/user/forgot-password",
      "/user/reset-password",
      "/user/verify-email",
      // logout only deletes the session matching the presented token, so it
      // must work for employees too (the frontend calls it for both roles)
      "/user/logout",
    ];
    if (whitelist.includes(path)) {
      next();
    } else {
      if (!req.header("authorization"))
        return res.status(STATUS_CODE.UNAUTHORIZED).json({
          status: false,
          message: "Token not found",
          data: null,
        });

      const token = req.header("authorization").split("Bearer ");

      // verify token

      const userToken = await userSessionRepos.findOne({
        where: {
          token: token[1],
        },
      });

      if (!userToken) {
        return next(
          new AppError(
            "Session not found or expired",
            STATUS_CODE.UNAUTHORIZED
          )
        );
      }

      req.user = verifyToken(userToken.token).sub;
      const user = await userRepos.findOne({
        where: {
          email: req.user.email,
          company_id: req.user.company_id,
        },
      });

      if (!user) {
        return next(
          new AppError(
            "invalid token or user not found",
            STATUS_CODE.UNAUTHORIZED
          )
        );
      }

      // light admins only manage employees and leave
      if (user.role === "light_admin" && !isLightAdminAllowed(req.method, path)) {
        return next(
          new AppError(
            "You do not have permission to perform this action",
            STATUS_CODE.FORBIDDEN
          )
        );
      }

      req.user = user;
      next();
    }
  } catch (error) {
    return next(new AppError("token is invalid", STATUS_CODE.UNAUTHORIZED));
  }
};

// Accepts a live session of any role (admin, light_admin or employee).
// Used for endpoints shared by both portals, e.g. file upload.
module.exports.authenticateAnyUser = async (req, res, next) => {
  try {
    const token = (req.header("authorization") || "").split("Bearer ")[1];
    if (!token) {
      return next(new AppError("Token not found", STATUS_CODE.UNAUTHORIZED));
    }
    const decoded = verifyToken(token).sub;
    const session = await userSessionRepos.findOne({ where: { token } });
    if (!session) {
      return next(
        new AppError("Session not found or expired", STATUS_CODE.UNAUTHORIZED)
      );
    }

    const user =
      decoded?.role === "employee"
        ? await employeeRepos.findOne({
            where: {
              id: decoded.id,
              email: decoded.email,
              company_id: decoded.company_id,
              role: "employee",
            },
          })
        : await userRepos.findOne({
            where: { email: decoded?.email, company_id: decoded?.company_id },
          });
    if (!user) {
      return next(
        new AppError("invalid token or user not found", STATUS_CODE.UNAUTHORIZED)
      );
    }
    req.user = user;
    next();
  } catch (error) {
    return next(new AppError("token is invalid", STATUS_CODE.UNAUTHORIZED));
  }
};
