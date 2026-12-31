const {
  employeeSalaryRepos,
  salaryHistoryRepos,
} = require("../../repository/base");
const catchAsync = require("../../utils/catchAsync");
const dayjs = require("dayjs");
const db = require("../../models");
const { applyLossOfPay } = require("../../helpers/lossOfPay");

const getSalary = catchAsync(async (req, res, next) => {
  const { id, company_id } = req.user;
  const salary = await employeeSalaryRepos.findOne({
    where: { employee_id: id, company_id },
  });
  res.status(200).json({
    status: true,
    message: "Employee salary info fetched successfully",
    data: salary,
  });
});

const getSalaryHistory = catchAsync(async (req, res, next) => {
  const { id, company_id } = req.user;
  const thisYear = dayjs().year();
  const year = Number(req.query?.year) || thisYear;

  const records = await salaryHistoryRepos.findAll({
    where: {
      employee_id: id,
      company_id,
      year,
    },
    order: [["month_in_digit", "DESC"]],
    raw: true,
  });
  const salaryHistory = await applyLossOfPay(records, {
    models: db.sequelize.models,
    company_id,
  });
  // Years this employee has pay records for, plus this year
  const recorded = await salaryHistoryRepos.findAll({
    attributes: ["year"],
    where: { employee_id: id, company_id },
    group: ["year"],
    raw: true,
  });
  const years = [...new Set([thisYear, ...recorded.map((row) => row.year)])]
    .filter(Boolean)
    .sort((a, b) => b - a);
  const filteredSalaryHistory = salaryHistory?.map((record) => {
    if (record?.status === "paid") {
      return record;
    } else {
      const { salary_slip, ...rest } = record;
      return rest;
    }
  });
  res.status(200).json({
    status: true,
    message: "Employee salary info fetched successfully",
    data: filteredSalaryHistory,
    years,
  });
});

module.exports = {
  getSalary,
  getSalaryHistory,
};
