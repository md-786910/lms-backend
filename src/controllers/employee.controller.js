const { STATUS_CODE } = require("../constants/statusCode");
const { Op } = require("sequelize");
const catchAsync = require("../utils/catchAsync");
const AppError = require("../utils/appError");
const {
  employeeRepos,
  departmentRepos,
  designationRepos,
  employeeAddressRepos,
  countryRepos,
  employeeDocumentRepos,
  companyRepos,
  documentCategoryRepos,
  fileRepos,
  EmployeePersonalInformationRepos,
  employeeSalaryRepos,
  employeLeaveRepos,
  leaveRequestRepos,
  activityRepos,
  extraWorkLeaveBalanceRepos,
  userRepos,
} = require("../repository/base");
const { generateToken } = require("../helpers/jwt");
const { endSessions, passwordMark } = require("../helpers/session");
const { disconnectUser } = require("../config/initsocket");
const pick = require("../utils/pick");
const { sendInvite } = require("../helpers/sendInvite");
const initEmployeeLeave = require("../repository/initEmployeeLeave");
const {
  applyTypeBalances,
  buildAggregateLeaveStats,
  buildMonthlyLeaveMap,
  buildTypeBalances,
  getLeaveDayEntries,
  getYearRangeWhere,
  roundLeave,
} = require("../utils/leaveCarryForward");
const {
  POLICY_LEAVE_TYPE,
  getFloatingLeaveSummary,
} = require("../utils/floatingLeave");

const getYearlyLeaveDays = (leave, year) =>
  getLeaveDayEntries(leave).reduce(
    (sum, day) => (day.key.startsWith(`${year}-`) ? sum + day.count : sum),
    0
  );

const getLeaveCycleInfo = (year, cycle) => {
  const isFirstCycle = cycle === "first";
  const cycleStartMonth = isFirstCycle ? 0 : 6;
  const cycleEndMonth = isFirstCycle ? 5 : 11;

  return {
    year,
    cycle,
    cycle_label: isFirstCycle ? "Jan-Jun" : "Jul-Dec",
    cycle_name: isFirstCycle ? "First Cycle" : "Second Cycle",
    startDate: new Date(year, cycleStartMonth, 1),
    endDate: new Date(year, cycleEndMonth + 1, 0, 23, 59, 59, 999),
  };
};

const findOwnEmployee = (id, company_id) =>
  employeeRepos.findOne({ attributes: ["id"], where: { id, company_id } });

// One email, one login: not used by another employee or by an HR user
const isEmailTaken = async (email, exceptEmployeeId = null) => {
  const employee = await employeeRepos.findOne({
    attributes: ["id"],
    where: {
      email,
      ...(exceptEmployeeId && { id: { [Op.ne]: exceptEmployeeId } }),
    },
  });
  return !!(
    employee ||
    (await userRepos.findOne({ attributes: ["id"], where: { email } }))
  );
};

// The only fields each employee form may change
const BASIC_INFO_FIELDS = [
  "first_name",
  "last_name",
  "email",
  "phone_number",
  "gender",
  "martial_status",
  "date_of_joining",
  "date_of_birth",
  "department_id",
  "designation_id",
];
const ADDRESS_FIELDS = ["street", "city", "state", "zip_code", "permanent_address"];
const PERSONAL_FIELDS = [
  "emergency_contact_person",
  "emergency_contact_number",
  "emergency_contact_relationship",
  "blood_group",
  "medical_conditions",
  "hobbies",
  "epf_no",
  "esic_no",
  "pan_no",
  "aadhaar_no",
  "passport_no",
  "uan_no",
];
const SALARY_FIELDS = [
  "base_salary",
  "cca",
  "hra",
  "is_epf_applicable",
  "epf",
  "epf_pension",
  "epf_admin",
  "total_allowance",
  "salary_with_allowance",
  "total_deduction_allowance",
  "payable_salary",
  "bank_account_number",
  "ifsc_code",
  "bank_name",
  "upi_number",
  "effective_date",
];

