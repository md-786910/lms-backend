// Minimal in-memory fixed-window rate limiter (single server process).
// Used on unauthenticated auth endpoints to slow down password guessing and
// email flooding. Counters reset when the process restarts.
const { STATUS_CODE } = require("../constants/statusCode");

const TOO_MANY = STATUS_CODE.TOO_MANY_REQUESTS || 429;

const rateLimit = ({ windowMs, max, keyFn, message }) => {
  const hits = new Map(); // key -> { count, resetAt }

  // drop expired entries so the map cannot grow without bound
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }, windowMs).unref();

  return (req, res, next) => {
    const key = keyFn(req);
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(TOO_MANY).json({ status: false, message, data: null });
    }
    next();
  };
};

const ip = (req) => req.ip || req.socket?.remoteAddress || "unknown";
const email = (req) => String(req.body?.email || "").trim().toLowerCase();
const FIFTEEN_MIN = 15 * 60 * 1000;
const MSG = "Too many attempts. Please try again in a few minutes.";

module.exports = {
  // Keyed per account + IP only: a whole office often shares one NAT IP,
  // so a plain per-IP cap would block legitimate colleagues.
  loginLimiter: rateLimit({
    windowMs: FIFTEEN_MIN,
    max: 10,
    keyFn: (r) => `login:${ip(r)}:${email(r)}`,
    message: MSG,
  }),
  // forgot-password sends an email: limit per account + IP against flooding
  passwordFlowLimiter: rateLimit({
    windowMs: FIFTEEN_MIN,
    max: 5,
    keyFn: (r) => `forgot:${ip(r)}:${email(r)}`,
    message: MSG,
  }),
};
