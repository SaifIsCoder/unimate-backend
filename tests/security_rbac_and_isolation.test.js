import test, { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

// Configure test environment before importing app
process.env.NODE_ENV = process.env.NODE_ENV || "test";
process.env.PORT = "0";

const { default: app } = await import("../src/app.js");
const { default: env } = await import("../src/config/env.js");
const { pool } = await import("../src/config/db.js");

describe("Security, RBAC, Student Data Isolation & Cross-Offering Authorization Suite", () => {
  let server;
  let baseUrl;

  // Real Database Seeded Users
  const USERS = {
    admin: {
      userId: "10000000-0000-0000-0000-000000000002",
      role: "admin",
      email: "admin@unimate.com",
    },
    teacherOwner: {
      userId: "10000000-0000-0000-0000-000000000003",
      teacherId: "20000000-0000-0000-0000-000000000003",
      role: "teacher",
      email: "teacher1@unimate.com",
    },
    teacherNonOwner: {
      userId: "10000000-0000-0000-0000-000000000203",
      teacherId: "20000000-0000-0000-0000-000000000203",
      role: "teacher",
      email: "prof.davis@unimate.com",
    },
    studentA: {
      userId: "10000000-0000-0000-0000-000000000005",
      studentId: "20000000-0000-0000-0000-000000000005",
      rollNumber: "STD-001",
      role: "student",
      email: "student1@unimate.com",
    },
    studentB: {
      userId: "10000000-0000-0000-0000-000000000006",
      studentId: "20000000-0000-0000-0000-000000000006",
      rollNumber: "STD-002",
      role: "student",
      email: "student2@unimate.com",
    },
  };

  // Course offerings
  // Offering 1: CS101, taught by teacherOwner (20000000-0000-0000-0000-000000000003)
  const OFFERING_1_ID = "40000000-0000-0000-0000-000000000001";
  // Offering 3: SE101, taught by teacherNonOwner (20000000-0000-0000-0000-000000000203)
  const OFFERING_3_ID = "40000000-0000-0000-0000-000000000003";

  function createToken(user, options = {}) {
    const secret = options.secret || env.jwtSecret;
    return jwt.sign(
      { id: user.userId, role: user.role },
      secret,
      { expiresIn: options.expiresIn || "1h" }
    );
  }

  const tokens = {};

  before(async () => {
    tokens.admin = createToken(USERS.admin);
    tokens.teacherOwner = createToken(USERS.teacherOwner);
    tokens.teacherNonOwner = createToken(USERS.teacherNonOwner);
    tokens.studentA = createToken(USERS.studentA);
    tokens.studentB = createToken(USERS.studentB);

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

  // Helper for requests
  async function api(method, path, options = {}) {
    const url = `${baseUrl}${path}`;
    const headers = {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
    };

    const res = await fetch(url, {
      method,
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    let body = null;
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      body = await res.json();
    }
    return { status: res.status, headers: res.headers, body };
  }

  // ── 1. Authentication & Token Verification ─────────────────────────────────
  describe("1. Authentication & Token Verification", () => {
    it("should reject request with 401 when Authorization header is missing", async () => {
      const res = await api("GET", "/api/v1/students/me");
      assert.equal(res.status, 401);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Authentication token is required");
    });

    it("should reject request with 401 when Authorization scheme is not Bearer", async () => {
      const res = await api("GET", "/api/v1/students/me", {
        headers: { Authorization: `Basic ${tokens.studentA}` },
      });
      assert.equal(res.status, 401);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Authentication token is required");
    });

    it("should reject request with 401 when token is invalid/garbage", async () => {
      const res = await api("GET", "/api/v1/students/me", {
        headers: { Authorization: "Bearer this-is-not-a-valid-jwt-token" },
      });
      assert.equal(res.status, 401);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Invalid or expired authentication token");
    });

    it("should reject token signed with wrong secret with 401", async () => {
      const forgedToken = createToken(USERS.studentA, { secret: "completely-wrong-secret-key-123456" });
      const res = await api("GET", "/api/v1/students/me", { token: forgedToken });
      assert.equal(res.status, 401);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Invalid or expired authentication token");
    });

    it("should reject token for non-existent user with 401", async () => {
      const phantomToken = jwt.sign(
        { id: "00000000-0000-0000-0000-000000000999", role: "student" },
        env.jwtSecret,
        { expiresIn: "1h" }
      );
      const res = await api("GET", "/api/v1/students/me", { token: phantomToken });
      assert.equal(res.status, 401);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "User account no longer exists");
    });
  });

  // ── 2. Role-Based Access Control (RBAC) Enforcement ─────────────────────────
  describe("2. Role-Based Access Control (RBAC)", () => {
    it("Student must NOT access Admin users endpoint (GET /api/v1/users -> 403)", async () => {
      const res = await api("GET", "/api/v1/users", { token: tokens.studentA });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.ok(res.body.error.message.includes("not authorized"));
    });

    it("Student must NOT access Admin students directory (GET /api/v1/students -> 403)", async () => {
      const res = await api("GET", "/api/v1/students", { token: tokens.studentA });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Student must NOT access Admin course creation (POST /api/v1/courses -> 403)", async () => {
      const res = await api("POST", "/api/v1/courses", {
        token: tokens.studentA,
        body: { code: "HACK101", title: "Unauthorized", credit_hours: 3 },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Student must NOT access Admin enrollment creation (POST /api/v1/enrollments -> 403)", async () => {
      const res = await api("POST", "/api/v1/enrollments", {
        token: tokens.studentA,
        body: { student_id: USERS.studentA.studentId, offering_id: OFFERING_1_ID },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Student must NOT access Teacher grade submission (POST /api/v1/grades -> 403)", async () => {
      const res = await api("POST", "/api/v1/grades", {
        token: tokens.studentA,
        body: {
          student_id: USERS.studentA.studentId,
          offering_id: OFFERING_1_ID,
          assessment_type: "midterm",
          title: "Forged Midterm",
          score: 100,
          max_score: 100,
        },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Student must NOT access Teacher attendance recording (POST /api/v1/attendance -> 403)", async () => {
      const res = await api("POST", "/api/v1/attendance", {
        token: tokens.studentA,
        body: {
          offering_id: OFFERING_1_ID,
          date: "2026-11-22",
          records: [{ student_id: USERS.studentA.studentId, status: "present" }],
        },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Student must NOT access Teacher assignment creation (POST /api/v1/assignments -> 403)", async () => {
      const res = await api("POST", "/api/v1/assignments", {
        token: tokens.studentA,
        body: {
          offering_id: OFFERING_1_ID,
          title: "Malicious Assignment",
          due_date: "2026-12-01T00:00:00.000Z",
          total_points: 100,
        },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Teacher must NOT access Admin user management (GET /api/v1/users -> 403)", async () => {
      const res = await api("GET", "/api/v1/users", { token: tokens.teacherOwner });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Teacher must NOT access Admin student directory (GET /api/v1/students -> 403)", async () => {
      const res = await api("GET", "/api/v1/students", { token: tokens.teacherOwner });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Teacher must NOT access Admin deletion (DELETE /api/v1/admins/:id -> 403)", async () => {
      const res = await api("DELETE", "/api/v1/admins/20000000-0000-0000-0000-000000000002", {
        token: tokens.teacherOwner,
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Admin CAN access Admin students directory (GET /api/v1/students -> 200)", async () => {
      const res = await api("GET", "/api/v1/students", { token: tokens.admin });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok(Array.isArray(res.body.data.data || res.body.data));
    });
  });

  // ── 3. Student Data Isolation ──────────────────────────────────────────────
  describe("3. Student Data Isolation (Student A vs Student B)", () => {
    it("Student A must NOT view Student B's transcript (GET /grades/student/:studentBId/transcript -> 403)", async () => {
      const res = await api("GET", `/api/v1/grades/student/${USERS.studentB.studentId}/transcript`, {
        token: tokens.studentA,
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Forbidden: You can only view your own transcript");
    });

    it("Student A CAN view their own transcript (GET /grades/student/:studentAId/transcript -> 200)", async () => {
      const res = await api("GET", `/api/v1/grades/student/${USERS.studentA.studentId}/transcript`, {
        token: tokens.studentA,
      });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok("cgpa" in res.body.data);
      assert.ok(Array.isArray(res.body.data.courses));
    });

    it("Student A must NOT view Student B's course grade calculation (GET /grades/student/:studentBId/offering/:id/calculation -> 403)", async () => {
      const res = await api(
        "GET",
        `/api/v1/grades/student/${USERS.studentB.studentId}/offering/${OFFERING_1_ID}/calculation`,
        { token: tokens.studentA }
      );
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Forbidden: You can only view your own grades");
    });

    it("Student A CAN view their own course grade calculation (GET /grades/student/:studentAId/offering/:id/calculation -> 200)", async () => {
      const res = await api(
        "GET",
        `/api/v1/grades/student/${USERS.studentA.studentId}/offering/${OFFERING_1_ID}/calculation`,
        { token: tokens.studentA }
      );
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok("final_marks" in res.body.data);
      assert.ok("letter_grade" in res.body.data);
    });

    it("Student A must NOT view Student B's master profile by ID (GET /students/:studentBId -> 403)", async () => {
      const res = await api("GET", `/api/v1/students/${USERS.studentB.studentId}`, {
        token: tokens.studentA,
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Student A must NOT view Student B's enrollments by ID (GET /students/:studentBId/enrollments -> 403)", async () => {
      const res = await api("GET", `/api/v1/students/${USERS.studentB.studentId}/enrollments`, {
        token: tokens.studentA,
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Student A must NOT modify Student B's profile (PATCH /students/:studentBId -> 403)", async () => {
      const res = await api("PATCH", `/api/v1/students/${USERS.studentB.studentId}`, {
        token: tokens.studentA,
        body: { phone: "+92 399 9999999" },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
    });

    it("Student A calling GET /students/me returns Student A's identity (STD-001) and never Student B's", async () => {
      const res = await api("GET", "/api/v1/students/me", { token: tokens.studentA });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data.roll_number, USERS.studentA.rollNumber);
      assert.notEqual(res.body.data.roll_number, USERS.studentB.rollNumber);
    });

    it("Student A calling GET /grades/my returns strictly Student A's academic summary", async () => {
      const res = await api("GET", "/api/v1/grades/my", { token: tokens.studentA });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok("cgpa" in res.body.data);
      assert.ok("courses" in res.body.data);
    });

    it("Student A calling GET /attendance/my returns strictly Student A's attendance summary", async () => {
      const res = await api("GET", "/api/v1/attendance/my", { token: tokens.studentA });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok("averageAttendance" in res.body.data);
      assert.ok(Array.isArray(res.body.data.courses));
    });

    it("Student A calling GET /schedules returns strictly Student A's enrolled course schedule", async () => {
      const res = await api("GET", "/api/v1/schedules", { token: tokens.studentA });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok(Array.isArray(res.body.data) || (res.body.data && typeof res.body.data.days === "object"));
    });

    it("Student A calling GET /assignments/my returns strictly Student A's assignments", async () => {
      const res = await api("GET", "/api/v1/assignments/my", { token: tokens.studentA });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok(Array.isArray(res.body.data));
    });

    it("Student A calling GET /grades/my/transcript returns 200 with Student A's transcript", async () => {
      const res = await api("GET", "/api/v1/grades/my/transcript", { token: tokens.studentA });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok(res.body.data);
    });

    it("Student A calling POST /grades/my/gpa-goals rejects invalid studyIntensity with 400 (not 500)", async () => {
      const res = await api("POST", "/api/v1/grades/my/gpa-goals", {
        token: tokens.studentA,
        body: { targetCgpa: 3.5, studyIntensity: "invalid_mode" },
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.success, false);
    });

    it("Student A requesting offering attendance stats only receives their own record, filtering out Student B", async () => {
      // Both Student A and Student B are enrolled in OFFERING_1_ID
      const res = await api("GET", `/api/v1/attendance/offering/${OFFERING_1_ID}`, {
        token: tokens.studentA,
      });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      const records = res.body.data.data || res.body.data;
      assert.ok(Array.isArray(records));

      // Must NOT contain Student B's record
      const studentBRecord = records.find(
        (r) => String(r.student_id) === String(USERS.studentB.studentId)
      );
      assert.equal(studentBRecord, undefined, "Student B's attendance must be filtered out for Student A");

      // May contain Student A's record if recorded
      if (records.length > 0) {
        assert.equal(records[0].student_id, USERS.studentA.studentId);
      }
    });
  });

  // ── 4. Cross-Offering Teacher Authorization ────────────────────────────────
  describe("4. Cross-Offering Teacher Authorization", () => {
    // Teacher Owner teaches Offering 1 (CS101)
    // Teacher NonOwner teaches Offering 3 (SE101), NOT Offering 1

    it("Teacher NonOwner must NOT submit grades for Offering 1 (POST /grades -> 403 Forbidden)", async () => {
      const res = await api("POST", "/api/v1/grades", {
        token: tokens.teacherNonOwner,
        body: {
          student_id: USERS.studentA.studentId,
          offering_id: OFFERING_1_ID,
          assessment_type: "midterm",
          title: "Unauthorized Grade",
          score: 88,
          max_score: 100,
        },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Forbidden: You do not own this offering");
    });

    it("Teacher NonOwner must NOT record attendance for Offering 1 (POST /attendance -> 403 Forbidden)", async () => {
      const res = await api("POST", "/api/v1/attendance", {
        token: tokens.teacherNonOwner,
        body: {
          offering_id: OFFERING_1_ID,
          date: "2026-11-23",
          records: [{ student_id: USERS.studentA.studentId, status: "present" }],
        },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Forbidden: You do not own this offering");
    });

    it("Teacher NonOwner must NOT create attendance session for Offering 1 (POST /attendance/sessions -> 403)", async () => {
      const res = await api("POST", "/api/v1/attendance/sessions", {
        token: tokens.teacherNonOwner,
        body: {
          offering_id: OFFERING_1_ID,
          date: "2026-11-24",
        },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Forbidden: You do not own this offering");
    });

    it("Teacher NonOwner must NOT create assignments for Offering 1 (POST /assignments -> 403 Forbidden)", async () => {
      const res = await api("POST", "/api/v1/assignments", {
        token: tokens.teacherNonOwner,
        body: {
          offering_id: OFFERING_1_ID,
          title: "Unauthorized Assignment",
          due_date: "2026-12-05T00:00:00.000Z",
          total_points: 50,
        },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Forbidden: You do not own this offering");
    });

    it("Teacher NonOwner must NOT create schedules for Offering 1 (POST /schedules -> 403 Forbidden)", async () => {
      const res = await api("POST", "/api/v1/schedules", {
        token: tokens.teacherNonOwner,
        body: {
          offering_id: OFFERING_1_ID,
          day_of_week: "Monday",
          start_time: "09:00:00",
          end_time: "10:30:00",
          room: "Lab 3",
        },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Forbidden: You do not own this offering");
    });

    it("Teacher NonOwner must NOT view grades for Offering 1 (GET /grades/offering/:offering1Id -> 403)", async () => {
      const res = await api("GET", `/api/v1/grades/offering/${OFFERING_1_ID}`, {
        token: tokens.teacherNonOwner,
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Forbidden: You do not own this offering");
    });

    it("Teacher NonOwner must NOT view class roster for Offering 1 (GET /enrollments/offering/:offering1Id -> 403)", async () => {
      const res = await api("GET", `/api/v1/enrollments/offering/${OFFERING_1_ID}`, {
        token: tokens.teacherNonOwner,
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.message, "Forbidden: You do not own this offering");
    });

    it("Teacher Owner CAN view class roster for Offering 1 (GET /enrollments/offering/:offering1Id -> 200)", async () => {
      const res = await api("GET", `/api/v1/enrollments/offering/${OFFERING_1_ID}`, {
        token: tokens.teacherOwner,
      });
      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok(Array.isArray(res.body.data.data));
    });
  });

  // ── 5. Standardized Response Schemas ───────────────────────────────────────
  describe("5. Standardized Response Schema Conformance", () => {
    it("Success responses must strictly conform to { success: true, data: ... }", async () => {
      const res = await api("GET", "/health");
      assert.equal(res.status, 200);
      assert.equal(typeof res.body, "object");
      assert.equal(res.body.success, true);
      assert.ok("data" in res.body);
      assert.equal(res.body.error, undefined);
    });

    it("Error responses (401) must strictly conform to { success: false, error: { message, ... } }", async () => {
      const res = await api("GET", "/api/v1/students/me");
      assert.equal(res.status, 401);
      assert.equal(res.body.success, false);
      assert.equal(typeof res.body.error, "object");
      assert.equal(typeof res.body.error.message, "string");
      assert.equal(res.body.data, undefined);
    });

    it("Error responses (403) must strictly conform to { success: false, error: { message, ... } }", async () => {
      const res = await api("GET", "/api/v1/users", { token: tokens.studentA });
      assert.equal(res.status, 403);
      assert.equal(res.body.success, false);
      assert.equal(typeof res.body.error, "object");
      assert.equal(typeof res.body.error.message, "string");
      assert.equal(res.body.data, undefined);
    });

    it("Error responses (404) must strictly conform to { success: false, error: { message, type } }", async () => {
      const res = await api("GET", `/api/v1/non-existent-route-${Date.now()}`);
      assert.equal(res.status, 404);
      assert.equal(res.body.success, false);
      assert.equal(typeof res.body.error, "object");
      assert.equal(res.body.error.message, "Route not found");
      assert.ok(res.body.error.type, "Error type must be present");
    });
  });
});