const createEmployee = catchAsync(async (req, res, next) => {
  const { company_id, country_id = 91 } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employee = req.body;
  if (await isEmailTaken(employee.email)) {
    return next(
      new AppError(
        "This email is already used by another login",
        STATUS_CODE.BAD_REQUEST
      )
    );
  }

  // check employee already exist

  const department = await departmentRepos.findByPk(employee.department_id, {
    attributes: ["prefix"],
    where: {
      company_id,
    },
  });
  const newEmployee = await employeeRepos.create({
    ...pick(employee, [...BASIC_INFO_FIELDS, "alternate_phone_number"]),
    country_id,
    company_id,
  });

  const employee_no = `${department?.prefix ?? "EMP"}-${newEmployee?.id}`;
  newEmployee.employee_no = employee_no;
  await newEmployee.save();

  //@crate token to employe to verifed itself and crate own password
  const token = await generateToken({
    id: newEmployee.id,
    email: newEmployee.email,
    company_id,
    role: "employee",
    purpose: "invite",
    mark: passwordMark(newEmployee),
  });

  // activitu
  await activityRepos.addActivity({
    company_id,
    employee_id: newEmployee.id,
    title: `New employee ${newEmployee.first_name} added`,
    message: "Employee created successfully",
  });

  // add leave to per employee
  console.log("Start init leave for employee default");
  await initEmployeeLeave({
    company_id,
    employee_id: newEmployee.id,
  });

  // Last, so a slow or dead mail server can't leave the employee half set up
  const invite_sent = await sendInvite({ employee: newEmployee, token });

  res.status(STATUS_CODE.CREATED).json({
    success: true,
    message: invite_sent
      ? "Employee added and invitation sent"
      : "Employee added, but the invitation email could not be sent",
    invite_sent,
    data: newEmployee,
  });
});

// resend
const resendInviteEmployee = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employee = await employeeRepos.findOne({ where: { id, company_id } });
  if (!employee) {
    return next(new AppError("Employee not found", STATUS_CODE.BAD_REQUEST));
  }

  //@crate token to employe to verifed itself and crate own password
  const token = await generateToken({
    id,
    email: employee.email,
    company_id,
    role: "employee",
    purpose: "invite",
    mark: passwordMark(employee),
  });

  if (!(await sendInvite({ employee, token }))) {
    return next(
      new AppError(
        "The invitation could not be sent. Email isn't working right now, please try again later.",
        STATUS_CODE.SERVICE_UNAVAILABLE
      )
    );
  }

  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Invite sent successfully",
    data: null,
  });
});

