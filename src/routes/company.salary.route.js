const express = require("express");
const {
  salaryDashbaord,
  importSalartCurrentMonth,
  getSalaryHistory,
  generateSalary,
} = require("../controllers/salary.controller");
const dayjs = require("dayjs");
const db = require("../models");
const { applyLossOfPay } = require("../helpers/lossOfPay");
const { salaryHistoryRepos } = require("../repository/base");
const { findSalarySlip } = require("../helpers/salarySlip");
const AppError = require("../utils/appError");

const router = express.Router();

router.get("/", getSalaryHistory);

router.route("/dashboard").get(salaryDashbaord);

router.post("/import-current-salary", importSalartCurrentMonth);

router.post("/generate-salary", generateSalary);

// view salary
router.get("/view", async (req, res, next) => {
  const { company_id } = req.user;
  console.log(req.query);
  if (!req.query) {
    return next(new AppError("body not found", 200));
  }
  const { employee_id, month_in_digit } = req.query;
  const year = Number(req.query.year) || dayjs().year();
  const salary = await salaryHistoryRepos.findOne({
    where: {
      company_id,
      employee_id,
      month_in_digit,
      year,
    },
  });
  if (!salary) {
    return next(new AppError("salary not found", 200));
  }
  // Paid: open the payslip the employee has, not a new one
  const saved =
    salary.status === "paid" &&
    findSalarySlip({
      employee_id: salary.employee_id,
      month: salary.month_in_digit,
      year: salary.year,
    });
  if (saved) {
    res.setHeader("Content-Disposition", "inline; filename=salary.pdf");
    return res.sendFile(saved);
  }
  const [pay] = await applyLossOfPay([salary], {
    models: db.sequelize.models,
    company_id,
  });
  const pdfbuffer = await salaryHistoryRepos.generatePDF({
    pay,
    employee_id,
    company_id,
    month: salary.month_in_digit,
    year: salary.year,
    is_launched: true,
  });
  if (!pdfbuffer) {
    return next(new AppError("Salary not generated", 200));
  }
  // generate pdf here
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", "inline; filename=salary.pdf");
  res.send(pdfbuffer);

  res.end();
});

module.exports = router;
