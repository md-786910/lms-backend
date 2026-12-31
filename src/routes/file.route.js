const express = require("express");
const fs = require("fs/promises");
const formidable = require("formidable");
const { uploadFiles } = require("../controllers/file.controller");
const { isAllowedFile } = require("../utils/fileType");
const AppError = require("../utils/appError");
const { STATUS_CODE } = require("../constants/statusCode");

const router = express.Router();

const MAX_MB = 10;
const MAX_SIZE = MAX_MB * 1024 * 1024;

const removeTempFiles = (files) =>
  Promise.all(files.map((file) => fs.unlink(file.filepath).catch(() => {})));

// Login is checked in app.js before this route
router.post("/upload", (req, res, next) => {
  const form = new formidable.IncomingForm({
    keepExtensions: true,
    multiples: true,
    maxFiles: 10,
    maxFileSize: MAX_SIZE,
    maxTotalFileSize: MAX_SIZE,
  });

  form.parse(req, async (err, fields, files) => {
    if (err) {
      const tooBig = err.httpCode === 413;
      return next(
        new AppError(
          tooBig
            ? `Files must be ${MAX_MB} MB or smaller`
            : "Error in file upload",
          STATUS_CODE.BAD_REQUEST
        )
      );
    }

    // Flatten the files object to handle all uploaded files
    const uploadedFiles = Object.values(files).flat();
    try {
      const allowed = await Promise.all(
        uploadedFiles.map((file) => isAllowedFile(file.filepath))
      );
      if (allowed.includes(false)) {
        await removeTempFiles(uploadedFiles);
        return next(
          new AppError(
            "Only photos and PDF files can be uploaded",
            STATUS_CODE.BAD_REQUEST
          )
        );
      }
      const fileIds = await uploadFiles(uploadedFiles, req.user);
      return res
        .status(201)
        .json({ message: "File uploaded successfully", status: true, fileIds });
    } catch (uploadError) {
      console.error("Error handling file uploads:", uploadError);
      return res.status(500).json({
        message: uploadError.message,
        status: false,
      });
    }
  });
});

module.exports = router;
