const fs = require("fs");
const path = require("path");

const LEANPORT_LOGO = path.join(__dirname, "../logo/leanport.png");
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * The company's own logo as a data URI for the payslip, or null (the payslip then shows the name).
 * Only logos from our file storage are fetched, so a saved address can't make the server open other sites.
 */
const companyLogo = async (company) => {
  try {
    const url = company?.logo ? new URL(company.logo) : null;
    if (url?.protocol === "https:" && url.hostname === "res.cloudinary.com") {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
      const type = response.headers.get("content-type") || "";
      const image = Buffer.from(await response.arrayBuffer());
      if (response.ok && type.startsWith("image/") && image.length <= MAX_BYTES) {
        return `data:${type};base64,${image.toString("base64")}`;
      }
    }
  } catch (error) {
    console.error("Could not load the company logo for the payslip:", error.message);
  }
  // LeanPort's own payslips keep the logo that ships with the app
  if (/^lean\s*port\b/i.test(company?.company_name || "")) {
    return `data:image/png;base64,${fs.readFileSync(LEANPORT_LOGO).toString("base64")}`;
  }
  return null;
};

module.exports = { companyLogo };
