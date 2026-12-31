const { STATUS_CODE } = require("../constants/statusCode");
const { ROLE } = require("../constants/user");
const {
  verifyHashPassword,
  generateToken,
  verifyToken,
  hashPassword,
} = require("../helpers/jwt");
const {
  userRepos,
  companyRepos,
  userSessionRepos,
  employeeRepos,
} = require("../repository/base");
const AppError = require("../utils/appError");
const catchAsync = require("../utils/catchAsync");
const sendEmail = require("../utils/sendMail");
const { mailWorks } = require("../utils/mailStatus");
const { passwordResetEmail } = require("../utils/emailTemplates");
const pick = require("../utils/pick");
const { countAttempt, forgiveAttempt } = require("../helpers/attemptLimit");
const { bearerToken, endSessions, passwordMark } = require("../helpers/session");
const { disconnectUser } = require("../config/initsocket");

// Compared when the email is unknown, so the answer takes equally long
const NO_ACCOUNT_HASH = hashPassword(require("crypto").randomBytes(16).toString("hex"));
const isHr = (role) => role === ROLE.ADMIN || role === ROLE.LIGHT_ADMIN;

// The same email can belong to an employee and to an HR user
async function findAccounts(email) {
  const [employees, users] = await Promise.all([
    employeeRepos.findAll({ where: { email }, raw: true }),
    userRepos.findAll({ where: { email }, raw: true }),
  ]);
  return [...employees, ...users];
}

const loginUser = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;
  const accountKey = `login:${email.toLowerCase()}`;
  const ipKey = `login-ip:${req.ip}`;
  countAttempt({ [accountKey]: 10, [ipKey]: 100 });

  // the account whose password matches
  let user = null;
  const accounts = (await findAccounts(email)).filter((account) => account.password);
  for (const account of accounts) {
    if (await verifyHashPassword(password, account.password)) {
      user = account;
      break;
    }
  }
  if (!accounts.length) await verifyHashPassword(password, await NO_ACCOUNT_HASH);
  if (!user) {
    return next(
      new AppError("Incorrect email or password", STATUS_CODE.BAD_REQUEST)
    );
  }
  forgiveAttempt(accountKey, ipKey);

  //   check admin or employe with company contains email
  const company = await companyRepos.findOne({
    attributes: ["id", "company_name", "logo"],
    where: {
      id: user.company_id,
    },
    raw: true,
  });
  if (!company) {
    return next(new AppError("Company not found", STATUS_CODE.NOT_FOUND));
  }
  if (user.role === ROLE.ADMIN) {
    user = { ...user, company_id: company.id };
  } else if (user.role === ROLE.EMPLOYEE) {
    // check employe suspend or not
    if (user.is_suspended) {
      return next(
        new AppError(
          "Your account is suspended.Please contact to admin",
          STATUS_CODE.BAD_REQUEST
        )
      );
    }
    user = { ...user, company_id: user.company_id };
  } else {
    //skip
  }

  //   generare token
  const token = await generateToken({
    id: user.id,
    email: user.email,
    company_id: user.company_id,
    role: user.role,
  });

  await userSessionRepos.create({
    user_id: isHr(user.role) ? user.id : null,
    token,
    employee_id: user.role === ROLE.EMPLOYEE ? user.id : null,
  });

  const { password: _hash, password_without_hash: _plain, ...safeUser } = user;
  return res.status(STATUS_CODE.CREATED).json({
    status: true,
    message: "user login successfully",
    data: {
      user: { ...safeUser, ...company },
      token,
    },
  });
});

const forgotPasswordUser = catchAsync(async (req, res, next) => {
  const { email } = req.body;
  countAttempt({
    [`forgot:${email.toLowerCase()}`]: 5,
    [`forgot-ip:${req.ip}`]: 50,
  });

  // Checked before looking for the account, so everyone gets the same answer
  if (!(await mailWorks())) {
    return next(
      new AppError(
        "We can't send emails right now, so no reset link was sent. Please try again later or ask your HR team.",
        STATUS_CODE.SERVICE_UNAVAILABLE
      )
    );
  }

  const accounts = (await findAccounts(email)).filter((account) => !account.is_suspended);
  for (const user of accounts) {
    const token = await generateToken(
      {
        id: user.id,
        email: user.email,
        company_id: user.company_id,
        role: user.role,
        purpose: "reset",
        mark: passwordMark(user),
      },
      "1h"
    );
    // Not awaited: the answer must not show whether the email has an account
    sendEmail({
      to: user.email,
      subject: "Reset password for lms account",
      html: passwordResetEmail({
        name: [user.first_name, user.last_name].filter(Boolean).join(" "),
        link: `${process.env.APP_URL}/reset-password?token=${token}`,
      }),
    }).catch((error) => console.error("Reset email not sent:", error.message));
  }

  res.status(STATUS_CODE.OK).json({
    status: true,
    message: "If this email has an account, we've sent a link to reset the password.",
    data: null,
  });
});

const LINK_EXPIRED = "This link has expired or was already used. Please ask for a new one.";

// What an emailed link says, or null when it is not a valid link of this kind
const readLink = (token, purpose) => {
  try {
    const { sub } = verifyToken(token);
    return sub?.purpose === purpose ? sub : null;
  } catch (error) {
    return null;
  }
};

