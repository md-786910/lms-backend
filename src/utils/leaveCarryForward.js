const { Op } = require("sequelize");
const dayjs = require("dayjs");
const utc = require("dayjs/plugin/utc");
const timezone = require("dayjs/plugin/timezone");

dayjs.extend(utc);
dayjs.extend(timezone);

// Leave dates are business dates in the company's timezone. Timestamps such as
// start_date (stored as local midnight, e.g. 2026-06-14T18:30:00Z for 15 Jun IST)
// must be read in this zone, never in the server's zone or UTC.
const APP_TIMEZONE = process.env.APP_TIMEZONE || "Asia/Kolkata";

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const roundLeave = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

const parseLeaveOn = (leaveOn) => {
  if (Array.isArray(leaveOn)) return leaveOn;
  if (!leaveOn) return [];
  if (typeof leaveOn === "string") {
    try {
      const parsed = JSON.parse(leaveOn);
      if (Array.isArray(parsed)) return parsed;
      // leave_on is occasionally double-encoded (a JSON string inside JSONB)
      return typeof parsed === "string" ? parseLeaveOn(parsed) : [];
    } catch (error) {
      return [];
    }
  }
  return [];
};

/**
 * Normalise a date-only string ("2026-06-15") or a timestamp to "YYYY-MM-DD"
 * in the company's timezone. Returns null when invalid.
 */
const toDateKey = (value) => {
  if (!value) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const parsed = dayjs(value);
  if (!parsed.isValid()) return null;
  return parsed.tz(APP_TIMEZONE).format("YYYY-MM-DD");
};

const dateKeyYear = (key) => Number(key.slice(0, 4));
const dateKeyMonth = (key) => Number(key.slice(5, 7)) - 1;

const getDayCount = (day) => Number(day.count ?? (day.day === "full" ? 1 : 0.5)) || 0;

/** Every leave day of a request as { key: "YYYY-MM-DD", count }. */
const getLeaveDayEntries = (leave) => {
  const leaveOn = parseLeaveOn(leave.leave_on);
  if (leaveOn.length > 0) {
    return leaveOn
      .map((day) => ({ key: toDateKey(day.date), count: getDayCount(day) }))
      .filter((day) => day.key);
  }
  // Legacy rows without day detail: book everything on the start date.
  const key = toDateKey(leave.start_date);
  return key ? [{ key, count: Number(leave.total_days || 0) }] : [];
};

const addLeaveRequestToMonthlyMap = (monthlyByEmployeeAndType, leave, year) => {
  // Only policy leave counts towards entitlement, availed and deduction.
  // Floating (restricted holiday) and extra-work leave are tracked separately.
  if (leave.request_type && leave.request_type !== "policy") return;
  const employeeId = Number(leave.employee_id);
  const leaveTypeId = Number(leave.leave_type_id);
  if (!employeeId || !leaveTypeId) return;

  if (!monthlyByEmployeeAndType[employeeId]) {
    monthlyByEmployeeAndType[employeeId] = {};
  }
  if (!monthlyByEmployeeAndType[employeeId][leaveTypeId]) {
    monthlyByEmployeeAndType[employeeId][leaveTypeId] = Array(12).fill(0);
  }

  for (const day of getLeaveDayEntries(leave)) {
    if (dateKeyYear(day.key) !== year) continue;
    monthlyByEmployeeAndType[employeeId][leaveTypeId][dateKeyMonth(day.key)] += day.count;
  }
};

const buildMonthlyLeaveMap = (leaveRequests, year) => {
  const monthlyByEmployeeAndType = {};
  for (const leave of leaveRequests) {
    addLeaveRequestToMonthlyMap(monthlyByEmployeeAndType, leave, year);
  }
  return monthlyByEmployeeAndType;
};

/**
 * First month (0-11) of `year` in which the employee earns entitlement.
 * Accrual starts in the joining month; 12 means no accrual in that year.
 */
const getAccrualStartMonth = (joiningDate, year) => {
  const key = toDateKey(joiningDate);
  if (!key) return 0;
  const joinYear = dateKeyYear(key);
  if (joinYear < year) return 0;
  if (joinYear > year) return 12;
  return dateKeyMonth(key);
};

