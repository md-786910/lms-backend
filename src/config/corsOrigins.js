// Browser origins allowed to call the API with credentials.
// Extend with CORS_ORIGINS="https://a.example,https://b.example" in .env.
const DEFAULT_ORIGINS = [
  "http://localhost:8080", // vite dev server
  "http://127.0.0.1:8080",
  "https://lms.leanport.com",
];

const allowedOrigins = new Set(
  [
    ...DEFAULT_ORIGINS,
    process.env.APP_URL,
    ...(process.env.CORS_ORIGINS || "").split(","),
  ]
    .map((o) => (o || "").trim().replace(/\/$/, ""))
    .filter(Boolean)
);

// cors / socket.io origin callback: requests without an Origin header
// (curl, server-to-server, same-origin) are not affected by CORS.
const corsOrigin = (origin, callback) => {
  if (!origin || allowedOrigins.has(origin)) return callback(null, true);
  return callback(null, false);
};

module.exports = { corsOrigin, allowedOrigins };