const getAllEmployees = catchAsync(async (req, res, next) => {
  const { is_suspended = false } = req.query;

  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  let employees = await employeeRepos.findAll({
    where: { company_id, is_suspended },
    include: [
      {
        model: departmentRepos,
        as: "department",
      },
      {
        model: designationRepos,
        as: "designation",
      },
      {
        attributes: [
          "id",
          "leave_id",
          "leave_count",
          "leave_type",
          "leave_used",
          "leave_remaing",
        ],
        model: employeLeaveRepos,
        as: "employee_leaves",
      },
      {
        model: employeeAddressRepos,
        as: "address",
      },
      {
        attributes: ["payable_salary"],
        model: employeeSalaryRepos,
        as: "employee_salary",
      },
    ],
    order: [["createdAt", "DESC"]],
  });

  const currentYear = new Date().getFullYear();
  const employeeIds = employees.map((employee) => employee.id);
  const approvedYearlyLeaves =
    employeeIds.length > 0
      ? await leaveRequestRepos.findAll({
          where: {
            company_id,
            employee_id: employeeIds,
            status: "approved",
            request_type: POLICY_LEAVE_TYPE,
            ...getYearRangeWhere(currentYear),
          },
        })
      : [];
  const extraWorkBalances =
    employeeIds.length > 0
      ? await extraWorkLeaveBalanceRepos.findAll({
          where: {
            company_id,
            employee_id: employeeIds,
          },
        })
      : [];
  const extraWorkBalanceByEmployee = extraWorkBalances.reduce((acc, balance) => {
    acc[Number(balance.employee_id)] = {
      total_earned: roundLeave(balance.total_earned),
      total_used: roundLeave(balance.total_used),
      balance: roundLeave(balance.balance),
    };
    return acc;
  }, {});
  const yearlyUsedByEmployee = approvedYearlyLeaves.reduce((acc, leave) => {
    const employeeId = Number(leave.employee_id);
    acc[employeeId] =
      (acc[employeeId] || 0) + getYearlyLeaveDays(leave, currentYear);
    return acc;
  }, {});

  for (const key in employees) {
    employees[key].employee_no = employees[key].employee_no || `EMP-${employees[key].id}`;
    const yearlyUsed = roundLeave(yearlyUsedByEmployee[employees[key].id] || 0);
    const aggregateStats = buildAggregateLeaveStats({
      employee_id: employees[key].id,
      employeeLeaves: employees[key].employee_leaves || [],
      leaveRequests: approvedYearlyLeaves,
      year: currentYear,
      joiningDate: employees[key].date_of_joining,
    });
    // Remaining follows the policy: only the running cycle's balance counts
    // (unused leave resets at the end of June and December).
    employees[key].dataValues.yearly_leave_summary = {
      year: currentYear,
      total: aggregateStats.yearly.total,
      used: yearlyUsed,
      remaining: aggregateStats.yearly.remaining,
    };
    applyTypeBalances(
      employees[key].employee_leaves,
      buildTypeBalances({
        employeeLeaves: employees[key].employee_leaves || [],
        leaveRequests: approvedYearlyLeaves,
        employee_id: employees[key].id,
        joiningDate: employees[key].date_of_joining,
      })
    );
    employees[key].dataValues.cycle_leave_summary = {
      year: aggregateStats.year,
      cycle: aggregateStats.cycle,
      cycle_label: aggregateStats.cycle_label,
      cycle_name: aggregateStats.cycle_name,
      total: aggregateStats.currentCycle.total,
      availed: aggregateStats.currentCycle.availed,
      used: aggregateStats.currentCycle.used,
      remaining: aggregateStats.currentCycle.remaining,
      deduction: aggregateStats.currentCycle.deduction,
    };
    employees[key].dataValues.extra_work_leave_balance =
      extraWorkBalanceByEmployee[employees[key].id] || {
        total_earned: 0,
        total_used: 0,
        balance: 0,
      };
  }

  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employees fetched successfully",
    data: employees,
  });
});

const getEmployeeById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id || company_id == undefined) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employee = await employeeRepos.findOne({
    where: { id, company_id },
    include: [
      {
        model: departmentRepos,
        as: "department",
      },
      {
        model: designationRepos,
        as: "designation",
      },
    ],
  });

  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee fetched successfully",
    data: employee,
  });
});

// suspend employee
const suspendEmployee = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }

  const employee = await employeeRepos.findOne({
    where: { id, company_id },
  });
  if (!employee) {
    return next(
      new AppError(
        "Employee not found with associated company",
        STATUS_CODE.NOT_FOUND
      )
    );
  }
  employee.is_active = false;
  employee.is_suspended = true;
  employee.last_date_of_work = new Date();
  await employee.save();
  await endSessions(employee);
  disconnectUser(`employee_${employee.id}`);
  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee suspended successfully",
    data: employee,
  });
});

const activateSuspendedEmployee = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }

  const employee = await employeeRepos.findOne({
    where: { id, company_id },
  });
  if (!employee) {
    return next(
      new AppError(
        "Employee not found with associated company",
        STATUS_CODE.NOT_FOUND
      )
    );
  }
  employee.is_active = true;
  employee.is_suspended = false;
  employee.last_date_of_work = null;
  await employee.save();
  res.status(STATUS_CODE.OK).json({
    status: true,
    message: "Employee activated successfully",
    data: employee,
  });
});