const calculatePolicyMonths = ({
  monthlyAvailed,
  annualDays,
  startMonth = 0,
  endMonth = 11,
  accrualStartMonth = 0,
}) => {
  const monthlyRate = Number(annualDays || 0) / 12;
  const monthResults = Array(12)
    .fill(null)
    .map(() => ({
      availed: 0,
      deduction: 0,
      remaining: 0,
      available: 0,
    }));

  let carriedForward = 0;
  for (let monthIndex = startMonth; monthIndex <= endMonth; monthIndex += 1) {
    // Cycle reset: unused leave lapses at the end of June and December.
    if (monthIndex === 0 || monthIndex === 6 || monthIndex === startMonth) {
      carriedForward = 0;
    }

    const monthlyEntitlement = monthIndex >= accrualStartMonth ? monthlyRate : 0;
    const availed = Number(monthlyAvailed?.[monthIndex] || 0);
    const available = monthlyEntitlement + carriedForward;
    const deduction = Math.max(0, availed - available);
    const used = availed - deduction;
    const remaining = Math.max(0, available - availed);

    monthResults[monthIndex] = {
      availed: roundLeave(availed),
      available: roundLeave(available),
      used: roundLeave(used),
      deduction: roundLeave(deduction),
      remaining: roundLeave(remaining),
      monthly_entitlement: roundLeave(monthlyEntitlement),
      previous_remaining_leave: roundLeave(carriedForward),
    };
    // Unrounded entitlement, kept out of JSON, so cycle/annual totals add up to
    // exactly annual_days (e.g. 20 days -> 20, not 12 x 1.67 = 20.04).
    Object.defineProperty(monthResults[monthIndex], "exact_entitlement", {
      value: monthlyEntitlement,
      enumerable: false,
    });
    carriedForward = remaining;
  }

  return monthResults;
};

const buildEmployeeMonthlyAvailedMap = (leaveRequests, year) => {
  const monthlyByEmployee = {};
  const monthlyByEmployeeAndType = buildMonthlyLeaveMap(leaveRequests, year);

  for (const [employeeId, leaveTypeMap] of Object.entries(monthlyByEmployeeAndType)) {
    monthlyByEmployee[employeeId] = Array(12).fill(0);
    for (const monthlyAvailed of Object.values(leaveTypeMap)) {
      monthlyAvailed.forEach((value, monthIndex) => {
        monthlyByEmployee[employeeId][monthIndex] += Number(value || 0);
      });
    }
  }

  return monthlyByEmployee;
};

/**
 * Cycle totals. `asOfMonth` is the current month index for the year being
 * reported (12 = year finished, -1 = year not started).
 *  - remaining: balance available right now (as of the current month) for the
 *    running cycle; 0 for a finished cycle (reset) or a cycle not yet started.
 *  - lapsed: unused leave forfeited at the end of a finished cycle.
 */
const getPeriodLeaveStats = ({ monthResults, startMonth, endMonth, asOfMonth }) => {
  const months = monthResults.slice(startMonth, endMonth + 1);
  const sum = (field) => months.reduce((total, month) => total + Number(month[field] || 0), 0);
  const entitlement = months.reduce(
    (total, month) => total + Number(month.exact_entitlement ?? month.monthly_entitlement ?? 0),
    0
  );
  const lastMonth = months[months.length - 1] || {};

  let remaining = 0;
  let lapsed = 0;
  if (asOfMonth > endMonth) {
    lapsed = Number(lastMonth.remaining || 0);
  } else if (asOfMonth >= startMonth) {
    remaining = Number(monthResults[asOfMonth]?.remaining || 0);
  }

  return {
    total: roundLeave(entitlement),
    availed: roundLeave(sum("availed")),
    used: roundLeave(sum("used")),
    deduction: roundLeave(sum("deduction")),
    remaining: roundLeave(remaining),
    lapsed: roundLeave(lapsed),
    // Months of this cycle with a deduction, most recent first (month: 1-12).
    deduction_months: months
      .map((month, index) => ({
        month: startMonth + index + 1,
        month_name: MONTH_NAMES[startMonth + index],
        deduction: roundLeave(month.deduction),
      }))
      .filter((month) => month.deduction > 0)
      .reverse(),
  };
};

const getAsOfMonthForYear = (year, asOfDate) => {
  const asOfKey = toDateKey(asOfDate) || toDateKey(new Date());
  const asOfYear = dateKeyYear(asOfKey);
  if (year === asOfYear) return dateKeyMonth(asOfKey);
  return year < asOfYear ? 12 : -1;
};

