"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable("salary_histories");
    for (const name of ["lop_days", "lop_amount"]) {
      if (columns[name]) continue; // development mode adds it by itself
      await queryInterface.addColumn("salary_histories", name, {
        type: Sequelize.FLOAT,
        allowNull: true,
      });
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("salary_histories", "lop_amount");
    await queryInterface.removeColumn("salary_histories", "lop_days");
  },
};
