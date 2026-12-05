import express from "express";
import { rateLimit } from "express-rate-limit";
import asyncHandler from "../../utils/asyncHandler.js";
import authMiddleware from "../../middlewares/auth.middleware.js";
import validate from "../../middlewares/validate.middleware.js";
import * as controller from "./auth.controller.js";
import {
  emptyQuery,
  loginBody,
  refreshTokenBody,
  resetPasswordBody,
  setPasswordBody,
  changePasswordBody,
} from "./auth.validation.js";

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: process.env.NODE_ENV === "production" ? 5 : 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: "Too many login attempts from this IP, please try again after 15 minutes",
      type: "RateLimitError",
    },
  },
  handler: (req, res, next, options) => {
    return res.status(options.statusCode || 429).json(options.message);
  },
});

router.post(
  "/login/admin",
  loginLimiter,
  validate({ query: emptyQuery, body: loginBody }),
  asyncHandler(controller.loginAdmin),
);

router.post(
  "/login/student",
  loginLimiter,
  validate({ query: emptyQuery, body: loginBody }),
  asyncHandler(controller.loginStudent),
);

router.post(
  "/login/teacher",
  loginLimiter,
  validate({ query: emptyQuery, body: loginBody }),
  asyncHandler(controller.loginTeacher),
);

// Protected: one-time password reset (student / teacher only)
router.post(
  "/reset-password",
  authMiddleware,
  validate({ query: emptyQuery, body: resetPasswordBody }),
  asyncHandler(controller.resetPassword),
);

// ── Unified Mobile & Frontend Integration Routes ───────────────────────────────

router.post(
  "/login",
  loginLimiter,
  validate({ query: emptyQuery, body: loginBody }),
  asyncHandler(controller.loginUnified),
);


const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: process.env.NODE_ENV === "production" ? 30 : 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      message: "Too many token refresh attempts from this IP, please try again after 15 minutes",
      type: "RateLimitError",
    },
  },
  handler: (req, res, next, options) => {
    return res.status(options.statusCode || 429).json(options.message);
  },
});

router.post(
  "/refresh-token",
  refreshLimiter,
  validate({ query: emptyQuery, body: refreshTokenBody }),
  asyncHandler(controller.refreshUnified),
);

// Alias: the mobile client is configured to call POST /auth/refresh
router.post(
  "/refresh",
  refreshLimiter,
  validate({ query: emptyQuery, body: refreshTokenBody }),
  asyncHandler(controller.refreshUnified),
);

router.post(
  "/logout",
  asyncHandler(controller.logoutUnified),
);

router.post(
  "/set-password",
  authMiddleware,
  validate({ query: emptyQuery, body: setPasswordBody }),
  asyncHandler(controller.setPassword),
);

router.post(
  "/change-password",
  authMiddleware,
  validate({ query: emptyQuery, body: changePasswordBody }),
  asyncHandler(controller.changePassword),
);

router.get(
  "/me",
  authMiddleware,
  asyncHandler(controller.getMe),
);

export default router;
