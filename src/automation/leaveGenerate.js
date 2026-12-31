require("dotenv").config();
const db = require("../models");
const {
  leaveRequestRepos,
  employeeRepos,
  employeLeaveRepos,
  companyRepos,
} = require("../repository/base");
const {
  MONTH_NAMES,
  buildLeaveMonthlySummaryRecords,
  getYearRangeWhere,
} = require("../utils/leaveCarryForward");
const sendEmail = require("../utils/sendMail");
const buildHtmlReport = require("../utils/leaveReportTemplate");
const { getMonthRange } = require("../config/appConfig");
const { reportRecipients } = require("../helpers/reportRecipients");

async function generateApprovedLeaveSummary() {
  try {
    const range = getMonthRange("previous");
    const { monthName, year } = range;

    const companies = await companyRepos.findAll({
      // You can add more filtering here if needed, 
      // e.g., only companies with active subscriptions
    });

    for (const company of companies) {
      console.log(`Processing report for company: ${company.company_name} (ID: ${company.id})`);

      // Leave availed and deduction for the month, using the same carry-forward
      // policy (monthly entitlement, cycle reset) as the app's leave summaries.
      const [employees, employeeLeaves, leaveRequests] = await Promise.all([
        employeeRepos.findAll({
          where: { is_active: true, company_id: company.id },
          attributes: ["id", "first_name", "last_name", "email", "department_id", "date_of_joining"],
        }),
        employeLeaveRepos.findAll({ where: { company_id: company.id } }),
        leaveRequestRepos.findAll({
          where: {
            company_id: company.id,
            status: "approved",
            request_type: "policy",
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
      const monthKey = MONTH_NAMES[range.monthIndex];
      const employeeById = new Map(employees.map((e) => [Number(e.id), e]));
      const results = summaries
        .map((summary) => {
          const employee = employeeById.get(summary.employee_id);
          return {
            employee_id: summary.employee_id,
            first_name: employee?.first_name,
            last_name: employee?.last_name,
            email: employee?.email,
            total_leave: summary[monthKey] || 0,
            leave_availed: summary[monthKey] || 0,
            leave_deduction: summary[`${monthKey}_deduction`] || 0,
          };
        })
        .sort((a, b) => b.leave_availed - a.leave_availed || b.leave_deduction - a.leave_deduction);

      if (results.length === 0) {
        console.log(`No employees found for company ${company.company_name}. Skipping email.`);
        continue;
      }

      const templateRange = {
        monthName: monthName,
        prevYear: year,
      };

      const html = buildHtmlReport(results, templateRange);
      const subject = `Approved Leave Summary – ${monthName} ${year}`;

      const to = await reportRecipients(company.id);
      if (!to.length) {
        console.log(`No admin found for company ${company.company_name}. Skipping email.`);
        continue;
      }

      try {
        await sendEmail({
          to,
          subject,
          html,
        });
        console.log(`Leave report email sent successfully for ${company.company_name}.`);
      } catch (error) {
        // one bad address must not stop the other companies' reports
        console.error(`Leave report not sent for ${company.company_name}:`, error.message);
      }
    }

    console.log("All leave reports processed.");
    process.exit(0);
  } catch (err) {
    console.error("Error generating approved leave summary:", err);
    process.exit(1);
  }
}

generateApprovedLeaveSummary();
