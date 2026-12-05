import fs from "fs";
import path from "path";
import env from "../../config/env.js";
import { sendSuccess } from "../../utils/response.js";
import { AppError } from "../../utils/app-error.js";

const HOST_HEADER_REGEX = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/;

/**
 * Verify file magic bytes match an allowed image format (JPEG, PNG, WebP).
 */
export const hasValidImageMagicBytes = (filePath, ext) => {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    if (bytesRead < 3) return false;

    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng =
      bytesRead >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a;
    const isWebp =
      bytesRead >= 12 &&
      buf.toString("ascii", 0, 4) === "RIFF" &&
      buf.toString("ascii", 8, 12) === "WEBP";

    if (ext === ".jpg" || ext === ".jpeg") return isJpeg;
    if (ext === ".png") return isPng;
    if (ext === ".webp") return isWebp;
    return false;
  } finally {
    fs.closeSync(fd);
  }
};

export const uploadImage = async (req, res) => {
  if (!req.file) {
    throw new AppError("No image file provided", 400);
  }

  const ext = path.extname(req.file.filename || "").toLowerCase();
  if (!hasValidImageMagicBytes(req.file.path, ext)) {
    fs.unlink(req.file.path, () => {});
    throw new AppError("Uploaded file content does not match a valid JPEG, PNG, or WebP image", 400);
  }

  // Prefer configured public URL over Host header to prevent Host-header injection
  const configuredBaseUrl = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "").replace(/\/+$/, "");
  let baseUrl = configuredBaseUrl;
  if (!baseUrl) {
    const host = req.get("host") || "";
    if (!HOST_HEADER_REGEX.test(host)) {
      throw new AppError("Invalid Host header", 400);
    }
    const protocol = env.isProduction ? "https" : req.protocol;
    baseUrl = `${protocol}://${host}`;
  }

  const imageUrl = `${baseUrl}/uploads/${req.file.filename}`;

  return sendSuccess(res, { imageUrl }, 201);
};