// basic info,address,documents,personal info ,salary,bank info, etc
const getBasicInfoById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }

  // Fetch basic info logic here
  const employee = await employeeRepos.findOne({
    where: { id, company_id },
    include: [
      {
        model: departmentRepos,
        as: "department",
      },
      {
        model: designationRepos,
        as: "designation",
      },
    ],
  });

  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee basic info fetched successfully",
    data: employee,
  });
});

const updateBasicInfoById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }

  // Only this company's own employee
  const employee = await employeeRepos.findOne({
    attributes: { exclude: ["password"] },
    where: { id, company_id },
  });
  if (!employee) {
    return next(new AppError("Employee not found", STATUS_CODE.NOT_FOUND));
  }
  if (req.body.email !== employee.email && (await isEmailTaken(req.body.email, id))) {
    return next(
      new AppError(
        "This email is already used by another login",
        STATUS_CODE.BAD_REQUEST
      )
    );
  }
  await employee.update(req.body, { fields: BASIC_INFO_FIELDS });

  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee basic info updated successfully",
    data: employee,
  });
});

// upload profile
const uploadProfile = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }

  const employee = await employeeRepos.findOne({
    where: { id, company_id },
  });
  if (!employee) {
    return next(
      new AppError(
        "Employee not found with associated company",
        STATUS_CODE.NOT_FOUND
      )
    );
  }
  employee.profile = req.body?.profile;
  await employee.save();
  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee profile uploaded successfully",
    data: employee,
  });
});

// addresss
const getAddressById = catchAsync(async (req, res, next) => {
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }

  const company = await companyRepos.findOne({
    attributes: ["country_id"],
    where: {
      id: company_id,
    },
  });

  const { id } = req.params;
  const employeeAddress =
    (await employeeAddressRepos.findOne({
      where: {
        company_id,
        employee_id: id,
      },
    })) ?? {};

  employeeAddress["country_id"] = company?.country_id;
  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee address fetched successfully",
    data: employeeAddress,
  });
});

const updateAddressById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }

  const employee = await findOwnEmployee(id, company_id);
  if (!employee) {
    return next(new AppError("Employee not found", STATUS_CODE.NOT_FOUND));
  }

  // Update employee with req.body data
  const addressExist = await employeeAddressRepos.findOne({
    where: {
      company_id,
      employee_id: id,
    },
  });
  if (!addressExist) {
    await employeeAddressRepos.create({
      ...pick(req.body, ADDRESS_FIELDS),
      company_id,
      employee_id: id,
    });
  } else {
    // update
    await employeeAddressRepos.update(
      {
        ...pick(req.body, ADDRESS_FIELDS),
      },
      {
        where: {
          company_id,
          employee_id: id,
        },
      }
    );
  }

  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee basic info updated successfully",
  });
});

// document
const getDocumentById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employeeDocument = await employeeDocumentRepos.findAll({
    where: { employee_id: id, company_id },
    include: [
      {
        model: fileRepos,
        as: "file",
      },
      {
        model: documentCategoryRepos,
        as: "document_category",
      },
    ],
  });
  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee document fetched successfully",
    data: employeeDocument,
  });
});

// upload document
const uploadDocument = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }

  const employee = await findOwnEmployee(id, company_id);
  if (!employee) {
    return next(new AppError("Employee not found", STATUS_CODE.NOT_FOUND));
  }

  const documents = req.body;

  // Only files uploaded by this company
  const fileIds = [...new Set(documents.map((doc) => Number(doc.file_id)))];
  const ownFiles = await fileRepos.count({ where: { id: fileIds, company_id } });
  if (ownFiles !== fileIds.length) {
    return next(
      new AppError("File not found. Please upload it again.", STATUS_CODE.BAD_REQUEST)
    );
  }

  for (const docs of documents) {
    try {
      const employeeDocument = await employeeDocumentRepos.create({
        ...pick(docs, ["document_category_id", "document_number", "file_id"]),
        company_id,
        employee_id: id,
      });
      console.log("creating document ", employeeDocument.id);
    } catch (error) {
      return next(
        new AppError("Error creating document", STATUS_CODE.BAD_REQUEST)
      );
    }
  }

  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee document uploaded successfully",
    data: [],
  });
});

