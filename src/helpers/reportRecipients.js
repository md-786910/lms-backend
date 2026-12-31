const { ROLE } = require("../constants/user");
const { userRepos } = require("../repository/base");

// A company's reports go to that company's own admins
const reportRecipients = async (company_id) => {
  const admins = await userRepos.findAll({
    attributes: ["email"],
    where: { company_id, role: ROLE.ADMIN },
  });
  return admins.map((admin) => admin.email);
};

module.exports = { reportRecipients };
