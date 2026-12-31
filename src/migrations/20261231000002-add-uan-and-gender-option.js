"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const { sequelize } = queryInterface;
    const personal = "employee_personal_informations";
    const columns = await queryInterface.describeTable(personal);
    if (!columns.uan_no) {
      // development mode adds it by itself
      await queryInterface.addColumn(personal, "uan_no", {
        type: Sequelize.STRING,
        allowNull: true,
      });
    }
    await sequelize.query(
      `ALTER TYPE "enum_employees_gender" ADD VALUE IF NOT EXISTS 'prefer-not-to-say'`
    );
  },

  async down(queryInterface) {
    // Postgres can't remove a choice from a list, so the gender option stays
    await queryInterface.removeColumn("employee_personal_informations", "uan_no");
  },
};