const resetPasswordUser = catchAsync(async (req, res, next) => {
  const { password, token } = req.body;
  // validate token
  const link = readLink(token, "reset");
  const repo = isHr(link?.role) ? userRepos : employeeRepos;
  const account =
    link &&
    (await repo.findOne({ where: { id: link.id, company_id: link.company_id } }));
  if (!account || account.is_suspended || link.mark !== passwordMark(account)) {
    return next(new AppError(LINK_EXPIRED, STATUS_CODE.BAD_REQUEST));
  }
  account.password = await hashPassword(password);
  if (isHr(account.role)) account.password_without_hash = null;
  await account.save();
  await endSessions(account);
  disconnectUser(`${account.role}_${account.id}`);

  res.status(STATUS_CODE.OK).json({
    status: true,
    message: "Password reset successfully",
  });
});

const verifyEmployeeCreatePassword = catchAsync(async (req, res, next) => {
  const { password, token } = req.body;
  const link = readLink(token, "invite");
  if (!link) return next(new AppError(LINK_EXPIRED, STATUS_CODE.BAD_REQUEST));
  if (link.role === ROLE.EMPLOYEE) {
    // check userId exist or not
    const employee = await employeeRepos.findOne({
      where: {
        id: link.id,
        company_id: link.company_id,
      },
    });
    if (!employee) {
      return next(
        new AppError(
          "email is not associated with employee",
          STATUS_CODE.NOT_FOUND
        )
      );
    }
    if (link.mark !== passwordMark(employee)) {
      return next(new AppError(LINK_EXPIRED, STATUS_CODE.BAD_REQUEST));
    }
    employee.password = await hashPassword(password);
    employee.is_email_verified = true;
    employee.is_password_created = true;
    await employee.save();
    await endSessions(employee);
  } else {
    return next(
      new AppError("User not associated with employee", STATUS_CODE.NOT_FOUND)
    );
  }
  res.status(STATUS_CODE.OK).json({
    status: true,
    message: "Your password has been created successfully",
  });
});

const addNewUser = catchAsync(async (req, res, next) => {
  if (!req.user) {
    return next(
      new AppError(
        "Please login with correct credential to add new user",
        STATUS_CODE.NOT_FOUND
      )
    );
  }

  const { company_id, role } = req.user;
  if (role !== ROLE.ADMIN) {
    return next(
      new AppError(
        "You are not authorized to add new user",
        STATUS_CODE.NOT_FOUND
      )
    );
  }
  // check email is already exist or not
  const { email, password } = req.body;
  if ((await findAccounts(email)).length) {
    return next(
      new AppError(
        "User with this email already exist",
        STATUS_CODE.BAD_REQUEST
      )
    );
  }
  const hashPass = await hashPassword(password);
  const user = await userRepos.create({
    ...pick(req.body, ["email", "first_name", "last_name", "phone_number"]),
    password: hashPass,
    password_without_hash: null,
    role: ROLE.LIGHT_ADMIN,
    company_id,
  });
  res.status(STATUS_CODE.CREATED).json({
    status: true,
    message: "User created successfully",
    data: user,
  });
});

// get all user
const getAllUser = catchAsync(async (req, res, next) => {
  const { company_id, role } = req.user;
  if (role !== ROLE.ADMIN) {
    return next(
      new AppError("You are not authorized to view users", STATUS_CODE.FORBIDDEN)
    );
  }
  const users = await userRepos.findAll({
    attributes: [
      "id",
      "email",
      "first_name",
      "last_name",
      "phone_number",
      "role",
    ],
    where: {
      company_id,
      role: ROLE.LIGHT_ADMIN,
    },
    order: [["createdAt", "DESC"]],
  });
  res.status(STATUS_CODE.OK).json({
    status: true,
    message: "User fetched successfully",
    data: users,
  });
});

const deleteNewUser = catchAsync(async (req, res, next) => {
  const { company_id, role } = req.user;
  if (role !== ROLE.ADMIN) {
    return next(
      new AppError(
        "You are not authorized to delete user",
        STATUS_CODE.NOT_FOUND
      )
    );
  }
  const { id } = req.params;
  if (!id) {
    return next(new AppError("User id not found", STATUS_CODE.NOT_FOUND));
  }

  const user = await userRepos.findOne({
    where: {
      company_id,
      id,
    },
  });
  if (!user) {
    return next(new AppError("User not found", STATUS_CODE.NOT_FOUND));
  }
  // delete
  await user.destroy();
  await endSessions(user);
  disconnectUser(`${user.role}_${user.id}`);

  res.status(STATUS_CODE.OK).json({
    status: true,
    message: "User deleted successfully",
  });
});

const changePassword = catchAsync(async (req, res, next) => {
  const { password, current_password } = req.body;
  const { id, role, company_id } = req.user;

  const attemptKey = `change:${role}_${id}`;
  countAttempt({ [attemptKey]: 10 });
  if (!(await verifyHashPassword(current_password, req.user.password))) {
    return next(
      new AppError("Your current password is incorrect", STATUS_CODE.BAD_REQUEST)
    );
  }
  forgiveAttempt(attemptKey);

  const hashPass = await hashPassword(password);

  if (isHr(role)) {
    await userRepos.update(
      {
        password: hashPass,
        password_without_hash: null,
      },
      {
        where: {
          id,
          company_id,
        },
      }
    );
  } else if (role === ROLE.EMPLOYEE) {
    await employeeRepos.update(
      {
        password: hashPass,
      },
      {
        where: {
          id,
          company_id,
        },
      }
    );
  }

  // log out every other device
  await endSessions(req.user, bearerToken(req));

  res.status(STATUS_CODE.OK).json({
    status: true,
    message: "Password changed successfully",
  });
});

module.exports = {
  addNewUser,
  loginUser,
  forgotPasswordUser,
  resetPasswordUser,
  verifyEmployeeCreatePassword,
  getAllUser,
  deleteNewUser,
  changePassword,
};
