const fs = require("fs");
const path = require("path");
const { STATUS_CODE } = require("../constants/statusCode");

const FILE_NAME = "salary_slip.pdf";
const isWhole = (value, min, max) =>
  /^\d+$/.test(String(value)) && Number(value) >= min && Number(value) <= max;

// The saved slip's path, or null.  Only plain numbers are accepted, so the path can't point anywhere else.
const findSalarySlip = ({ employee_id, month, year }) => {
  if (!isWhole(employee_id, 1, 1e9) || !isWhole(month, 1, 12) || !isWhole(year, 2000, 2100)) {
    return null;
  }
  const filePath = path.join(
    __dirname,
    "../document",
    String(Number(year)),
    String(Number(employee_id)),
    String(Number(month)),
    FILE_NAME
  );
  return fs.existsSync(filePath) ? filePath : null;
};

const sendSalarySlip = (res, slip) => {
  const filePath = findSalarySlip(slip);
  if (!filePath) {
    return res.status(STATUS_CODE.NOT_FOUND).json({ error: "File not found" });
  }
  res.download(filePath, FILE_NAME, (err) => {
    if (!err) return;
    console.error("Error sending file:", err.message);
    if (!res.headersSent) res.status(500).send("Error downloading file");
  });
};

module.exports = { findSalarySlip, sendSalarySlip };
