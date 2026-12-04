const { Op } = require("sequelize");
const AppError = require("./appError");
const { STATUS_CODE } = require("../constants/statusCode");
const holidayData = require("../data/holiday.json");
const {
  getDateRangeOverlapWhere,
  getLeaveDayEntries,
  parseLeaveOn,
  roundLeave,
  toDateKey,
} = require("./leaveCarryForward");

const VALID_DAY_COUNTS = [0.5, 1];

const FIXED_HOLIDAYS = new Map(
  (holidayData.holiday_data || []).flatMap((yearData) =>
    (yearData.fixed_holidays || []).map((holiday) => [holiday.date, holiday.name])
  )
);

const isWeekend = (dateKey) => {
  const weekday = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
};

const getFixedHolidayName = (dateKey) => FIXED_HOLIDAYS.get(dateKey) || null;

const badRequest = (message) => new AppError(message, STATUS_CODE.BAD_REQUEST);

/**
 * Validate the per-day breakdown of a policy / extra-work leave request:
 * every day inside the selected range, a working day (not a weekend or fixed
 * public holiday), counted as a full (1) or half (0.5) day, listed once, and
 * total_days equal to the sum of the days.
 * Returns the validated days and their total.
 */
const validateLeaveDays = ({ leave_on, start_date, end_date, total_days }) => {
  const startKey = toDateKey(start_date);
  const endKey = toDateKey(end_date);
  if (!startKey || !endKey) {
    throw badRequest("Start date and end date are required");
  }

  const rawDays = parseLeaveOn(leave_on);
  if (rawDays.length === 0) {
    throw badRequest("Select at least one working day for this leave");
  }

  const seen = new Set();
  let total = 0;
  for (const day of rawDays) {
    const key = toDateKey(day?.date);
    if (!key) throw badRequest("Leave day has an invalid date");
    if (key < startKey || key > endKey) {
      throw badRequest(`Leave day ${key} is outside the selected date range`);
    }
    if (seen.has(key)) throw badRequest(`Leave day ${key} is listed more than once`);
    seen.add(key);
    if (isWeekend(key)) {
      throw badRequest(`${key} is a weekend and cannot be taken as leave`);
    }
    const holidayName = getFixedHolidayName(key);
    if (holidayName) {
      throw badRequest(`${key} is a public holiday (${holidayName}) and cannot be taken as leave`);
    }
    const count = Number(day.count);
    if (!VALID_DAY_COUNTS.includes(count)) {
      throw badRequest(`Leave day ${key} must be a full day or a half day`);
    }
    total += count;
  }

  total = roundLeave(total);
  if (total_days !== undefined && total_days !== null && total_days !== "") {
    if (roundLeave(Number(total_days)) !== total) {
      throw badRequest(
        `Total days (${total_days}) does not match the selected leave days (${total})`
      );
    }
  }

  return { days: [...seen], total };
};

/**
 * Reject a request whose days collide with the employee's other leave
 * (any leave type, pending or approved). Two half days on the same date are
 * allowed; anything that would exceed one day per date is not.
 */
const assertNoOverlappingLeave = async ({
  leaveRequestRepos,
  company_id,
  employee_id,
  leave,
  statuses = ["pending", "approved"],
  excludeId,
  message,
  transaction,
}) => {
  const newDays = getLeaveDayEntries(leave);
  if (newDays.length === 0) return;
  const keys = newDays.map((day) => day.key).sort();

  const where = {
    company_id,
    employee_id,
    status: { [Op.in]: statuses },
    ...getDateRangeOverlapWhere(
      new Date(`${keys[0]}T00:00:00.000Z`),
      new Date(`${keys[keys.length - 1]}T23:59:59.999Z`)
    ),
  };
  if (excludeId) where.id = { [Op.ne]: excludeId };

  const existing = await leaveRequestRepos.findAll({ where, transaction });
  const bookedByDate = {};
  for (const request of existing) {
    for (const day of getLeaveDayEntries(request)) {
      bookedByDate[day.key] = (bookedByDate[day.key] || 0) + day.count;
    }
  }

  const clash = newDays.find((day) => (bookedByDate[day.key] || 0) + day.count > 1);
  if (clash) {
    throw badRequest(message ? `${message} (${clash.key})` : `Leave already exists on ${clash.key}`);
  }
};

module.exports = {
  assertNoOverlappingLeave,
  getFixedHolidayName,
  isWeekend,
  validateLeaveDays,
};