// delete document
const deleteDocumentById = catchAsync(async (req, res, next) => {
  const { id, employee_id } = req.params;
  if (!id || id == undefined || employee_id === undefined) {
    return next(
      new AppError("Document ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employeeDocument = await employeeDocumentRepos.destroy({
    where: { employee_id, id, company_id },
  });
  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee document deleted successfully",
    data: employeeDocument,
  });
});

// personal information
const getPersonalInfoById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employeePersonalInfo = await EmployeePersonalInformationRepos.findOne({
    where: { employee_id: id, company_id },
  });
  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee personal info fetched successfully",
    data: employeePersonalInfo,
  });
});

// update personal info
const updatePersonalInfoById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }

  const employee = await findOwnEmployee(id, company_id);
  if (!employee) {
    return next(new AppError("Employee not found", STATUS_CODE.NOT_FOUND));
  }

  const personalExist = await EmployeePersonalInformationRepos.findOne({
    where: {
      company_id,
      employee_id: id,
    },
  });

  if (!personalExist) {
    await EmployeePersonalInformationRepos.create({
      ...pick(req.body, PERSONAL_FIELDS),
      company_id,
      employee_id: id,
    });
  } else {
    await EmployeePersonalInformationRepos.update(
      {
        ...pick(req.body, PERSONAL_FIELDS),
      },
      {
        where: {
          company_id,
          employee_id: id,
        },
      }
    );
  }

  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee personal info updated successfully",
    data: null,
  });
});

// salary
const getSalaryById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employeeSalary = await employeeSalaryRepos.findOne({
    where: { employee_id: id, company_id },
  });
  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee salary fetched successfully",
    data: employeeSalary,
  });
});

const updateSalaryById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employee = await findOwnEmployee(id, company_id);
  if (!employee) {
    return next(new AppError("Employee not found", STATUS_CODE.NOT_FOUND));
  }

  const salaryExist = await employeeSalaryRepos.findOne({
    where: {
      company_id,
      employee_id: id,
    },
  });
  if (!salaryExist) {
    await employeeSalaryRepos.create({
      ...pick(req.body, SALARY_FIELDS),
      bonus: Number(req.body.bonus),
      company_id,
      employee_id: id,
    });
  } else {
    await employeeSalaryRepos.update(
      {
        ...pick(req.body, SALARY_FIELDS),
        bonus: Number(req.body.bonus),
      },
      {
        where: {
          company_id,
          employee_id: id,
        },
      }
    );
  }
  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee salary updated successfully",
    data: null,
  });
});

