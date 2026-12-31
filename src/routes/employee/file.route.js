const dayjs = require("dayjs");
const express = require("express");
const { sendSalarySlip } = require("../../helpers/salarySlip");

const employeeFileRouter = express.Router();

// download my own salary slip (?year=, this year when left out)
employeeFileRouter.get("/download/:month", (req, res) => {
  sendSalarySlip(res, {
    employee_id: req.user.id,
    month: req.params.month,
    year: req.query.year ?? dayjs().year(),
  });
});

module.exports = employeeFileRouter;
