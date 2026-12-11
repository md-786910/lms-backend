const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const { ENV_VARIABLE } = require("../constants/env");

const jwtExpiry = ENV_VARIABLE.JWT_EXPIRATION || 60; // Default to 60 minutes if not set

const generateToken = (user, expiration = "7d") => {
  return jwt.sign(
    {
      sub: user,
    },
    ENV_VARIABLE.JWT_SECRET,
    {
      expiresIn: expiration,
    }
  );
};

// Session (login) tokens only. Purpose-bound tokens (password reset, invite)
// are rejected here so an emailed link can never be used as a login session.
const verifyToken = (token) => {
  const decoded = jwt.verify(token, ENV_VARIABLE.JWT_SECRET, {
    algorithms: ["HS256"],
  });
  if (decoded.purpose) {
    throw new jwt.JsonWebTokenError("invalid token type");
  }
  return decoded;
};

const TOKEN_PURPOSE = Object.freeze({
  PASSWORD_RESET: "password_reset",
  EMPLOYEE_INVITE: "employee_invite",
});

// Short fingerprint of the current password hash. Any password change alters
// the hash, which makes every action token issued before it unusable.
const passwordFingerprint = (passwordHash) =>
  crypto
    .createHash("sha256")
    .update(String(passwordHash || ""))
    .digest("hex")
    .slice(0, 16);

const generateActionToken = (user, purpose, passwordHash, expiration) => {
  return jwt.sign(
    { sub: user, purpose, pwv: passwordFingerprint(passwordHash) },
    ENV_VARIABLE.JWT_SECRET,
    { expiresIn: expiration }
  );
};

// Returns the decoded token if it has the expected purpose; throws otherwise.
const verifyActionToken = (token, purpose) => {
  const decoded = jwt.verify(token, ENV_VARIABLE.JWT_SECRET, {
    algorithms: ["HS256"],
  });
  if (decoded.purpose !== purpose) {
    throw new jwt.JsonWebTokenError("invalid token type");
  }
  return decoded;
};

const isActionTokenCurrent = (decoded, currentPasswordHash) =>
  decoded.pwv === passwordFingerprint(currentPasswordHash);

const addMinutesToCurrentTime = (minutes) => {
  return new Date(new Date().getTime() + minutes * 60000);
};

const hashPassword = (password) => {
  return bcrypt.hash(password, 10);
};

const verifyHashPassword = (password, hashPassword) => {
  if (!password || !hashPassword) {
    throw new Error("Password or hashed password is missing");
  }
  return bcrypt.compare(password, hashPassword);
};

// const compileTemplateToHtml = (templatePath, data) => {
//   const templateHtml = readFileSync(templatePath, { encoding: "utf-8" });
//   const compiledTemplate = compile(templateHtml);
//   const outputHtml = compiledTemplate(data);
//   return outputHtml;
// };
const generateOTP = (length) => {
  let digits = "0123456789",
    OTP = "";
  for (let i = 0; i < length; i++) {
    OTP += digits[Math.floor(Math.random() * 10)];
  }
  return OTP;
};

module.exports = {
  generateToken,
  verifyToken,
  TOKEN_PURPOSE,
  generateActionToken,
  verifyActionToken,
  isActionTokenCurrent,
  addMinutesToCurrentTime,
  // compileTemplateToHtml,
  generateOTP,
  hashPassword,
  verifyHashPassword,
};
