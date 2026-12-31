"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable("files");
    for (const name of ["company_id", "employee_id"]) {
      if (columns[name]) continue; // development mode adds it by itself
      await queryInterface.addColumn("files", name, {
        type: Sequelize.INTEGER,
        allowNull: true,
      });
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("files", "employee_id");
    await queryInterface.removeColumn("files", "company_id");
  },
};
