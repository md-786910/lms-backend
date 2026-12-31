const transporter = require("./nodemailer");

// Without a server and a sender address no email can go out
const isMailSetUp = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);

const GOOD_FOR = 60 * 1000;
const BAD_FOR = 10 * 1000;
let last = null;

/** Can the mail server be reached and logged in to? The answer is kept for a short while. */
const mailWorks = async () => {
  if (!transporter || !isMailSetUp()) return false;
  if (!last || Date.now() > last.until) {
    const check = { until: Infinity };
    check.answer = transporter.verify().then(
      () => true,
      (error) => {
        console.error("Mail server check failed:", error.message);
        return false;
      }
    );
    last = check;
    check.until = Date.now() + ((await check.answer) ? GOOD_FOR : BAD_FOR);
  }
  return last.answer;
};

module.exports = { isMailSetUp, mailWorks };
