// Keeps only the named fields, so a request can't change anything else
const pick = (body, fields) =>
  Object.fromEntries(
    fields.filter((key) => body?.[key] !== undefined).map((key) => [key, body[key]])
  );

module.exports = pick;
