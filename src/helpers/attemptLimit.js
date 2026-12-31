const AppError = require("../utils/appError");
const { STATUS_CODE } = require("../constants/statusCode");

const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map(); // key -> { count, until }

// Forget old entries, so the list can't grow forever
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
}, WINDOW_MS).unref();

/**
 * Stops password guessing. `limits` maps a key to how many attempts it gets in 15 minutes.
 * Counts are kept in memory: a restart clears them, and each server process has its own.
 */
const countAttempt = (limits) => {
  const now = Date.now();
  let blocked = false;
  for (const [key, max] of Object.entries(limits)) {
    let entry = attempts.get(key);
    if (!entry || entry.until <= now) {
      entry = { count: 0, until: now + WINDOW_MS };
      attempts.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) blocked = true;
  }
  if (blocked) {
    throw new AppError(
      "Too many attempts. Please try again in 15 minutes.",
      STATUS_CODE.TOO_MANY_REQUESTS
    );
  }
};

// After a success, that attempt doesn't count
const forgiveAttempt = (accountKey, ipKey) => {
  attempts.delete(accountKey);
  const ip = attempts.get(ipKey);
  if (ip) ip.count -= 1;
};

module.exports = { countAttempt, forgiveAttempt };
