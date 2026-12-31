const crypto = require("crypto");
const { Op } = require("sequelize");
const { ROLE } = require("../constants/user");
const {
  userRepos,
  userSessionRepos,
  employeeRepos,
} = require("../repository/base");
const { verifyToken } = require("./jwt");

const bearerToken = (req) =>
  (req.header("authorization") || "").split("Bearer ")[1] || null;

// Who this login token belongs to, or null when it is logged out, suspended or deleted
const accountFromToken = async (token) => {
  if (!token) return null;
  const { sub } = verifyToken(token);
  const session = await userSessionRepos.findOne({ where: { token } });
  if (!session || !sub?.id || !sub?.company_id) return null;

  const where = { id: sub.id, company_id: sub.company_id };
  if (sub.role === ROLE.EMPLOYEE) {
    const employee = await employeeRepos.findOne({ where });
    return employee && !employee.is_suspended ? employee : null;
  }
  return userRepos.findOne({ where });
};

// Logs an account out everywhere, except the session named in keepToken
const endSessions = async ({ id, role }, keepToken = null) => {
  const owner = role === ROLE.EMPLOYEE ? { employee_id: id } : { user_id: id };
  await userSessionRepos.destroy({
    where: { ...owner, ...(keepToken && { token: { [Op.ne]: keepToken } }) },
  });
};

// Goes into email links. It changes with the password, so a used link stops working.
const passwordMark = (account) =>
  crypto
    .createHash("sha256")
    .update(account.password || "none")
    .digest("hex")
    .slice(0, 16);

module.exports = { accountFromToken, bearerToken, endSessions, passwordMark };
