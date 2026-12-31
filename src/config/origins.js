// Websites that may use the API from a browser: APP_URL and any in ALLOWED_ORIGINS (comma separated)
const originOf = (url) => {
  try {
    return new URL(url.trim()).origin;
  } catch (error) {
    return null;
  }
};

const allowed = new Set(
  [process.env.APP_URL, ...(process.env.ALLOWED_ORIGINS || "").split(",")]
    .map((url) => url && originOf(url))
    .filter(Boolean)
);

// On a developer's computer the website can run on any port
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

const isAllowedOrigin = (origin) =>
  allowed.has(origin) || (process.env.NODE_ENV !== "production" && LOCAL.test(origin));

// For cors() and Socket.IO. Requests without an origin don't come from another website.
const corsOrigin = (origin, callback) => callback(null, !origin || isAllowedOrigin(origin));

module.exports = { corsOrigin };
