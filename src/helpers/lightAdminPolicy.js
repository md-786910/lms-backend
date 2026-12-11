// What a light_admin may do on the admin API (/api/v1/...).
// Light admins manage employees and leave (incl. proof-of-work, which credits
// leave balance). They do NOT see/change salary, company settings or users.
// Paths are relative to the /api/v1 admin router (req.path).

// any method
const FULL_ACCESS = [
  /^\/company\/employee(\/|$)/, // employee management (salary sub-route denied below)
  /^\/company\/leave(\/|$)/,
  /^\/company\/proof-of-work(\/|$)/,
  /^\/notify(\/|$)/,
  /^\/user\/change-password$/,
];

// read-only: dashboard and the lookups the employee/leave screens need
const READ_ONLY = [
  /^\/dashboard(\/|$)/,
  /^\/company$/, // company name/logo for the layout
  /^\/setting\/(department|designation|leave|document-category|prefix|currency)(\/|$)/,
];

// explicitly denied even though a FULL_ACCESS prefix matches
const DENY = [/^\/company\/employee\/salary(\/|$)/];

const isLightAdminAllowed = (method, path) => {
  if (DENY.some((re) => re.test(path))) return false;
  if (FULL_ACCESS.some((re) => re.test(path))) return true;
  if ((method === "GET" || method === "HEAD") && READ_ONLY.some((re) => re.test(path)))
    return true;
  return false;
};

module.exports = { isLightAdminAllowed };
