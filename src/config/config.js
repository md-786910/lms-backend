// config/config.js
// DB credentials come from the environment (.env); the fallbacks are the local
// docker-compose defaults so the sequelize CLI still works without a .env.
// Note: DB_PORT in .env is the *host* port (37432) used by local tools; inside
// docker the server talks to "db" on Postgres' default port, so it is not used here.
const base = {
  username: process.env.DB_USERNAME || "postgres",
  password: process.env.DB_PASSWORD || "postgres",
  database: process.env.DB_NAME || "lms",
  host: process.env.DB_HOST || "db",
  dialect: "postgres",
  logging: false,
  dialectOptions: {
    requestTimeout: 400000,
  },
};

module.exports = {
  development: {
    ...base,
    define: {
      separate: true,
    },
    //  logging: console.log,
  },
  test: { ...base },
  production: { ...base },
};