// Leave
const getLeaveById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employeeLeave = await employeLeaveRepos.findAll({
    attributes: [
      "id",
      "leave_id",
      "leave_count",
      "leave_type",
      "leave_used",
      "leave_remaing",
    ],
    where: { employee_id: id, company_id },
    order: [["id", "ASC"]],
  });

  const currentYear = new Date().getFullYear();
  const firstCycleInfo = getLeaveCycleInfo(currentYear, "first");
  const secondCycleInfo = getLeaveCycleInfo(currentYear, "second");

  const approvedYearlyLeaves = await leaveRequestRepos.findAll({
    where: {
      company_id,
      employee_id: id,
      status: "approved",
      ...getYearRangeWhere(currentYear),
    },
  });
  const monthlyByEmployeeAndType = buildMonthlyLeaveMap(
    approvedYearlyLeaves,
    currentYear
  );
  const monthlyByType = monthlyByEmployeeAndType[Number(id)] || {};
  const employeeRecord = await employeeRepos.findOne({
    where: { id, company_id },
    attributes: ["date_of_joining"],
  });
  const joiningDate = employeeRecord?.date_of_joining;

  const aggregateStats = buildAggregateLeaveStats({
    employee_id: id,
    employeeLeaves: employeeLeave,
    leaveRequests: approvedYearlyLeaves,
    year: currentYear,
    joiningDate,
  });
  applyTypeBalances(
    employeeLeave,
    buildTypeBalances({
      employeeLeaves: employeeLeave,
      leaveRequests: approvedYearlyLeaves,
      employee_id: id,
      joiningDate,
    })
  );

  employeeLeave.forEach((leave) => {
    const leaveId = Number(leave.leave_id);
    const annualTotal = Number(leave.leave_count || 0);
    const monthlyAvailed = monthlyByType[leaveId] || Array(12).fill(0);
    const firstCycleAvailed = roundLeave(
      monthlyAvailed
        .slice(firstCycleInfo.startDate.getMonth(), firstCycleInfo.endDate.getMonth() + 1)
        .reduce((sum, value) => sum + Number(value || 0), 0)
    );
    const secondCycleAvailed = roundLeave(
      monthlyAvailed
        .slice(secondCycleInfo.startDate.getMonth(), secondCycleInfo.endDate.getMonth() + 1)
        .reduce((sum, value) => sum + Number(value || 0), 0)
    );
    const currentCycleAvailed =
      aggregateStats.cycle === "first" ? firstCycleAvailed : secondCycleAvailed;
    const yearlyAvailedForType = roundLeave(
      firstCycleAvailed + secondCycleAvailed
    );

    leave.dataValues.yearly_total = roundLeave(annualTotal);
    leave.dataValues.yearly_availed = yearlyAvailedForType;
    leave.dataValues.yearly_used = yearlyAvailedForType;
    leave.dataValues.yearly_remaining = null;
    leave.dataValues.yearly_deduction = null;
    leave.dataValues.cycle_total = null;
    leave.dataValues.cycle_availed = currentCycleAvailed;
    leave.dataValues.cycle_used = currentCycleAvailed;
    leave.dataValues.cycle_remaining = null;
    leave.dataValues.cycle_deduction = null;
    leave.dataValues.cycle = aggregateStats.cycle;
    leave.dataValues.cycle_label = aggregateStats.cycle_label;
    leave.dataValues.cycle_name = aggregateStats.cycle_name;
    leave.dataValues.first_cycle_total = null;
    leave.dataValues.first_cycle_availed = firstCycleAvailed;
    leave.dataValues.first_cycle_used = firstCycleAvailed;
    leave.dataValues.first_cycle_remaining = null;
    leave.dataValues.first_cycle_deduction = null;
    leave.dataValues.first_cycle_label = firstCycleInfo.cycle_label;
    leave.dataValues.first_cycle_name = firstCycleInfo.cycle_name;
    leave.dataValues.second_cycle_total = null;
    leave.dataValues.second_cycle_availed = secondCycleAvailed;
    leave.dataValues.second_cycle_used = secondCycleAvailed;
    leave.dataValues.second_cycle_remaining = null;
    leave.dataValues.second_cycle_deduction = null;
    leave.dataValues.second_cycle_label = secondCycleInfo.cycle_label;
    leave.dataValues.second_cycle_name = secondCycleInfo.cycle_name;
  });

  const yearly_leave_summary = {
    year: currentYear,
    total: aggregateStats.yearly.total,
    availed: aggregateStats.yearly.availed,
    used: aggregateStats.yearly.used,
    remaining: aggregateStats.yearly.remaining,
    deduction: aggregateStats.yearly.deduction,
  };
  const cycle_leave_summary = {
    year: aggregateStats.year,
    cycle: aggregateStats.cycle,
    cycle_label: aggregateStats.cycle_label,
    cycle_name: aggregateStats.cycle_name,
    total: aggregateStats.currentCycle.total,
    availed: aggregateStats.currentCycle.availed,
    used: aggregateStats.currentCycle.used,
    remaining: aggregateStats.currentCycle.remaining,
    deduction: aggregateStats.currentCycle.deduction,
  };
  const first_cycle_leave_summary = {
    year: aggregateStats.year,
    cycle: "first",
    cycle_label: "Jan-Jun",
    cycle_name: "First Cycle",
    total: aggregateStats.firstCycle.total,
    availed: aggregateStats.firstCycle.availed,
    used: aggregateStats.firstCycle.used,
    remaining: aggregateStats.firstCycle.remaining,
    deduction: aggregateStats.firstCycle.deduction,
    deduction_months: aggregateStats.firstCycle.deduction_months,
  };
  const second_cycle_leave_summary = {
    year: aggregateStats.year,
    cycle: "second",
    cycle_label: "Jul-Dec",
    cycle_name: "Second Cycle",
    total: aggregateStats.secondCycle.total,
    availed: aggregateStats.secondCycle.availed,
    used: aggregateStats.secondCycle.used,
    remaining: aggregateStats.secondCycle.remaining,
    deduction: aggregateStats.secondCycle.deduction,
    deduction_months: aggregateStats.secondCycle.deduction_months,
  };
  const floating_leave_summary = await getFloatingLeaveSummary({
    leaveRequestRepos,
    company_id,
    employee_id: id,
    year: currentYear,
  });

  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee leave fetched successfully",
    data: employeeLeave,
    yearly_leave_summary,
    cycle_leave_summary,
    first_cycle_leave_summary,
    second_cycle_leave_summary,
    floating_leave_summary,
  });
});

