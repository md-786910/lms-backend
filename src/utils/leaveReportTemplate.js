const { C, esc, layout, p, strong } = require("./emailTemplates");

const getNumber = (row, key) => {
  if (row?.get) {
    return parseFloat(row.get(key) || 0);
  }
  return parseFloat(row?.[key] || 0);
};

const formatLeave = (value) => Number(value || 0).toFixed(1);

function buildHtmlReport(results, { monthName, prevYear }) {
  const title = `Approved Leave Summary - ${monthName} ${prevYear}`;
  const generatedAt = new Date().toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const totalEmployees = results.filter((row) => getNumber(row, "leave_availed") > 0).length;
  const totalLeaveAvailed = results.reduce((sum, row) => sum + getNumber(row, "leave_availed"), 0);
  const totalLeaveDeduction = results.reduce(
    (sum, row) => sum + getNumber(row, "leave_deduction"),
    0
  );

  const period = `${monthName} ${prevYear}`;
  const line = `border-top:1px solid ${C.line};`;

  const stat = (label, value, bg, ink, pad) => `
    <td class="stat" width="33.33%" valign="top" style="padding:${pad};">
      <div style="padding:14px 16px; border-radius:10px; background-color:${bg};">
        <div style="font-size:14px; line-height:19px; color:${ink};">${label}</div>
        <div style="margin-top:3px; font-size:27px; line-height:33px; font-weight:600; color:${ink};">${value}</div>
      </div>
    </td>`;

  const head = (label, align) =>
    `<th class="cell" align="${align}" style="padding:12px 16px; font-size:14px; line-height:19px; font-weight:600; color:${C.muted}; text-align:${align};">${label}</th>`;

  const rowsHtml = results.length
    ? results
        .map((row) => {
          const fullName =
            `${row.first_name || ""} ${row.last_name || ""}`.trim() || `#${row.employee_id || row.id}`;
          const availed = formatLeave(row.leave_availed ?? row.total_leave);
          const deduction = formatLeave(row.leave_deduction);
          const cell = `${line} padding:12px 16px; font-size:15px; line-height:21px;`;

          return `
            <tr>
              <td class="cell" style="${cell} color:${C.ink};">${esc(fullName)}</td>
              <td class="cell" align="right" style="${cell} font-weight:600; color:${C.ink}; white-space:nowrap;">${availed}</td>
              <td class="cell" align="right" style="${cell} font-weight:600; color:${Number(deduction) ? "#a81338" : C.muted}; white-space:nowrap;">${deduction}</td>
            </tr>`;
        })
        .join("")
    : `
      <tr>
        <td colspan="3" align="center" style="${line} padding:20px 16px; font-size:15px; line-height:21px; color:${C.muted};">No leave data available for ${period}.</td>
      </tr>`;

  return layout({
    title,
    subtitle: `Generated on ${generatedAt}`,
    preview: `${totalEmployees} employees on leave, ${formatLeave(totalLeaveAvailed)} days taken, ${formatLeave(totalLeaveDeduction)} deducted.`,
    width: 720,
    footer: "This email was generated automatically.",
    body: `
      ${p(`Here is the leave taken and leave deducted for each person in ${strong(period)}.`)}
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 20px 0;">
        <tr>
          ${stat("Employees", totalEmployees, C.soft, C.ink, "0 8px 0 0")}
          ${stat("Leave availed", formatLeave(totalLeaveAvailed), "#d9f0ed", "#0b5f5a", "0 4px")}
          ${stat("Leave deduction", formatLeave(totalLeaveDeduction), "#fde2e7", "#a81338", "0 0 0 8px")}
        </tr>
      </table>
      <table width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate; background-color:${C.page}; border-radius:10px;">
        <thead>
          <tr>${head("Employee name", "left")}${head("Leave availed", "right")}${head("Leave deduction", "right")}</tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>`,
  });
}

module.exports = buildHtmlReport;
