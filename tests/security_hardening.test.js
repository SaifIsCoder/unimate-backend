import test, { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

process.env.NODE_ENV = process.env.NODE_ENV || "test";
process.env.PORT = "0";

const { default: app } = await import("../src/app.js");
const { default: env, validateJwtSecrets } = await import("../src/config/env.js");
const { pool } = await import("../src/config/db.js");
const { hasValidImageMagicBytes } = await import("../src/modules/upload/upload.controller.js");
const { updateMeBody } = await import("../src/modules/user/user.validation.js");
const { createPostSchema } = await import("../src/modules/community/community.validation.js");
const { submitAssignmentSchema } = await import("../src/modules/assignment/assignment.validation.js");
const { loginUnified, logoutUnified, refreshUnified } = await import("../src/modules/auth/auth.service.js");

describe("Security Hardening Regression Suite", () => {
  let server;
  let baseUrl;

  const ADMIN_USER_ID = "10000000-0000-0000-0000-000000000002";
  const STUDENT_A_USER_ID = "10000000-0000-0000-0000-000000000005";

  const makeToken = (payload, secret = env.jwtSecret, options = {}) =>
    jwt.sign(payload, secret, { expiresIn: "15m", algorithm: "HS256", ...options });

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  });

  describe("1. JWT Secret Validation (env.js)", () => {
    const strongA = "a".repeat(32);
    const strongB = "b".repeat(32);

    it("rejects short, missing, or identical secrets in production", () => {
      assert.ok(
        validateJwtSecrets({ nodeEnv: "production", jwtSecret: "short", jwtRefreshSecret: strongB }).errors.length > 0
      );
      assert.ok(
        validateJwtSecrets({ nodeEnv: "production", jwtSecret: strongA, jwtRefreshSecret: "" }).errors.length > 0
      );
      assert.ok(
        validateJwtSecrets({ nodeEnv: "production", jwtSecret: strongA, jwtRefreshSecret: "short" }).errors.length > 0
      );
      assert.ok(
        validateJwtSecrets({ nodeEnv: "production", jwtSecret: strongA, jwtRefreshSecret: strongA }).errors.length > 0
      );
    });

    it("accepts distinct >= 32-char secrets in production", () => {
      const res = validateJwtSecrets({
        nodeEnv: "production",
        jwtSecret: strongA,
        jwtRefreshSecret: strongB,
      });
      assert.equal(res.errors.length, 0);
      assert.equal(res.resolvedRefreshSecret, strongB);
    });

    it("derives a distinct refresh secret in non-production when unset or equal", () => {
      const resUnset = validateJwtSecrets({
        nodeEnv: "development",
        jwtSecret: "dev-secret",
        jwtRefreshSecret: undefined,
      });
      assert.equal(resUnset.errors.length, 0);
      assert.notEqual(resUnset.resolvedRefreshSecret, "dev-secret");
      assert.ok(resUnset.resolvedRefreshSecret.length >= 32);

      const resEqual = validateJwtSecrets({
        nodeEnv: "test",
        jwtSecret: strongA,
        jwtRefreshSecret: strongA,
      });
      assert.equal(resEqual.errors.length, 0);
      assert.notEqual(resEqual.resolvedRefreshSecret, strongA);
    });
  });

  describe("2. Token-Type Confusion & Refresh Revocation", () => {
    it("rejects a refresh token presented as a Bearer access token", async () => {
      const refreshAsAccess = makeToken(
        { id: STUDENT_A_USER_ID, role: "student", type: "refresh" },
        env.jwtSecret
      );
      const res = await fetch(`${baseUrl}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${refreshAsAccess}` },
      });
      assert.equal(res.status, 401);
    });

    it("revokes a refresh token on logout", async () => {
      const refreshToken = makeToken(
        { id: STUDENT_A_USER_ID, role: "student", type: "refresh", jti: "test-jti-logout-1" },
        env.jwtRefreshSecret
      );
      await logoutUnified(refreshToken);
      await assert.rejects(() => refreshUnified(refreshToken), /revoked/i);
    });
  });

  describe("3. RBAC Privilege Escalation Guards", () => {
    it("prevents regular admin from promoting a user to admin via PATCH /users/:id", async () => {
      const adminToken = makeToken({ id: ADMIN_USER_ID, role: "admin", type: "access" });
      const res = await fetch(`${baseUrl}/api/v1/users/${STUDENT_A_USER_ID}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ role: "admin" }),
      });
      assert.equal(res.status, 403);
    });

    it("prevents regular admin from deleting their own account via DELETE /users/:id", async () => {
      const adminToken = makeToken({ id: ADMIN_USER_ID, role: "admin", type: "access" });
      const res = await fetch(`${baseUrl}/api/v1/users/${ADMIN_USER_ID}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 403);
    });
  });

  describe("4. Upload Magic Bytes & Static Headers", () => {
    it("validates PNG, JPEG, and WebP magic bytes and rejects spoofed files", () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "unimate-upload-test-"));
      try {
        const fakePng = path.join(tmpDir, "fake.png");
        fs.writeFileSync(fakePng, "not actually a png");
        assert.equal(hasValidImageMagicBytes(fakePng, ".png"), false);

        const realPng = path.join(tmpDir, "real.png");
        fs.writeFileSync(realPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]));
        assert.equal(hasValidImageMagicBytes(realPng, ".png"), true);

        const realJpg = path.join(tmpDir, "real.jpg");
        fs.writeFileSync(realJpg, Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
        assert.equal(hasValidImageMagicBytes(realJpg, ".jpg"), true);

        const realWebp = path.join(tmpDir, "real.webp");
        fs.writeFileSync(realWebp, Buffer.from("RIFF\x00\x00\x00\x00WEBP", "ascii"));
        assert.equal(hasValidImageMagicBytes(realWebp, ".webp"), true);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it("rejects spoofed image upload via POST /api/v1/uploads", async () => {
      const studentToken = makeToken({ id: STUDENT_A_USER_ID, role: "student", type: "access" });
      const form = new FormData();
      form.append("image", new Blob(["<script>alert(1)</script>"], { type: "image/png" }), "xss.png");

      const res = await fetch(`${baseUrl}/api/v1/uploads`, {
        method: "POST",
        headers: { Authorization: `Bearer ${studentToken}` },
        body: form,
      });
      assert.equal(res.status, 400);
    });
  });

  describe("5. URI Scheme Validation & Seed Hardening", () => {
    it("blocks javascript: and data: URIs in validation schemas", () => {
      assert.ok(updateMeBody.validate({ avatar_url: "javascript:alert(1)" }).error);
      assert.ok(createPostSchema.validate({ title: "Test", content: "Body", image_url: "data:text/html,hi" }).error);
      assert.ok(submitAssignmentSchema.validate({ fileUrl: "javascript:void(0)" }).error);

      assert.equal(updateMeBody.validate({ avatar_url: "https://example.com/a.png" }).error, undefined);
      assert.equal(
        createPostSchema.validate({ title: "Test", content: "Body", image_url: "https://example.com/a.png" }).error,
        undefined
      );
      assert.equal(
        submitAssignmentSchema.validate({ fileUrl: "https://example.com/hw.pdf" }).error,
        undefined
      );
    });

    it("seed_full_it_data.js has no hardcoded ***REDACTED*** and enforces env + prod guard", () => {
      const seedSrc = fs.readFileSync(path.resolve("src/seed_full_it_data.js"), "utf8");
      assert.equal(seedSrc.includes("***REDACTED***"), false);
      assert.ok(seedSrc.includes("SEED_DEFAULT_PASSWORD"));
      assert.ok(seedSrc.includes('NODE_ENV === "production"'));
    });
  });

  describe("6. Persistent Auth Sessions, Rotation, Concurrent Race & 42P01 Fallback", () => {
    const createMockPoolQuery = (mockUser, { simulateMissingTable = false } = {}) => {
      const sessions = new Map();

      const query = async (sql, params = []) => {
        if (sql.includes("FROM users WHERE LOWER(email)") || sql.includes("FROM users WHERE id")) {
          return { rows: [mockUser], rowCount: 1 };
        }

        if (sql.includes("auth_sessions") && simulateMissingTable) {
          const err = new Error('relation "auth_sessions" does not exist');
          err.code = "42P01";
          throw err;
        }

        if (sql.includes("INSERT INTO auth_sessions")) {
          const [userId, familyId, jti, tokenHash, expiresAt] = params;
          const row = {
            id: crypto.randomUUID(),
            user_id: userId,
            family_id: familyId,
            jti,
            token_hash: tokenHash,
            expires_at: expiresAt,
            revoked_at: null,
            replaced_by_jti: null,
            created_at: new Date(),
          };
          sessions.set(jti, row);
          return { rows: [row], rowCount: 1 };
        }

        if (sql.includes("SELECT * FROM auth_sessions WHERE jti")) {
          const row = sessions.get(params[0]);
          return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
        }

        if (sql.includes("SET revoked_at = NOW(), replaced_by_jti = $2")) {
          const [jti, replacedByJti] = params;
          const row = sessions.get(jti);
          if (!row || row.revoked_at !== null) {
            return { rows: [], rowCount: 0 };
          }
          row.revoked_at = new Date();
          row.replaced_by_jti = replacedByJti;
          return { rows: [row], rowCount: 1 };
        }

        if (sql.includes("WHERE family_id = $1")) {
          const [familyId] = params;
          let count = 0;
          for (const row of sessions.values()) {
            if (row.family_id === familyId) {
              row.revoked_at = row.revoked_at || new Date();
              count += 1;
            }
          }
          return { rows: [], rowCount: count };
        }

        if (sql.includes("WHERE jti = $1") && sql.includes("UPDATE auth_sessions")) {
          const row = sessions.get(params[0]);
          if (!row) return { rows: [], rowCount: 0 };
          row.revoked_at = row.revoked_at || new Date();
          return { rows: [row], rowCount: 1 };
        }

        return { rows: [], rowCount: 0 };
      };

      return { query, sessions };
    };

    const mockUser = {
      id: STUDENT_A_USER_ID,
      email: "student-sec-test@unimate.test",
      role: "student",
      is_active: true,
      password_changed: true,
      password_hash: bcrypt.hashSync("StrongPass!123", 4),
    };

    it("rotates DB-backed refresh tokens and revokes the entire family on replay", async () => {
      const originalQuery = pool.query.bind(pool);
      const { query, sessions } = createMockPoolQuery(mockUser);
      pool.query = query;

      try {
        const loginRes = await loginUnified({
          email: mockUser.email,
          password: "StrongPass!123",
        });
        assert.equal(sessions.size, 1);

        const r1 = loginRes.refreshToken;
        const rotatedRes = await refreshUnified(r1);
        const r2 = rotatedRes.refreshToken;
        assert.notEqual(r2, r1);
        assert.equal(sessions.size, 2);

        // Replay r1 -> must fail AND revoke the entire family (including r2)
        await assert.rejects(() => refreshUnified(r1), /revoked/i);
        await assert.rejects(() => refreshUnified(r2), /revoked/i);
      } finally {
        pool.query = originalQuery;
      }
    });

    it("handles atomic concurrent refresh race: only one succeeds", async () => {
      const originalQuery = pool.query.bind(pool);
      const { query } = createMockPoolQuery(mockUser);
      pool.query = query;

      try {
        const loginRes = await loginUnified({
          email: mockUser.email,
          password: "StrongPass!123",
        });

        const results = await Promise.allSettled([
          refreshUnified(loginRes.refreshToken),
          refreshUnified(loginRes.refreshToken),
        ]);

        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");
        assert.equal(fulfilled.length, 1);
        assert.equal(rejected.length, 1);
        assert.match(rejected[0].reason.message, /revoked/i);
      } finally {
        pool.query = originalQuery;
      }
    });

    it("revokes DB-backed session on logout", async () => {
      const originalQuery = pool.query.bind(pool);
      const { query } = createMockPoolQuery(mockUser);
      pool.query = query;

      try {
        const loginRes = await loginUnified({
          email: mockUser.email,
          password: "StrongPass!123",
        });
        await logoutUnified(loginRes.refreshToken);
        await assert.rejects(() => refreshUnified(loginRes.refreshToken), /revoked/i);
      } finally {
        pool.query = originalQuery;
      }
    });

    it("falls back to in-memory family replay revocation on Postgres 42P01", async () => {
      const originalQuery = pool.query.bind(pool);
      const { query } = createMockPoolQuery(mockUser, { simulateMissingTable: true });
      pool.query = query;

      try {
        const familyId = crypto.randomUUID();
        const r1 = makeToken(
          {
            id: mockUser.id,
            role: mockUser.role,
            type: "refresh",
            jti: crypto.randomUUID(),
            familyId,
          },
          env.jwtRefreshSecret,
        );

        const rotated = await refreshUnified(r1);
        const r2 = rotated.refreshToken;
        assert.notEqual(r2, r1);

        // Replay r1 in fallback mode -> revokes familyId so r2 is also rejected
        await assert.rejects(() => refreshUnified(r1), /revoked/i);
        await assert.rejects(() => refreshUnified(r2), /revoked/i);
      } finally {
        pool.query = originalQuery;
      }
    });

    it("rejects missing auth_sessions table (42P01) in production instead of using in-memory fallback", async () => {
      const originalQuery = pool.query.bind(pool);
      const originalIsProd = env.isProduction;
      const { query } = createMockPoolQuery(mockUser, { simulateMissingTable: true });
      pool.query = query;
      env.isProduction = true;

      try {
        await assert.rejects(
          () => loginUnified({ email: mockUser.email, password: "StrongPass!123" }),
          (err) => err?.statusCode === 503 && /session store unavailable/i.test(err.message),
        );

        const r1 = makeToken(
          {
            id: mockUser.id,
            role: mockUser.role,
            type: "refresh",
            jti: crypto.randomUUID(),
            familyId: crypto.randomUUID(),
          },
          env.jwtRefreshSecret,
        );
        await assert.rejects(
          () => refreshUnified(r1),
          (err) => err?.statusCode === 503 && /session store unavailable/i.test(err.message),
        );
      } finally {
        env.isProduction = originalIsProd;
        pool.query = originalQuery;
      }
    });
  });

  describe("7. Rejected CORS Response Status", () => {
    it("returns 403 Forbidden JSON envelope for disallowed CORS origins in production", async () => {
      const originalIsProd = env.isProduction;
      const originalCors = env.corsOrigins;
      env.isProduction = true;
      env.corsOrigins = ["https://allowed.unimate.test"];

      const { default: app } = await import("../src/app.js");
      const server = app.listen(0);
      const { port } = server.address();

      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/v1/health`, {
          headers: { Origin: "https://evil.attacker.test" },
        });
        assert.equal(res.status, 403);
        const body = await res.json();
        assert.equal(body.success, false);
        assert.match(body.error?.message || "", /not allowed by CORS/i);
        assert.equal(res.headers.get("access-control-allow-origin"), null);
      } finally {
        env.isProduction = originalIsProd;
        env.corsOrigins = originalCors;
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });

  describe("8. Admin Department Isolation on Student Detail Endpoints", () => {
    it("blocks regular admin from reading students outside their department while allowing super_admin", async () => {
      const originalQuery = pool.query.bind(pool);
      const deptAStudent = {
        id: "30000000-0000-0000-0000-000000000001",
        user_id: "10000000-0000-0000-0000-000000000011",
        roll_number: "CS-1",
        batch: 2024,
        department_id: 1,
        email: "a@unimate.test",
        name: "Student A",
      };
      const deptBStudent = {
        id: "30000000-0000-0000-0000-000000000002",
        user_id: "10000000-0000-0000-0000-000000000012",
        roll_number: "IT-1",
        batch: 2024,
        department_id: 2,
        email: "b@unimate.test",
        name: "Student B",
      };

      pool.query = async (sql, params = []) => {
        if (/FROM users u[\s\S]*LEFT JOIN admins/i.test(sql)) {
          if (params[0] === "10000000-0000-0000-0000-000000000091") {
            return {
              rows: [{ id: params[0], role: "admin", is_active: true, admin_department_id: 1 }],
            };
          }
          return {
            rows: [{ id: params[0], role: "super_admin", is_active: true, admin_department_id: null }],
          };
        }
        if (/FROM students s[\s\S]*WHERE s\.id = \$1/i.test(sql)) {
          return {
            rows: params[0] === deptBStudent.id ? [deptBStudent] : [deptAStudent],
          };
        }
        if (/FROM enrollments e/i.test(sql) || /FROM grades/i.test(sql)) {
          return { rows: [] };
        }
        if (/COUNT\(ar\.id\)/i.test(sql)) {
          return { rows: [{ present_count: 0, leave_count: 0, total_lectures: 0 }] };
        }
        return { rows: [] };
      };

      const { default: app } = await import("../src/app.js");
      const server = app.listen(0);
      const { port } = server.address();

      try {
        const deptAdminToken = makeToken({
          id: "10000000-0000-0000-0000-000000000091",
          role: "admin",
          type: "access",
        });
        const superAdminToken = makeToken({
          id: "10000000-0000-0000-0000-000000000092",
          role: "super_admin",
          type: "access",
        });

        const crossRes = await fetch(`http://127.0.0.1:${port}/api/v1/students/${deptBStudent.id}`, {
          headers: { Authorization: `Bearer ${deptAdminToken}` },
        });
        assert.equal(crossRes.status, 403);

        const superRes = await fetch(`http://127.0.0.1:${port}/api/v1/students/${deptBStudent.id}`, {
          headers: { Authorization: `Bearer ${superAdminToken}` },
        });
        assert.equal(superRes.status, 200);
      } finally {
        pool.query = originalQuery;
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });
});