const buildAggregateLeaveStats = ({
  employee_id,
  employeeLeaves,
  leaveRequests,
  year,
  asOfDate = new Date(),
  joiningDate,
}) => {
  const employeeId = Number(employee_id);
  const annualTotal = employeeLeaves.reduce(
    (sum, leave) => sum + Number(leave.leave_count || 0),
    0
  );
  const monthlyByEmployee = buildEmployeeMonthlyAvailedMap(leaveRequests, year);
  const monthlyAvailed = monthlyByEmployee[employeeId] || Array(12).fill(0);
  const monthResults = calculatePolicyMonths({
    monthlyAvailed,
    annualDays: annualTotal,
    accrualStartMonth: getAccrualStartMonth(joiningDate, year),
  });
  const asOfMonth = getAsOfMonthForYear(year, asOfDate);
  const isFirstCycle = asOfMonth >= 0 && asOfMonth < 6;
  const firstCycle = getPeriodLeaveStats({
    monthResults,
    startMonth: 0,
    endMonth: 5,
    asOfMonth,
  });
  const secondCycle = getPeriodLeaveStats({
    monthResults,
    startMonth: 6,
    endMonth: 11,
    asOfMonth,
  });

  return {
    year,
    monthlyAvailed,
    monthResults,
    yearly: {
      total: roundLeave(firstCycle.total + secondCycle.total),
      availed: roundLeave(firstCycle.availed + secondCycle.availed),
      used: roundLeave(firstCycle.used + secondCycle.used),
      deduction: roundLeave(firstCycle.deduction + secondCycle.deduction),
      // Only the running cycle's balance is usable; finished cycles reset to 0.
      remaining: roundLeave(firstCycle.remaining + secondCycle.remaining),
      lapsed: roundLeave(firstCycle.lapsed + secondCycle.lapsed),
    },
    firstCycle,
    secondCycle,
    currentCycle: isFirstCycle ? firstCycle : secondCycle,
    cycle: isFirstCycle ? "first" : "second",
    cycle_label: isFirstCycle ? "Jan-Jun" : "Jul-Dec",
    cycle_name: isFirstCycle ? "First Cycle" : "Second Cycle",
    cycle_start_month: isFirstCycle ? 1 : 7,
    cycle_end_month: isFirstCycle ? 6 : 12,
  };
};

const buildLeaveMonthlySummaryRecords = ({ employees, employeeLeaves, leaveRequests, year, prefixByDepartment = {} }) => {
  const monthlyByEmployee = buildEmployeeMonthlyAvailedMap(leaveRequests, year);
  const employeeLeaveMap = {};

  for (const employeeLeave of employeeLeaves) {
    const employeeId = Number(employeeLeave.employee_id);
    if (!employeeLeaveMap[employeeId]) {
      employeeLeaveMap[employeeId] = [];
    }
    employeeLeaveMap[employeeId].push(employeeLeave);
  }

  const summaries = [];
  const records = [];

  for (const employee of employees) {
    const employeeId = Number(employee.id);
    const pref = prefixByDepartment[employee.department_id] ?? "EMP";
    const summary = {
      employee_id: employeeId,
      name: `${employee.first_name} ${employee.last_name || ""}`.trim().toUpperCase(),
      employee_no: `${pref}-${employeeId}`,
      total: 0,
      total_deduction: 0,
    };

    for (const monthName of MONTH_NAMES) {
      summary[monthName] = 0;
      summary[`${monthName}_deduction`] = 0;
    }

    const policies = employeeLeaveMap[employeeId] || [];
    // Deduction uses the employee's total leave policy, even when leave is split by type.
    const annualDays = policies.reduce(
      (sum, policy) => sum + Number(policy.leave_count || 0),
      0
    );
    const companyId = Number(policies[0]?.company_id || employee.company_id || 0);
    const monthlyAvailed = monthlyByEmployee[employeeId] || Array(12).fill(0);
    const policyResults = calculatePolicyMonths({
      monthlyAvailed,
      annualDays,
      accrualStartMonth: getAccrualStartMonth(employee.date_of_joining, year),
    });

    policyResults.forEach((monthResult, monthIndex) => {
      const monthName = MONTH_NAMES[monthIndex];
      if (companyId) {
        records.push({
          company_id: companyId,
          employee_id: employeeId,
          leave_id: 0,
          leave_type: "All Leave",
          year,
          month: monthIndex + 1,
          month_name: monthName,
          cycle: monthIndex < 6 ? "first" : "second",
          monthly_entitlement: monthResult.monthly_entitlement,
          previous_remaining_leave: monthResult.previous_remaining_leave,
          available_leave: monthResult.available,
          leave_availed: monthResult.availed,
          leave_deduction: monthResult.deduction,
          remaining_leave: monthResult.remaining,
        });
      }
      summary[monthName] = roundLeave(monthResult.availed);
      summary[`${monthName}_deduction`] = roundLeave(monthResult.deduction);
      summary.total = roundLeave(summary.total + monthResult.availed);
      summary.total_deduction = roundLeave(summary.total_deduction + monthResult.deduction);
    });

    summaries.push(summary);
  }

  return { summaries, records };
};

