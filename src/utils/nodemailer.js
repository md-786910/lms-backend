const nodemailer = require("nodemailer");

let transporter;

try {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST, // e.g., smtp.gmail.com
    port: process.env.SMTP_PORT, // 465 (SSL) or 587 (TLS)
    secure: Number(process.env.SMTP_PORT) === 465, // true for 465, false for 587
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    // Someone is waiting for the answer: don't hang for minutes on a dead server
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
    debug: true,
  });

  // Verify connection
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) {
    console.error("Email is off: set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS in .env");
  } else transporter.verify((error, success) => {
    if (error) {
      console.log({ error });
      console.error("SMTP Connection failed:", error.message);
    } else {
      console.log("SMTP Connected:", success);
    }
  });
} catch (error) {
  console.error("Nodemailer transport creation failed:", error.message);
}

module.exports = transporter;
