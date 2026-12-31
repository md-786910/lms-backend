/*
 * Every email the app sends, in the Leanport HR look (same colours as the portals and website).
 * Email programs ignore most modern CSS, so this uses tables and inline styles, with a plain
 * colour behind each gradient. Change colours in C, or the frame around all emails in layout().
 */
const BRAND = "Leanport HR";
const FONT = "'Anek Latin','Noto Sans','Segoe UI',Arial,sans-serif";
const C = {
  page: "#f8f6f4",
  card: "#ffffff",
  soft: "#f1ece8",
  line: "#e8e1db",
  ink: "#2a1d17",
  text: "#5e5148",
  muted: "#6f6259",
  orange: "#cf420b",
  orangeInk: "#ad3407",
};
const TONES = {
  ok: { bg: "#dcf3e4", ink: "#17603a", mark: "&#10003;" },
  bad: { bg: "#fde2e7", ink: "#a81338", mark: "&#10005;" },
  wait: { bg: "#fff0c7", ink: "#7a4b00", mark: "" },
};

/* Names, reasons and leave types are typed by people: never let them become HTML */
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

const formatDate = (value) =>
  new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });

const p = (html, style = "") =>
  `<p style="margin:0 0 16px 0; font-size:16px; line-height:25px; color:${C.text}; ${style}">${html}</p>`;

const strong = (value) => `<strong style="color:${C.ink};">${esc(value)}</strong>`;

const chip = (tone, label) => {
  const t = TONES[tone];
  return `<span style="display:inline-block; margin:0 0 18px 0; padding:4px 12px; border-radius:8px; background-color:${t.bg}; color:${t.ink}; font-size:14px; line-height:20px; font-weight:600;">${t.mark ? `${t.mark}&nbsp; ` : ""}${label}</span>`;
};

/** rows: [[label, value]] */
const details = (rows) => `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 24px 0; border-collapse:separate; background-color:${C.page}; border-radius:10px;">
    ${rows
      .map(([label, value], i) => {
        const line = i ? `border-top:1px solid ${C.line};` : "";
        return `<tr>
      <td class="k" width="130" valign="top" style="${line} padding:13px 10px 13px 18px; font-size:15px; line-height:22px; color:${C.muted};">${label}</td>
      <td valign="top" style="${line} padding:13px 18px 13px 10px; font-size:15px; line-height:22px; font-weight:600; color:${C.ink}; word-break:break-word;">${esc(value)}</td>
    </tr>`;
      })
      .join("")}
  </table>`;

const button = (href, label) => `
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 24px 0;">
    <tr>
      <td align="center" bgcolor="${C.orange}" style="border-radius:8px; background-color:${C.orange};">
        <a href="${esc(href)}" target="_blank" style="display:inline-block; padding:13px 26px; border-radius:8px; font-family:${FONT}; font-size:16px; line-height:22px; font-weight:600; color:#ffffff; text-decoration:none;">${label}</a>
      </td>
    </tr>
  </table>`;

const linkFallback = (href) => `
  ${p("If the button doesn’t work, copy and paste this link into your browser:", "margin-bottom:6px; font-size:14px; line-height:21px;")}
  <p style="margin:0 0 20px 0; padding:12px 16px; border-radius:8px; background-color:${C.page}; font-size:13px; line-height:20px; word-break:break-all;"><a href="${esc(href)}" style="color:${C.orangeInk};">${esc(href)}</a></p>`;

const signOff = `<p style="margin:0; font-size:16px; line-height:25px; color:${C.text};">Thank you,<br><strong style="color:${C.ink};">HR Team</strong></p>`;

/**
 * The frame around every email. title and preview are plain text; body is HTML.
 * preview is the line inboxes show next to the subject.
 */