/**
 * Overlap condition for requests whose dates may touch [from, to].
 * The window is padded by a day on each side because start/end are stored as
 * local-midnight timestamps (1 Jan IST = 31 Dec 18:30 UTC). Callers count
 * individual leave days by date key, so the padding never double counts.
 */
const getDateRangeOverlapWhere = (from, to) => {
  const start = dayjs(from).subtract(1, "day").toDate();
  const end = dayjs(to).add(1, "day").toDate();
  return {
    [Op.or]: [
      { start_date: { [Op.between]: [start, end] } },
      { end_date: { [Op.between]: [start, end] } },
      {
        [Op.and]: [
          { start_date: { [Op.lte]: start } },
          { end_date: { [Op.gte]: end } },
        ],
      },
    ],
  };
};

const getYearRangeWhere = (year) =>
  getDateRangeOverlapWhere(
    new Date(`${year}-01-01T00:00:00.000Z`),
    new Date(`${year}-12-31T23:59:59.999Z`)
  );

/**
 * Per-leave-type balance for the running cycle as of `asOfDate`:
 * cycle entitlement for the type (pro-rated from the joining month) minus the
 * days of that type availed in the cycle up to the current month.
 */
const buildTypeBalances = ({
  employeeLeaves,
  leaveRequests,
  employee_id,
  asOfDate = new Date(),
  joiningDate,
}) => {
  const asOfKey = toDateKey(asOfDate) || toDateKey(new Date());
  const year = dateKeyYear(asOfKey);
  const currentMonth = dateKeyMonth(asOfKey);
  const cycleStartMonth = currentMonth < 6 ? 0 : 6;
  const accrualStartMonth = getAccrualStartMonth(joiningDate, year);
  const eligibleMonths = Math.max(
    0,
    cycleStartMonth + 6 - Math.max(cycleStartMonth, accrualStartMonth)
  );
  const monthlyByType = buildMonthlyLeaveMap(leaveRequests, year)[Number(employee_id)] || {};

  const balances = {};
  for (const employeeLeave of employeeLeaves) {
    const monthlyAvailed = monthlyByType[Number(employeeLeave.leave_id)] || Array(12).fill(0);
    const leaveUsed = monthlyAvailed
      .slice(cycleStartMonth, currentMonth + 1)
      .reduce((sum, value) => sum + Number(value || 0), 0);
    const cycleEntitlement = (Number(employeeLeave.leave_count || 0) / 12) * eligibleMonths;
    const policyUsed = Math.min(leaveUsed, cycleEntitlement);
    balances[Number(employeeLeave.leave_id)] = {
      leave_used: roundLeave(policyUsed),
      leave_remaing: roundLeave(Math.max(0, cycleEntitlement - policyUsed)),
    };
  }
  return balances;
};

/** Overwrite stored (possibly stale) per-type balances in a response payload. */
const applyTypeBalances = (employeeLeaves, balances) => {
  for (const employeeLeave of employeeLeaves || []) {
    const balance = balances[Number(employeeLeave.leave_id)];
    if (!balance) continue;
    const target = employeeLeave.dataValues || employeeLeave;
    target.leave_used = balance.leave_used;
    target.leave_remaing = balance.leave_remaing;
  }
};

