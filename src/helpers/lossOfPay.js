const dayjs = require("dayjs");
const { Op } = require("sequelize");
const {
  MONTH_NAMES,
  buildLeaveMonthlySummaryRecords,
  getYearRangeWhere,
} = require("../utils/leaveCarryForward");

const toPaise = (value) => Math.round((Number(value) || 0) * 100) / 100;

/**
 * Loss of pay for payroll rows of one company. Returns plain rows with lop_days, lop_amount
 * and the net_salary to pay.
 *  - days: the month's leave beyond the balance, by the same rules as the leave pages
 *  - amount: monthly gross / days in the month x those days, never more than the net pay
 * A paid row keeps what was saved when it was paid. Paid before this existed: nothing was taken.
 */
const applyLossOfPay = async (rows, { models, company_id }) => {
  const plain = rows.map((row) => (row.toJSON ? row.toJSON() : { ...row }));
  const open = plain.filter((row) => row.status !== "paid" || row.lop_days == null);

  for (const year of new Set(open.map((row) => row.year))) {
    const ofYear = open.filter((row) => row.year === year);
    const ids = [...new Set(ofYear.map((row) => row.employee_id))];
    const [employees, employeeLeaves, leaveRequests] = await Promise.all([
      models.Employee.findAll({
        attributes: ["id", "first_name", "last_name", "employee_no", "date_of_joining"],
        where: { company_id, id: { [Op.in]: ids } },
      }),
      models.EmployeeLeave.findAll({ where: { company_id, employee_id: { [Op.in]: ids } } }),
      models.LeaveRequest.findAll({
        where: {
          company_id,
          employee_id: { [Op.in]: ids },
          status: "approved",
          ...getYearRangeWhere(year),
        },
      }),
    ]);
    const { summaries } = buildLeaveMonthlySummaryRecords({
      employees,
      employeeLeaves,
      leaveRequests,
      year,
    });
    const byEmployee = new Map(summaries.map((summary) => [summary.employee_id, summary]));

    for (const row of ofYear) {
      const summary = byEmployee.get(Number(row.employee_id));
      const month = MONTH_NAMES[row.month_in_digit - 1];
      row.lop_days = Number(summary?.[`${month}_deduction`]) || 0;
      if (row.status === "paid") continue;
      const monthDays = dayjs(new Date(year, row.month_in_digit - 1, 1)).daysInMonth();
      const net = Number(row.net_salary) || 0;
      row.lop_amount = toPaise(
        Math.min(((Number(row.salary) || 0) / monthDays) * row.lop_days, Math.max(0, net))
      );
      row.net_salary = toPaise(net - row.lop_amount);
    }
  }
  for (const row of plain) row.lop_amount = Number(row.lop_amount) || 0;
  return plain;
};

module.exports = { applyLossOfPay };
