-- A database login for the app that can use the data but not change or drop tables.
-- For a server that runs with NODE_ENV=production. Run once as the postgres user, in the lms database:
--   psql -U postgres -d lms -v app_password="'a-long-random-password'" -f limited-db-user.sql
-- Then set DB_USERNAME=lms_app and that password as DB_PASSWORD in the app's .env.
-- Keep using the postgres user for migrations.
CREATE ROLE lms_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :app_password;
GRANT USAGE ON SCHEMA public TO lms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO lms_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lms_app;
-- the same for tables that later migrations add
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lms_app;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO lms_app;