const recomputeEmployeeLeaveBalance = async ({
  company_id,
  employee_id,
  leave_id,
  employeLeaveRepos,
  leaveRequestRepos,
  transaction,
  asOfDate = new Date(),
  joiningDate,
}) => {
  const asOfKey = toDateKey(asOfDate);
  const year = dateKeyYear(asOfKey);
  const cycleStartMonth = dateKeyMonth(asOfKey) < 6 ? 0 : 6;
  const cycleStart = dayjs.tz(`${year}-${String(cycleStartMonth + 1).padStart(2, "0")}-01`, APP_TIMEZONE);

  const leaveWhere = { company_id, employee_id };
  if (leave_id) {
    leaveWhere.leave_id = leave_id;
  }

  const employeeLeaves = await employeLeaveRepos.findAll({
    where: leaveWhere,
    transaction,
  });
  if (employeeLeaves.length === 0) return;

  const leaveRequests = await leaveRequestRepos.findAll({
    where: {
      company_id,
      employee_id,
      leave_type_id: employeeLeaves.map((leave) => leave.leave_id),
      status: "approved",
      request_type: "policy",
      ...getDateRangeOverlapWhere(
        cycleStart.toDate(),
        dayjs(asOfDate).tz(APP_TIMEZONE).endOf("month").toDate()
      ),
    },
    transaction,
  });

  const balances = buildTypeBalances({
    employeeLeaves,
    leaveRequests,
    employee_id,
    asOfDate,
    joiningDate,
  });

  for (const employeeLeave of employeeLeaves) {
    const balance = balances[Number(employeeLeave.leave_id)];
    employeeLeave.leave_remaing = balance.leave_remaing;
    employeeLeave.leave_used = balance.leave_used;
    await employeeLeave.save({ transaction });
  }
};

const syncLeaveMonthlySummaryRecords = async ({
  employeeLeaveMonthlySummaryRepos,
  records,
  transaction,
}) => {
  if (!employeeLeaveMonthlySummaryRepos || !Array.isArray(records)) return;

  for (const record of records) {
    const where = {
      company_id: record.company_id,
      employee_id: record.employee_id,
      leave_id: record.leave_id,
      year: record.year,
      month: record.month,
    };

    const existing = await employeeLeaveMonthlySummaryRepos.findOne({
      where,
      transaction,
    });

    if (existing) {
      await existing.update(record, { transaction });
    } else {
      await employeeLeaveMonthlySummaryRepos.create(record, { transaction });
    }
  }
};

const recomputeEmployeeYearlyLeaveSummaryRecords = async ({
  company_id,
  employee_id,
  year,
  employeeRepos,
  employeLeaveRepos,
  leaveRequestRepos,
  employeeLeaveMonthlySummaryRepos,
  transaction,
}) => {
  const employeeWhere = { company_id };
  if (employee_id) {
    employeeWhere.id = employee_id;
  }

  const employeeLeaveWhere = { company_id };
  if (employee_id) {
    employeeLeaveWhere.employee_id = employee_id;
  }

  const leaveRequestWhere = {
    company_id,
    status: "approved",
    request_type: "policy",
    ...getYearRangeWhere(year),
  };
  if (employee_id) {
    leaveRequestWhere.employee_id = employee_id;
  }

  const [employees, employeeLeaves, leaveRequests] = await Promise.all([
    employeeRepos.findAll({
      where: employeeWhere,
      attributes: ["id", "first_name", "last_name", "department_id", "date_of_joining"],
      transaction,
    }),
    employeLeaveRepos.findAll({
      where: employeeLeaveWhere,
      transaction,
    }),
    leaveRequestRepos.findAll({
      where: leaveRequestWhere,
      transaction,
    }),
  ]);

  const { records } = buildLeaveMonthlySummaryRecords({
    employees,
    employeeLeaves,
    leaveRequests,
    year,
  });

  await syncLeaveMonthlySummaryRecords({
    employeeLeaveMonthlySummaryRepos,
    records,
    transaction,
  });

  return records;
};

/** Calendar years touched by a leave request's days (e.g. 31 Dec – 1 Jan). */
const getLeaveRequestYears = (leave) => {
  const years = new Set(getLeaveDayEntries(leave).map((day) => dateKeyYear(day.key)));
  if (years.size === 0) {
    const key = toDateKey(leave.start_date);
    if (key) years.add(dateKeyYear(key));
  }
  return [...years];
};

module.exports = {
  APP_TIMEZONE,
  MONTH_NAMES,
  applyTypeBalances,
  buildAggregateLeaveStats,
  buildMonthlyLeaveMap,
  buildLeaveMonthlySummaryRecords,
  buildTypeBalances,
  calculatePolicyMonths,
  getAccrualStartMonth,
  getDateRangeOverlapWhere,
  getLeaveDayEntries,
  getLeaveRequestYears,
  getYearRangeWhere,
  parseLeaveOn,
  recomputeEmployeeLeaveBalance,
  recomputeEmployeeYearlyLeaveSummaryRecords,
  roundLeave,
  syncLeaveMonthlySummaryRecords,
  toDateKey,
};
