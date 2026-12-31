const {
  salaryHistoryRepos,
  employeeSalaryRepos,
  employeeRepos,
  designationRepos,
} = require("../repository/base");
const catchAsync = require("../utils/catchAsync");
const { Op } = require("sequelize");
const AppError = require("../utils/appError");
const { STATUS_CODE } = require("../constants/statusCode");
const db = require("../models");
const dayjs = require("dayjs");
const { applyLossOfPay } = require("../helpers/lossOfPay");
// Payroll rows with unpaid leave worked out (see helpers/lossOfPay)
const withLossOfPay = (rows, company_id) =>
  applyLossOfPay(rows, { models: db.sequelize.models, company_id });
// Read on every request: the server keeps running into the next month and year
const currentPeriod = () => ({
  month_in_digit: dayjs().month() + 1,
  year: dayjs().year(),
});
// The month and year HR picked (this month when left out). Months still to come are refused.
const chosenPeriod = ({ month_in_digit, month, year } = {}) => {
  const now = currentPeriod();
  const picked = {
    month_in_digit: Number(month_in_digit ?? month ?? now.month_in_digit),
    year: Number(year ?? now.year),
  };
  const isMonth =
    Number.isInteger(picked.month_in_digit) &&
    picked.month_in_digit >= 1 &&
    picked.month_in_digit <= 12;
  if (!isMonth || !Number.isInteger(picked.year) || picked.year < 2000) {
    throw new AppError("Choose a valid month and year", STATUS_CODE.BAD_REQUEST);
  }
  const monthsAhead =
    (picked.year - now.year) * 12 + picked.month_in_digit - now.month_in_digit;
  if (monthsAhead > 0) {
    throw new AppError("This month hasn't started yet", STATUS_CODE.BAD_REQUEST);
  }
  return { ...picked, isCurrent: monthsAhead === 0 };
};
const salaryDashbaord = catchAsync(async (req, res, next) => {
  if (!req.query) {
    return next(new AppError("query not found", STATUS_CODE.NOT_FOUND));
  }
  const { company_id } = req.user;
  const { month_in_digit, year } = chosenPeriod(req.query);

  // paid amount
  let paid_amount = 0;
  let pending_amount = 0;
  let total_netpay = 0;
  const salary = await salaryHistoryRepos.findAll({
    where: {
      company_id,
      month_in_digit,
      year,
      status: "paid",
    },
  });
  for (const sl of salary) {
    paid_amount += sl.net_salary;
  }

  // [pending]
  const pendingRows = await salaryHistoryRepos.findAll({
    where: {
      company_id,
      month_in_digit,
      year,
      status: "pending",
    },
  });
  const pendingSalary = await withLossOfPay(pendingRows, company_id);
  for (const sl of pendingSalary) {
    pending_amount += sl.net_salary;
  }

  total_netpay = paid_amount + pending_amount;

  // Years to choose from: every year with payroll, plus this year and last year
  const recorded = await salaryHistoryRepos.findAll({
    attributes: [[db.Sequelize.fn("DISTINCT", db.Sequelize.col("year")), "year"]],
    where: { company_id },
    raw: true,
  });
  const thisYear = currentPeriod().year;
  const years = [
    ...new Set([thisYear, thisYear - 1, ...recorded.map((row) => row.year)]),
  ]
    .filter((value) => value && value <= thisYear)
    .sort((a, b) => b - a);

  res.status(200).json({
    status: true,
    message: "Salary dashboard fetched successfully",
    data: {
      paid_amount,
      pending_amount,
      total_netpay,
      employee_count: salary?.length + pendingSalary?.length,
      years,
    },
  });
});

// import salary details per employee into the chosen month (this month by default).
// Only this month is refreshed from the salary setup; an earlier month only gets missing people.

