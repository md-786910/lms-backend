const fs = require("fs/promises");

// Looks at what is really inside the file; a name or type sent by the browser can be faked.
// Only photos and PDFs are allowed.
const isAllowedFile = async (filePath) => {
  const handle = await fs.open(filePath, "r");
  try {
    const head = Buffer.alloc(12);
    await handle.read(head, 0, 12, 0);
    const text = head.toString("latin1");
    return (
      text.startsWith("%PDF-") ||
      text.startsWith("\xff\xd8\xff") || // jpg
      text.startsWith("\x89PNG\r\n\x1a\n") ||
      text.startsWith("GIF8") ||
      (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") ||
      (text.slice(4, 8) === "ftyp" &&
        ["heic", "heix", "mif1", "avif"].includes(text.slice(8, 12))) // phone photos
    );
  } finally {
    await handle.close();
  }
};

module.exports = { isAllowedFile };
