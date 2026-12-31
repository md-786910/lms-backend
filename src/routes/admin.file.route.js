const express = require("express");
const { employeeRepos } = require("../repository/base");
const { STATUS_CODE } = require("../constants/statusCode");
const catchAsync = require("../utils/catchAsync");
const { sendSalarySlip } = require("../helpers/salarySlip");

const adminFileRouter = express.Router();

// download the salary slip of an employee of this company
adminFileRouter.get(
  "/download/employee/:id/month/:month/year/:year",
  catchAsync(async (req, res) => {
    const { id, month, year } = req.params;
    const employee =
      /^\d{1,9}$/.test(id) &&
      (await employeeRepos.findOne({
        attributes: ["id"],
        where: { id, company_id: req.user.company_id },
      }));
    if (!employee) {
      return res.status(STATUS_CODE.NOT_FOUND).json({ error: "File not found" });
    }
    sendSalarySlip(res, { employee_id: employee.id, month, year });
  })
);

module.exports = adminFileRouter;