const layout = ({ title, subtitle = "", preview = "", body, footer = "", width = 600 }) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    <title>${esc(title)}</title>
    <style>
      @media only screen and (max-width:600px) {
        .shell { padding:16px 10px !important; }
        .head { padding:22px 20px 24px !important; }
        .title { font-size:24px !important; line-height:30px !important; }
        .body { padding:24px 20px 26px !important; }
        .k { width:92px !important; }
        .stat { display:block !important; width:auto !important; padding:0 0 10px 0 !important; }
        .cell { padding:10px 8px !important; font-size:14px !important; }
      }
    </style>
  </head>
  <body style="margin:0; padding:0; background-color:${C.page}; font-family:${FONT}; -webkit-text-size-adjust:100%;">
    <div style="display:none; max-height:0; overflow:hidden; font-size:1px; line-height:1px; color:${C.page};">${esc(preview)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${C.page}" style="background-color:${C.page}; font-family:${FONT};">
      <tr>
        <td class="shell" align="center" style="padding:36px 16px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:${width}px; border-collapse:separate; background-color:${C.card}; border-radius:14px; overflow:hidden; box-shadow:0 2px 6px -2px rgba(60,35,20,0.08); text-align:left;">
            <tr>
              <td class="head" bgcolor="${C.orange}" style="padding:26px 34px 30px; border-radius:14px 14px 0 0; background-color:${C.orange}; background-image:linear-gradient(105deg,#ad2238,#c63419 48%,#d2430b);">
                <p style="margin:0 0 20px 0; font-size:16px; line-height:22px; font-weight:600; color:#ffffff;">${BRAND}</p>
                <h1 class="title" style="margin:0; font-size:28px; line-height:35px; font-weight:600; color:#ffffff;">${esc(title)}</h1>
                ${subtitle ? `<p style="margin:6px 0 0 0; font-size:14px; line-height:20px; color:#ffffff;">${esc(subtitle)}</p>` : ""}
              </td>
            </tr>
            <tr>
              <td class="body" style="padding:30px 34px 34px;">${body}</td>
            </tr>
          </table>
          <p style="margin:20px 0 0 0; font-size:13px; line-height:20px; color:${C.muted}; text-align:center;">
            ${footer ? `${footer}<br>` : ""}&copy; ${new Date().getFullYear()} ${BRAND}. All rights reserved.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

const fullName = (person) => `${person.first_name} ${person.last_name}`;

/* ------------------------------- the emails ------------------------------- */

const welcomeEmail = ({ employee, companyName, link }) =>
  layout({
    title: `Welcome to ${companyName}`,
    preview: "Your account is ready. Set your password to get started.",
    body: `
      ${p(`Hello ${strong(fullName(employee))},`)}
      ${p("We’re excited to have you on board! Your account has been created successfully. To get started, set your password:")}
      ${button(link, "Set your password")}
      ${linkFallback(link)}
      ${p("We look forward to working with you!")}
      ${p("If you weren’t expecting this account, you can ignore this email.", `margin-bottom:0; font-size:14px; line-height:21px; color:${C.muted};`)}`,
  });

const leaveApprovedEmail = ({ employee, leave, leaveType }) =>
  layout({
    title: "Your leave is approved",
    preview: `${leaveType}, ${formatDate(leave?.start_date)} to ${formatDate(leave?.end_date)}`,
    body: `
      ${chip("ok", "Approved")}
      ${p(`Hi ${strong(fullName(employee))},`)}
      ${p("Your leave request has been approved. Here are the details of your leave:")}
      ${details([
        ["Leave type", leaveType],
        ["Start date", formatDate(leave?.start_date)],
        ["End date", formatDate(leave?.end_date)],
        ["Total days", leave.total_days],
      ])}
      ${p("We hope you enjoy your time off!")}
      ${signOff}`,
  });

const leaveRejectedEmail = ({ employee, leave }) =>
  layout({
    title: "Your leave wasn’t approved",
    preview: `Your request for ${formatDate(leave?.start_date)} to ${formatDate(leave?.end_date)} was rejected.`,
    body: `
      ${chip("bad", "Rejected")}
      ${p(`Hi ${strong(fullName(employee))},`)}
      ${p("We’re sorry to let you know that your leave request has been rejected. Here are the details of your request:")}
      ${details([
        ["Start date", formatDate(leave?.start_date)],
        ["End date", formatDate(leave?.end_date)],
        ["Total days", leave.total_days],
        ["Reason", leave?.rejected_reason || "Not specified"],
      ])}
      ${p("If you have any questions, please contact the HR team.")}
      ${signOff}`,
  });

const leaveRequestedEmail = ({ employee, leaveType, startDate, endDate, totalDays, reason }) =>
  layout({
    title: "We’ve got your leave request",
    preview: `${leaveType}, ${formatDate(startDate)} to ${formatDate(endDate)}. Waiting for approval.`,
    body: `
      ${chip("wait", "Pending")}
      ${p(`Hi ${strong(fullName(employee))},`)}
      ${p(`You have submitted a new ${strong(leaveType)} request. Here are the details:`)}
      ${details([
        ["Start date", formatDate(startDate)],
        ["End date", formatDate(endDate)],
        ["Total days", totalDays],
        ["Reason", reason || "Not specified"],
      ])}
      ${p("Your request is waiting for review by HR or your manager. We’ll email you again once it’s approved or rejected.")}
      ${signOff}`,
  });

const passwordResetEmail = ({ name, link }) =>
  layout({
    title: "Reset your password",
    preview: "Use this link to choose a new password. It works for 1 hour.",
    body: `
      ${p(`Hello ${strong(name || "User")},`)}
      ${p(`We received a request to reset the password for your ${BRAND} account. If this was you, choose a new password here:`)}
      ${button(link, "Reset my password")}
      ${linkFallback(link)}
      ${p(`${strong("Note:")} for your security, this link expires in 1 hour.`)}
      ${p("If you did not request this, you can safely ignore this email.", `margin-bottom:0; font-size:14px; line-height:21px; color:${C.muted};`)}`,
  });

module.exports = {
  C,
  esc,
  layout,
  p,
  strong,
  welcomeEmail,
  leaveApprovedEmail,
  leaveRejectedEmail,
  leaveRequestedEmail,
  passwordResetEmail,
};