//update employee leave
const updateEmployeeLeaveById = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  if (!id || id == undefined) {
    return next(
      new AppError("Employee ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const { company_id } = req.user;
  if (!company_id) {
    return next(
      new AppError("Company ID is required", STATUS_CODE.BAD_REQUEST)
    );
  }
  const employeLeaves = req.body;
  for (leave of employeLeaves) {
    const {
      id: leave_id,
      leave_balance_to_add = 0,
      leave_balance_to_subtract = 0,
    } = leave;
    const getEmpLeave = await employeLeaveRepos.findOne({
      where: { employee_id: id, company_id, id: leave_id },
      raw: true,
    });

    if (!getEmpLeave) {
      return next(
        new AppError("employee leave not found", STATUS_CODE.BAD_REQUEST)
      );
    }

    if (getEmpLeave) {
      // update new count
      // Number(), not parseInt(): half days (0.5) must not be truncated.
      const new_update_leave = roundLeave(
        Number(getEmpLeave?.leave_remaing || 0) + Number(leave_balance_to_add || 0)
      );
      const new_update_leave_sub = roundLeave(
        Number(getEmpLeave?.leave_used || 0) + Number(leave_balance_to_subtract || 0)
      );
      if (Number.isNaN(new_update_leave) || Number.isNaN(new_update_leave_sub)) {
        return next(
          new AppError("Leave adjustment must be a number", STATUS_CODE.BAD_REQUEST)
        );
      }

      if (new_update_leave < 0 || new_update_leave_sub < 0) {
        return next(
          new AppError(
            `Leave count can't be less than 0 for ${getEmpLeave?.leave_type}`,
            STATUS_CODE.BAD_REQUEST
          )
        );
      }

      if (leave_balance_to_add != 0) {
        await employeLeaveRepos.update(
          { leave_remaing: new_update_leave },
          { where: { employee_id: id, company_id, id: leave_id } }
        );
      }
      if (Math.abs(leave_balance_to_subtract) != 0) {
        await employeLeaveRepos.update(
          { leave_used: new_update_leave_sub },
          { where: { employee_id: id, company_id, id: leave_id } }
        );
      }
    }
  }
  res.status(STATUS_CODE.OK).json({
    success: true,
    message: "Employee leave updated successfully",
    data: null,
  });
});

module.exports = {
  resendInviteEmployee,
  uploadProfile,
  getLeaveById,
  updateEmployeeLeaveById,
  createEmployee,
  getAllEmployees,
  getEmployeeById,
  suspendEmployee,
  getBasicInfoById,
  updateBasicInfoById,
  getAddressById,
  updateAddressById,

  getDocumentById,
  uploadDocument,
  deleteDocumentById,

  getPersonalInfoById,
  updatePersonalInfoById,

  getSalaryById,
  updateSalaryById,
  activateSuspendedEmployee,
};
