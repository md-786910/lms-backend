const { ENV_VARIABLE } = require("../constants/env");
const transporter = require("./nodemailer");
const { isMailSetUp } = require("./mailStatus");

async function sendEmail({ to, subject, html, from = ENV_VARIABLE.SMTP_USER }) {
  // Fail loudly: callers must not report an email as sent when it wasn't
  if (!transporter || !isMailSetUp()) {
    console.error("❌ Email not sent: SMTP_HOST and SMTP_USER are not set in .env");
    throw new Error("Email is not set up on this server");
  }

  //   process html with corect data mapping
  try {
    const info = await transporter.sendMail({
      from:
        `Leanport LMS <${from}>` ||
        `"MyApp Support" <${ENV_VARIABLE.SMTP_USER}>`,
      to,
      subject,
      html,
    });
    console.log("mail sended to ", to);
    return true;
  } catch (error) {
    console.error(`❌ Failed to send email to ${to}:`, error.message);
    throw error;
  }
}

module.exports = sendEmail;
