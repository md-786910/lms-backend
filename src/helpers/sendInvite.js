const sendEmail = require("../utils/sendMail");
const { welcomeEmail } = require("../utils/emailTemplates");
const { companyRepos } = require("../repository/base");

/** Emails the set-up link to a new employee. Answers whether it was handed to the mail server. */
const sendInvite = async ({ employee, token }) => {
  // The invite still goes out if the company name can't be read
  const company = await companyRepos
    .findOne({
      attributes: ["company_name"],
      where: { id: employee.company_id },
      raw: true,
    })
    .catch(() => null);
  const companyName = company?.company_name?.trim() || "the team";

  try {
    await sendEmail({
      to: employee.email,
      subject: `🎉 Welcome to ${companyName} – Set Up Your Account`,
      html: welcomeEmail({
        employee,
        companyName,
        link: `${process.env.APP_URL}/employee/verify-email?token=${token}`,
      }),
    });
    return true;
  } catch (error) {
    return false; // already logged by sendEmail
  }
};

module.exports = { sendInvite };
