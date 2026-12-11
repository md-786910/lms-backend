const dayjs = require("dayjs");
const express = require("express");
const path = require("path");
const fs = require("fs");
const year = dayjs().year();
const employeeFileRouter = express.Router();
const month_in_digit = dayjs().month() + 1;
// download file
employeeFileRouter.get("/download/:month", (req, res) => {
  let { month } = req.params;
  if (!month) {
    month = month_in_digit;
  }
  // only a plain month number may reach the filesystem path (no "../")
  if (!/^\d{1,2}$/.test(String(month))) {
    return res.status(400).json({ error: "Invalid month" });
  }
  const { id: employee_id } = req.user;
  const fileName = "salary_slip.pdf";

  // Construct file path
  const folderPath = path.join(
    __dirname,
    "../../document",
    String(year),
    String(employee_id),
    String(month)
  );
  console.log({ employee_id, month, folderPath });
  const filePath = path.join(folderPath, fileName);
  console.log({ filePath });

  // Check if file exists
  fs.access(filePath, fs.constants.F_OK, (err) => {
    if (err) {
      console.log({ err });
      return res.status(404).json({ error: "File not found" });
    }

    // Stream file as download
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.download(filePath, fileName, (err) => {
      if (err) {
        console.error("Error sending file:", err);
        res.status(500).send("Error downloading file");
      }
    });
  });
});

module.exports = employeeFileRouter;
