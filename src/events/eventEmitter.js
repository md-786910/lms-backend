//configure event emitter
const eventObj = require("../events/events");
const EventEmiter = require("events");
const sendEmail = require("../utils/sendMail");
const {
  welcomeEmail,
  leaveApprovedEmail,
  leaveRejectedEmail,
  leaveRequestedEmail,
} = require("../utils/emailTemplates");
const {
  companyRepos,
  employeeRepos,
  leaveRequestRepos,
  userRepos,
  notificationRepos,
} = require("../repository/base");
const eventEmitter = new EventEmiter();

eventEmitter.on(eventObj.ADD_NEW_EMPLOYEE, async (data) => {
  const { employee, token } = data;

  // The invite still goes out if the company name can't be read
  const company = await companyRepos
    .findOne({
      attributes: ["company_name"],
      where: { id: employee.company_id },
      raw: true,
    })
    .catch(() => null);
  const companyName = company?.company_name?.trim() || "the team";

  const html = welcomeEmail({
    employee,
    companyName,
    link: `${process.env.APP_URL}/employee/verify-email?token=${token}`,
  });

  const subject = `🎉 Welcome to ${companyName} – Set Up Your Account`;
  // send email to employee
  await sendEmail({
    to: employee.email,
    subject,
    html,
  });
});

// Approved leave
eventEmitter.on(eventObj.APPROVED_LEAVE, async (data) => {
  const { employee_id, company_id, leave_request_id, leave_type } = data;
  const employee = await employeeRepos.findOne({
    attributes: ["first_name", "last_name", "email"],
    where: {
      company_id,
      id: employee_id,
    },
  });
  const leave = await leaveRequestRepos.findOne({
    where: {
      company_id,
      employee_id,
      id: leave_request_id,
    },
    raw: true,
  });
  const html = leaveApprovedEmail({ employee, leave, leaveType: leave_type });

  const subject = "✅ Leave Request Approved";
  // send email to employee
  await sendEmail({
    to: employee.email,
    subject,
    html,
  });
});

// Reject leave
eventEmitter.on(eventObj.REJECTED_LEAVE, async (data) => {
  const { employee_id, company_id, leave_request_id } = data;
  const employee = await employeeRepos.findOne({
    attributes: ["first_name", "last_name", "email"],
    where: {
      company_id,
      id: employee_id,
    },
  });
  const leave = await leaveRequestRepos.findOne({
    where: {
      company_id,
      employee_id,
      id: leave_request_id,
    },
    raw: true,
  });
  const html = leaveRejectedEmail({ employee, leave });

  const subject = "❌ Leave Request Rejected";
  // send email to employee
  await sendEmail({
    to: employee.email,
    subject,
    html,
  });
});

// request leave by employee
eventEmitter.on(eventObj.LEAVE_REQUEST, async (data) => {
  const {
    employee_id,
    company_id,
    leave_type,
    start_date,
    end_date,
    total_days,
    leave_on,
    reason,
  } = data;
  const employee = await employeeRepos.findOne({
    attributes: ["first_name", "last_name", "email"],
    where: {
      company_id,
      id: employee_id,
    },
  });
  const html = leaveRequestedEmail({
    employee,
    leaveType: leave_type,
    startDate: start_date,
    endDate: end_date,
    totalDays: total_days,
    reason,
  });

  const subject = "📩 New Leave Request";
  // send email to employee
  await sendEmail({
    to: employee.email,
    subject,
    html,
  });
});

// NOTIFUCATION=================================================================
eventEmitter.on(eventObj.LEAVE_REQUEST, async (data) => {
  try {
    const { employee_id, company_id, leave_type } = data;
    const employee = await employeeRepos.findOne({
      attributes: ["first_name", "last_name", "email"],
      where: {
        company_id,
        id: employee_id,
      },
    });
    if (!employee) {
      throw new Error("Employee not found");
    }

    // get all admin user
    const users = await userRepos.findAll({
      attributes: ["id", "email"],
      where: {
        company_id,
        role: "admin",
      },
    });
    for (const user of users) {
      // send notification to admin
      await notificationRepos.notifyUser({
        user_id: user.id,
        company_id,
        title: "leave_request",
        message: `New leave request for ${leave_type} from ${employee.first_name} ${employee.last_name}`,
        role: "admin",
      });
    }
  } catch (error) {
    console.log({ error });
    throw new Error("Error processing leave request event");
  }
});

eventEmitter.on(eventObj.REJECTED_LEAVE, async (data) => {
  try {
    const { employee_id, company_id, leave_request_id } = data;
    const employee = await employeeRepos.findOne({
      attributes: ["first_name", "last_name", "email"],
      where: {
        company_id,
        id: employee_id,
      },
    });
    if (!employee) {
      throw new Error("Employee not found");
    }

    await notificationRepos.notifyUser({
      user_id: employee_id,
      company_id,
      title: "leave_request",
      message: `Your leave request has been rejected`,
      role: "employee",
    });
  } catch (error) {
    throw new Error(error.message);
  }
});

// approve
eventEmitter.on(eventObj.APPROVED_LEAVE, async (data) => {
  try {
    const { employee_id, company_id } = data;
    const employee = await employeeRepos.findOne({
      attributes: ["first_name", "last_name", "email"],
      where: {
        company_id,
        id: employee_id,
      },
    });
    if (!employee) {
      throw new Error("Employee not found");
    }
    await notificationRepos.notifyUser({
      user_id: employee_id,
      company_id,
      title: "leave_request",
      message: `Your leave request has been approved`,
      role: "employee",
    });
  } catch (error) {
    throw new Error(error.message);
  }
});

module.exports = eventEmitter;