const importSalartCurrentMonth = catchAsync(async (req, res, next) => {
  const { company_id } = req.user;

  const { month_in_digit, year, isCurrent } = chosenPeriod(req.body);
  const period = dayjs(new Date(year, month_in_digit - 1, 1));
  const month = period.format("MMMM");
  let added = 0;

  // check in if current month is already gen dont gen
  // const monthSalaryExist = await salaryHistoryRepos.findOne({
  //   where: {
  //     company_id,
  //     month_in_digit,
  //     year,
  //   },
  // });
  // if (monthSalaryExist) {
  //   return next(
  //     new AppError(
  //       `Salary already generated for ${month} month`,
  //       STATUS_CODE.BAD_REQUEST
  //     )
  //   );
  // }

  // fetch all employee salary with company, without suspended employees
  const activeEmployees = await employeeRepos.findAll({
    attributes: ["id"],
    where: {
      company_id,
      is_suspended: { [Op.not]: true },
      // Nobody is paid for a month before they joined
      ...(!isCurrent && {
        date_of_joining: { [Op.lt]: period.add(1, "month").toDate() },
      }),
    },
    raw: true,
  });
  const salary = await employeeSalaryRepos.findAll({
    where: {
      company_id,
      employee_id: { [Op.in]: activeEmployees.map((employee) => employee.id) },
    },
  });

  const transaction = await db.sequelize.transaction();
  try {
    for (const sl of salary) {
      const {
        salary_with_allowance,
        total_deduction_allowance,
        total_allowance,
        payable_salary,
        bonus,
        base_salary,
        employee_id,
      } = sl;

      // check here
      const salExistOrNot = await salaryHistoryRepos.findOne({
        where: {
          company_id,
          employee_id,
          year,
          month_in_digit,
        },
        transaction,
      });
      if (salExistOrNot?.status === "paid" || (salExistOrNot && !isCurrent)) {
        continue;
      }

      if (salExistOrNot?.status === "pending") {
        await salaryHistoryRepos.update(
          {
            salary: salary_with_allowance || 0,
            deduction: total_deduction_allowance || 0,
            net_salary: payable_salary || 0,
            bonus: bonus || 0,
            base_salary: base_salary || 0,
            total_allowance: total_allowance || 0,
          },
          { where: { id: salExistOrNot.id }, transaction }
        );
      } else {
        await salaryHistoryRepos.create(
          {
            company_id,
            employee_id,
            month_in_digit,
            month,
            year,
            salary: salary_with_allowance || 0,
            deduction: total_deduction_allowance || 0,
            net_salary: payable_salary || 0,
            bonus: bonus || 0,
            base_salary: base_salary || 0,
            total_allowance: total_allowance || 0,
          },
          { transaction }
        );
        added += 1;
      }
    }
    await transaction.commit();
  } catch (error) {
    console.log({ error });
    await transaction.rollback();
    throw new AppError(error, STATUS_CODE.INTERNAL_SERVER_ERROR);
  }
  res.status(200).json({
    status: true,
    message: "Employees imported successfully",
    data: { added, month_in_digit, year },
  });
});

const getSalaryHistory = catchAsync(async (req, res, next) => {
  const { company_id } = req.user;
  const query = req.query;
  if (!query) {
    return next(new AppError("query not found", STATUS_CODE.NOT_FOUND));
  }
  const { month_in_digit, year } = chosenPeriod(query);
  const { search = "", status = "all" } = query;

  let where = {
    company_id,
    month_in_digit,
    year,
  };
  if (status && status !== "all") {
    where.status = status;
  }

  if (search) {
    where[Op.or] = [
      {
        "$employee.first_name$": {
          [Op.iLike]: `%${search}%`,
        },
      },
    ];
  }

  const salary = await salaryHistoryRepos.findAll({
    where,
    include: [
      {
        attributes: ["id", "first_name", "last_name", "employee_no"],
        model: employeeRepos,
        as: "employee",
        include: [
          {
            attributes: ["id", "title"],
            model: designationRepos,
            as: "designation",
          },
        ],
      },
    ],
    order: [
      [
        db.Sequelize.literal(`
            CASE
              WHEN status = 'pending' THEN 1
              WHEN status = 'paid' THEN 2
              ELSE 3
            END
          `),
        "ASC",
      ],
      ["createdAt", "DESC"],
    ],
  });
  res.status(200).json({
    status: true,
    message: "Salary history fetched successfully",
    data: await withLossOfPay(salary, company_id),
  });
});

const generateSalary = catchAsync(async (req, res, next) => {
  const { company_id } = req.user;
  if (!req.body) {
    return next(new AppError("body not found", STATUS_CODE.NOT_FOUND));
  }
  const { employee_id } = req.body;
  const { month_in_digit, year } = chosenPeriod(req.body);
  const salary = await salaryHistoryRepos.findOne({
    where: {
      company_id,
      employee_id,
      month_in_digit,
      year,
    },
  });
  if (!salary) {
    return next(new AppError("salary not found", STATUS_CODE.NOT_FOUND));
  }

  const [pay] = await withLossOfPay([salary], company_id);
  const result = await salaryHistoryRepos.generatePDF({
    pay,
    employee_id,
    company_id,
    month: month_in_digit,
    year,
  });
  if (!result) {
    return next(new AppError("Salary not generated", STATUS_CODE.NOT_FOUND));
  }
  // generate pdf here
  // The payslip and the saved amounts are the same figures; a paid month is never worked out again
  if (salary.status !== "paid") {
    salary.lop_days = pay.lop_days;
    salary.lop_amount = pay.lop_amount;
    salary.net_salary = pay.net_salary;
  }
  salary.salary_slip = result;
  salary.status = "paid";
  await salary.save();
  res.status(200).json({
    status: true,
    message: "Salary generated successfully",
  });
});

module.exports = {
  salaryDashbaord,
  importSalartCurrentMonth,
  getSalaryHistory,
  generateSalary,
};
