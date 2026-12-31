// config/config.js
require("dotenv").config();
module.exports = {
  development: {
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  dialect: "postgres",
  logging: false,
  dialectOptions: {
    connectionTimeoutMillis: 5000,
  },
  pool: {
    acquire: 5000,
  },
},
  test: {
    username: "postgres",
    password: "postgres",
    database: "lms",
    host: "db",
    dialect: "postgres",
    logging: false,
    dialectOptions: {
      requestTimeout: 400000,
    },
  },
  production: {
    username: "postgres",
    password: "postgres",
    database: "lms",
    host: "db",
    dialect: "postgres",
    logging: false,
    dialectOptions: {
      requestTimeout: 400000,
    },
  },
};
