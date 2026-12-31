// models/Prefix.js
const { Model } = require("sequelize");
const { TABLE_MODEL_MAPPING, TABLE_NAME } = require("../constants/table");
const dayjs = require("dayjs");
const {
  convertToDate,
  formatPrice,
  numberToWords,
} = require("../config/appConfig");
const Pdf = require("../config/Pdf");
const { companyLogo } = require("../helpers/companyLogo");
module.exports = (sequelize, DataTypes) => {
  class SalaryHistory extends Model {
    static associate(models) {
      this.hasOne(models[TABLE_MODEL_MAPPING[TABLE_NAME.EMPLOYEE]], {
        foreignKey: "id",
        sourceKey: "employee_id",
        as: "employee",
      });
    }

    // generate pdf for one month's `pay` (a row from helpers/lossOfPay); is_launched only previews it and tells nobody
    static async generatePDF(data) {
      const {
        pay,
        employee_id,
        company_id,
        month: current_month = dayjs().month() + 1,
        year = dayjs().year(),
        is_launched = false,
      } = data;
      const period = dayjs(new Date(year, current_month - 1, 1));
      const pay_period = period.format("MMMM YYYY");
      const pay_date = convertToDate(new Date());
      const month_name = period.format("MMMM");
      const month_days = period.daysInMonth();
      try {
        const {
          Company,
          Employee,
          Designation,
          EmployeePersonalInformation,
          EmployeeSalary,
          Notification,
          Activity,
        } = sequelize.models;
        const company = await Company.findByPk(company_id, {
          attributes: ["company_name", "address", "logo"],
          raw: true,
        });

        let employee = await Employee.findOne({
          attributes: [
            "id",
            "first_name",
            "last_name",
            "employee_no",
            "date_of_joining",
          ],
          where: {
            company_id,
            id: employee_id,
          },
          include: [
            {
              attributes: ["title"],
              model: Designation,
              as: "designation",
            },
            {
              attributes: ["esic_no", "epf_no"],
              model: EmployeePersonalInformation,
              as: "personal_information",
            },
            {
              attributes: [
                "hra",
                "cca",
                "bonus",
                "is_epf_applicable",
                "epf",
                "epf_pension",
                "epf_admin",
                "salary_with_allowance",
                "total_allowance",
              ],
              model: EmployeeSalary,
              as: "employee_salary",
            },
          ],
        });
        employee = JSON.parse(JSON.stringify(employee));

        employee.date_of_joining = convertToDate(employee.date_of_joining);
        const hra = parseFloat(employee.employee_salary.hra) || 0;
        const cca = parseFloat(employee.employee_salary.cca) || 0;
        const hraYTD = formatPrice(
          current_month * parseFloat(employee.employee_salary.hra || 0)
        );
        // employee salary
        let total_epf =
          (Number(employee.employee_salary?.epf) || 0) +
          (employee.employee_salary?.epf_admin || 0) +
          (employee.employee_salary?.epf_pension || 0);
        if (!employee.employee_salary?.is_epf_applicable) total_epf = 0;

        employee.employee_salary.salary_with_allowance = formatPrice(
          parseFloat(employee.employee_salary.salary_with_allowance) || 0
        );
        employee.employee_salary.total_allowance = formatPrice(
          parseFloat(employee.employee_salary.total_allowance) || 0
        );
        employee.employee_salary.hra = formatPrice(
          parseFloat(employee.employee_salary.hra) || 0
        );
        employee.employee_salary.cca =
          parseFloat(employee.employee_salary.cca) > 0
            ? formatPrice(parseFloat(employee.employee_salary.cca))
            : null;
        employee.employee_salary.epf_pension = formatPrice(
          parseFloat(employee.employee_salary.epf_pension) || 0
        );
        employee.employee_salary.epf_admin = formatPrice(
          parseFloat(employee.employee_salary.epf_admin) || 0
        );

        const salary = { ...pay };
        const lop_days = Number(pay.lop_days) || 0;
        const lop_amount = Number(pay.lop_amount) || 0;
        const basicYTD = formatPrice(
          current_month * parseFloat(salary.base_salary || 0)
        );
        const amount_in_inr = numberToWords(salary?.net_salary);

        const epfYTD = formatPrice(current_month * total_epf);

        // salary
        // If the salary setup changed after this month, its HRA and CCA don't belong on this
        // payslip: show the month's own allowances as one line so the rows still add up.
        const month_allowances =
          (Number(salary.salary) || 0) -
          (Number(salary.base_salary) || 0) -
          (Number(salary.bonus) || 0);
        const allowances =
          Math.abs(month_allowances - hra - cca) > 0.5
            ? formatPrice(month_allowances)
            : null;
        total_epf = Math.min(total_epf, Number(salary.deduction) || 0);
        const other_deduction = (Number(salary.deduction) || 0) - total_epf;
        salary.bonus = salary.bonus > 0 ? formatPrice(salary.bonus) : null;
        salary.base_salary = formatPrice(salary.base_salary);
        salary.deduction = formatPrice(
          (Number(salary.deduction) || 0) + lop_amount
        );
        salary.net_salary = formatPrice(salary.net_salary);
        salary.salary = formatPrice(salary.salary);
        console.log({ amount_in_inr });
        const result = {
          company,
          logo: await companyLogo(company),
          employee,
          pay_period,
          pay_date,
          salary,
          month_name: month_name.toLocaleUpperCase(),
          year,
          month_days,
          total_epf: formatPrice(total_epf),
          other_deduction:
            other_deduction > 0.005 ? formatPrice(other_deduction) : null,
          amount_in_inr,
          basicYTD,
          hraYTD,
          epfYTD,
          lop_days,
          lop_amount: lop_amount > 0 ? formatPrice(lop_amount) : null,
          allowances,
        };
        // generate pdf
        const folder = `document/${year}/${employee_id}/${current_month}/`;
        const name = "salary_slip.pdf";
        const pdf = is_launched
          ? await Pdf.launch("pdf.ejs", result, folder, name)
          : await Pdf.create("pdf.ejs", result, folder, name);
        // const pdf = await Pdf.create("pdf.ejs", result, folder, name);
        if (!pdf) {
          return false;
        }

        // A preview is only for HR
        if (is_launched) {
          return pdf;
        }

        // fire notification
        await Notification.notifyUser({
          user_id: employee_id,
          company_id,
          title:
            "Your salary slip has been generated for the month of " +
            pay_period,
          message:
            "Your salary slip has been generated for the month of " +
            pay_period,
          role: "employee",
        });

        await Activity.addActivity({
          company_id,
          employee_id,
          title:
            "Salary slip has been generated for the month of " + pay_period,
          message:
            "Salary slip has been generated for the month of " + pay_period,
          role: "employee",
        });
        console.log(folder + name);
        return folder + name;
      } catch (error) {
        console.log({ error });
        return false;
      }
    }
  }
  SalaryHistory.init(
    {
      company_id: {
        type: DataTypes.INTEGER,
      },
      employee_id: {
        type: DataTypes.INTEGER,
      },
      salary: {
        type: DataTypes.JSONB,
      },
      base_salary: {
        type: DataTypes.FLOAT,
      },
      bonus: {
        type: DataTypes.FLOAT,
      },
      total_allowance: {
        type: DataTypes.FLOAT,
      },
      deduction: {
        type: DataTypes.FLOAT,
      },
      net_salary: {
        type: DataTypes.FLOAT,
      },
      // Unpaid leave, saved when the month is paid. Empty: paid before this was worked out.
      lop_days: {
        type: DataTypes.FLOAT,
        allowNull: true,
      },
      lop_amount: {
        type: DataTypes.FLOAT,
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM,
        values: ["pending", "paid"],
        defaultValue: "pending",
      },
      is_paid: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
      },
      month: {
        type: DataTypes.STRING,
      },
      month_in_digit: {
        type: DataTypes.INTEGER,
      },
      year: {
        type: DataTypes.INTEGER,
      },
      salary_slip: {
        type: DataTypes.STRING,
      },
    },
    {
      sequelize,
      modelName: TABLE_MODEL_MAPPING[TABLE_NAME.SALARY_HISTORY],
      tableName: TABLE_NAME.SALARY_HISTORY,
      timestamps: true,
    }
  );
  return SalaryHistory;
};
