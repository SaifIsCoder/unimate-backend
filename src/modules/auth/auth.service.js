import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import env from "../../config/env.js";
import { ADMIN, STUDENT, TEACHER, SUPER_ADMIN, isAdmin } from "../../constants/roles.js";
import { AppError } from "../../utils/app-error.js";
import * as authRepository from "./auth.repository.js";
import logger from "../../config/logger.js";

const GENERIC_AUTH_ERROR = "Invalid credentials";
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Process-local fallback store used ONLY when auth_sessions table is not yet migrated (42P01).
// revokedRefreshTokens: jti -> { expiresAt: number, familyId?: string }
// revokedFamilies: familyId -> expiresAt (ms)
const revokedRefreshTokens = new Map();
const revokedFamilies = new Map();
let warnedMissingAuthSessionsTable = false;

const isMissingAuthSessionsTable = (error) => error?.code === "42P01";

const warnMissingAuthSessionsTable = () => {
  if (warnedMissingAuthSessionsTable) return;
  warnedMissingAuthSessionsTable = true;
  logger.warn(
    { code: "42P01" },
    "auth_sessions table not found; falling back to in-memory refresh token store. Run Prisma migrations to enable DB-backed session persistence.",
  );
};

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const pruneRevokedTokens = () => {
  const now = Date.now();
  for (const [jti, entry] of revokedRefreshTokens.entries()) {
    if (entry.expiresAt <= now) {
      revokedRefreshTokens.delete(jti);
    }
  }
  for (const [familyId, expiresAt] of revokedFamilies.entries()) {
    if (expiresAt <= now) {
      revokedFamilies.delete(familyId);
    }
  }
};

const revokeJtiInMemory = (jti, expSeconds, familyId) => {
  if (!jti) return;
  pruneRevokedTokens();
  const expiresAt = expSeconds ? expSeconds * 1000 : Date.now() + REFRESH_TTL_MS;
  revokedRefreshTokens.set(jti, { expiresAt, familyId });
};

const revokeFamilyInMemory = (familyId, expSeconds) => {
  if (!familyId) return;
  pruneRevokedTokens();
  const expiresAt = expSeconds ? expSeconds * 1000 : Date.now() + REFRESH_TTL_MS;
  revokedFamilies.set(familyId, expiresAt);
};

const handleMissingAuthSessionsTable = (error) => {
  if (!isMissingAuthSessionsTable(error)) {
    return false;
  }
  if (env.isProduction) {
    logger.error(
      { code: "42P01" },
      "auth_sessions table missing in production; persistent DB session store is required.",
    );
    throw new AppError("Authentication session store unavailable", 503);
  }
  warnMissingAuthSessionsTable();
  return true;
};

const revokeAllUserSessionsSafely = async (userId) => {
  try {
    await authRepository.authSessionRepository.revokeAllForUser(userId);
  } catch (error) {
    if (!handleMissingAuthSessionsTable(error)) {
      throw error;
    }
  }
};

const issueToken = (user) =>
  jwt.sign({ id: user.id, role: user.role, type: "access" }, env.jwtSecret, {
    expiresIn: "1d",
    algorithm: "HS256",
  });

const issueRefreshToken = (
  user,
  { jti = crypto.randomUUID(), familyId = crypto.randomUUID() } = {},
) => {
  const refreshToken = jwt.sign(
    { id: user.id, role: user.role, type: "refresh", jti, familyId },
    env.jwtRefreshSecret,
    {
      expiresIn: "7d",
      algorithm: "HS256",
    },
  );
  return {
    refreshToken,
    jti,
    familyId,
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  };
};

const sanitizeUser = (user) => ({
  id: user.id,
  email: user.email,
  role: user.role,
  is_active: user.is_active,
  password_changed: user.password_changed,
});

const assertActive = (user) => {
  if (!user.is_active) {
    throw new AppError("Account is deactivated", 403);
  }
};

// ── Shared bcrypt login helper ────────────────────────────────────────────────

const verifyPassword = async (plain, hash, context = {}) => {
  const valid = await bcrypt.compare(plain, hash);
  if (!valid) {
    logger.warn(
      { event: "AUTH_FAILURE", ...context },
      "Failed login attempt: invalid password",
    );
    throw new AppError(GENERIC_AUTH_ERROR, 401);
  }
};

// ── Admin login ───────────────────────────────────────────────────────────────

export const loginAdmin = async ({ email, password }) => {
  const user = await authRepository.findUserByEmail(email);

  if (!user || ![ADMIN, SUPER_ADMIN].includes(user.role)) {
    throw new AppError(GENERIC_AUTH_ERROR, 401);
  }

  assertActive(user);
  await verifyPassword(password, user.password_hash, {
    email,
    role: ADMIN,
    userId: user.id,
  });

  return { token: issueToken(user), user: sanitizeUser(user) };
};

// ── Student login ─────────────────────────────────────────────────────────────
// Initial password = roll_number  |  After reset = custom password

export const loginStudent = async ({ email, password }) => {
  const user = await authRepository.findUserByEmail(email);

  if (!user || user.role !== STUDENT) {
    throw new AppError(GENERIC_AUTH_ERROR, 401);
  }

  assertActive(user);
  await verifyPassword(password, user.password_hash, {
    email,
    role: STUDENT,
    userId: user.id,
  });

  return { token: issueToken(user), user: sanitizeUser(user) };
};

// ── Teacher login ─────────────────────────────────────────────────────────────
// Initial password = employee_id  |  After reset = custom password

export const loginTeacher = async ({ email, password }) => {
  const user = await authRepository.findUserByEmail(email);

  if (!user || user.role !== TEACHER) {
    throw new AppError(GENERIC_AUTH_ERROR, 401);
  }

  assertActive(user);
  await verifyPassword(password, user.password_hash, {
    email,
    role: TEACHER,
    userId: user.id,
  });

  return { token: issueToken(user), user: sanitizeUser(user) };
};

