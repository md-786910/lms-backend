const { Op } = require("sequelize");
const AppError = require("./appError");
const { STATUS_CODE } = require("../constants/statusCode");

const FLOATING_LEAVE_TYPE = "floating";
const POLICY_LEAVE_TYPE = "policy";
const FLOATING_LEAVE_LABEL = "Floating Leave";
const FLOATING_LEAVE_LIMIT = 2;

const holidayData = require("../data/holiday.json");
const { getDateRangeOverlapWhere, toDateKey } = require("./leaveCarryForward");

const formatDateOnly = (date) => {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
};

const getRestrictedHoliday = (festivalDate, festivalName) => {
  const normalizedDate = formatDateOnly(festivalDate);
  if (!normalizedDate) return null;
  const today = formatDateOnly(new Date());
  const currentYear = new Date().getFullYear();
  const festivalYear = new Date(`${normalizedDate}T00:00:00`).getFullYear();
  if (festivalYear !== currentYear || normalizedDate < today) return null;

  for (const yearData of holidayData.holiday_data || []) {
    if (Number(yearData.year) !== currentYear) continue;
    const match = (yearData.restricted_holidays || []).find((holiday) => {
      return (
        holiday.date === normalizedDate &&
        (!festivalName || holiday.name === festivalName)
      );
    });
    if (match) return match;
  }

  return null;
};

const attachFloatingLeaveType = (leave) => {
  if (leave?.request_type === FLOATING_LEAVE_TYPE) {
    leave.dataValues.leave_type = {
      id: null,
      leave_id: null,
      leave_type: FLOATING_LEAVE_LABEL,
    };
  }
};

/**
 * Floating leave (restricted holidays) for one calendar year. Kept separate
 * from policy leave: it never changes the policy entitlement or balance.
 * Years are matched on the India-time date, so a holiday on 1 January counts
 * in its own year.
 */
const getFloatingLeaveSummary = async ({ leaveRequestRepos, company_id, employee_id, year, transaction }) => {
  const reportYear = Number(year) || new Date().getFullYear();
  const requests = await leaveRequestRepos.findAll({
    where: {
      company_id,
      employee_id,
      request_type: FLOATING_LEAVE_TYPE,
      status: { [Op.in]: ["pending", "approved"] },
      ...getDateRangeOverlapWhere(
        new Date(`${reportYear}-01-01T00:00:00.000Z`),
        new Date(`${reportYear}-12-31T23:59:59.999Z`)
      ),
    },
    attributes: ["id", "status", "festival_date", "start_date"],
    transaction,
  });
  const inYear = requests.filter((request) =>
    (toDateKey(request.festival_date || request.start_date) || "").startsWith(`${reportYear}-`)
  );
  const used = inYear.filter((request) => request.status === "approved").length;
  const pending = inYear.length - used;
  return {
    year: reportYear,
    leave_type: FLOATING_LEAVE_LABEL,
    total: FLOATING_LEAVE_LIMIT,
    used,
    pending,
    remaining: Math.max(0, FLOATING_LEAVE_LIMIT - used - pending),
  };
};

const validateFloatingLeaveRequest = async ({
  leaveRequestRepos,
  company_id,
  employee_id,
  festival_name,
  festival_date,
  justification,
}) => {
  const holiday = getRestrictedHoliday(festival_date, festival_name);
  if (!holiday) {
    throw new AppError(
      "Selected festival must be a restricted holiday",
      STATUS_CODE.BAD_REQUEST
    );
  }

  if (!String(justification || "").trim()) {
    throw new AppError("Justification is required", STATUS_CODE.BAD_REQUEST);
  }

  const { remaining } = await getFloatingLeaveSummary({
    leaveRequestRepos,
    company_id,
    employee_id,
    year: Number(String(holiday.date).slice(0, 4)),
  });

  if (remaining <= 0) {
    throw new AppError(
      "Floating Leave limit reached for this year",
      STATUS_CODE.BAD_REQUEST
    );
  }

  return holiday;
};

module.exports = {
  FLOATING_LEAVE_LABEL,
  FLOATING_LEAVE_LIMIT,
  FLOATING_LEAVE_TYPE,
  POLICY_LEAVE_TYPE,
  attachFloatingLeaveType,
  formatDateOnly,
  getFloatingLeaveSummary,
  validateFloatingLeaveRequest,
};