// ── One-time password reset (student / teacher only) ─────────────────────────

export const resetPassword = async (userId, role, newPassword) => {
  if (isAdmin(role)) {
    throw new AppError("Admins cannot use this endpoint", 403);
  }

  const user = await authRepository.findUserById(userId);

  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.password_changed) {
    throw new AppError(
      "Password has already been changed. Contact an admin to reset it.",
      403,
    );
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await authRepository.setPassword(userId, passwordHash);
  await revokeAllUserSessionsSafely(userId);
};

// ── Unified auth flow modifications for Mobile ───────────────────────────────────

export const loginUnified = async ({ email, password }) => {
  const user = await authRepository.findUserByEmail(email);

  if (!user) {
    throw new AppError(GENERIC_AUTH_ERROR, 401);
  }

  assertActive(user);
  await verifyPassword(password, user.password_hash, {
    email,
    role: user.role,
    userId: user.id,
  });

  const accessToken = issueToken(user);
  const { refreshToken, jti, familyId, expiresAt } = issueRefreshToken(user);

  try {
    await authRepository.authSessionRepository.createSession({
      userId: user.id,
      familyId,
      jti,
      tokenHash: hashToken(refreshToken),
      expiresAt,
    });
  } catch (error) {
    if (!handleMissingAuthSessionsTable(error)) {
      throw error;
    }
  }

  return {
    token: accessToken,
    accessToken,
    refreshToken,
    expiresIn: 86400, // 24 hours in seconds
    role: user.role,
    user: sanitizeUser(user),
  };
};

export const refreshUnified = async (refreshToken) => {
  try {
    const decoded = jwt.verify(refreshToken, env.jwtRefreshSecret, {
      algorithms: ["HS256"],
    });
    if (decoded.type !== "refresh") {
      throw new AppError("Invalid refresh token", 401);
    }

    if (!env.isProduction) {
      if (decoded.familyId && revokedFamilies.has(decoded.familyId)) {
        throw new AppError("Refresh token has been revoked", 401);
      }
      if (decoded.jti && revokedRefreshTokens.has(decoded.jti)) {
        const entry = revokedRefreshTokens.get(decoded.jti);
        const familyId = decoded.familyId || entry?.familyId;
        if (familyId) {
          revokeFamilyInMemory(familyId, decoded.exp);
        }
        throw new AppError("Refresh token has been revoked", 401);
      }
    }

    const user = await authRepository.findUserById(decoded.id);
    if (!user) {
      throw new AppError("User not found", 401);
    }

    assertActive(user);

    const familyId = decoded.familyId || crypto.randomUUID();
    const next = issueRefreshToken(user, { familyId });

    let usedDbStore = true;
    try {
      const rotated = await authRepository.authSessionRepository.rotateSession({
        jti: decoded.jti,
        replacedByJti: next.jti,
      });

      if (!rotated) {
        const existing = await authRepository.authSessionRepository.findByJti(
          decoded.jti,
        );
        if (existing) {
          await authRepository.authSessionRepository.revokeFamily(existing.family_id);
          throw new AppError("Refresh token has been revoked", 401);
        }
        throw new AppError("Refresh token session not found", 401);
      }

      if (rotated.token_hash !== hashToken(refreshToken)) {
        await authRepository.authSessionRepository.revokeFamily(rotated.family_id);
        throw new AppError("Refresh token has been revoked", 401);
      }

      await authRepository.authSessionRepository.createSession({
        userId: user.id,
        familyId: rotated.family_id,
        jti: next.jti,
        tokenHash: hashToken(next.refreshToken),
        expiresAt: next.expiresAt,
      });
    } catch (error) {
      if (handleMissingAuthSessionsTable(error)) {
        usedDbStore = false;
      } else {
        throw error;
      }
    }

    if (!usedDbStore && !env.isProduction) {
      revokeJtiInMemory(decoded.jti, decoded.exp, familyId);
    }

    const accessToken = issueToken(user);
    return {
      token: accessToken,
      accessToken,
      refreshToken: next.refreshToken,
      expiresIn: 86400, // 24 hours in seconds
      role: user.role,
      user: sanitizeUser(user),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("Invalid or expired refresh token", 401);
  }
};

export const logoutUnified = async (refreshToken) => {
  if (refreshToken && typeof refreshToken === "string") {
    try {
      const decoded = jwt.verify(refreshToken, env.jwtRefreshSecret, {
        algorithms: ["HS256"],
      });
      if (decoded.type === "refresh" && decoded.jti) {
        try {
          const revoked = await authRepository.authSessionRepository.revokeByJti(
            decoded.jti,
          );
          if (!revoked && !env.isProduction) {
            revokeJtiInMemory(decoded.jti, decoded.exp, decoded.familyId);
          }
        } catch (error) {
          if (handleMissingAuthSessionsTable(error)) {
            revokeJtiInMemory(decoded.jti, decoded.exp, decoded.familyId);
          } else {
            throw error;
          }
        }
      }
    } catch {
      // Ignore invalid/expired tokens during logout
    }
  }
  return { message: "Logged out successfully" };
};

export const changePassword = async (userId, { currentPassword, newPassword }) => {
  const user = await authRepository.findUserById(userId);
  if (!user) {
    throw new AppError("User not found", 404);
  }

  assertActive(user);

  const valid = await bcrypt.compare(currentPassword, user.password_hash);
  if (!valid) {
    throw new AppError("Current password is incorrect", 400);
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await authRepository.setPassword(userId, passwordHash);
  await revokeAllUserSessionsSafely(userId);

  return { message: "Password changed successfully" };
};
