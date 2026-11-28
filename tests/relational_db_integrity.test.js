import test, { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { pool } from "../src/config/db.js";

describe("Relational Database Integrity & Schema Constraints Suite", () => {
  let dbClient;

  before(async () => {
    dbClient = await pool.connect();
  });

  after(async () => {
    if (dbClient) {
      dbClient.release();
    }
    await pool.end();
  });

  describe("1. Foreign Key (FK) Integrity Enforcement", () => {
    it("should reject enrollment insertion with non-existent student_id (FK violation 23503)", async () => {
      await dbClient.query("BEGIN");
      try {
        const nonExistentStudentId = "00000000-0000-0000-0000-000000000999";
        const validOfferingId = "40000000-0000-0000-0000-000000000001";

        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO enrollments (student_id, offering_id, status) VALUES ($1, $2, 'enrolled')",
            [nonExistentStudentId, validOfferingId]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected FK violation error");
        assert.equal(error.code, "23503", "PostgreSQL error code should be 23503 (foreign_key_violation)");
        assert.ok(error.message.includes("violates foreign key constraint"), "Message should mention foreign key violation");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });

    it("should reject enrollment insertion with non-existent offering_id (FK violation 23503)", async () => {
      await dbClient.query("BEGIN");
      try {
        const validStudentId = "20000000-0000-0000-0000-000000000005";
        const nonExistentOfferingId = "00000000-0000-0000-0000-000000000999";

        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO enrollments (student_id, offering_id, status) VALUES ($1, $2, 'enrolled')",
            [validStudentId, nonExistentOfferingId]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected FK violation error");
        assert.equal(error.code, "23503", "PostgreSQL error code should be 23503 (foreign_key_violation)");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });

    it("should reject attendance session insertion with non-existent offering_id (FK violation 23503)", async () => {
      await dbClient.query("BEGIN");
      try {
        const nonExistentOfferingId = "00000000-0000-0000-0000-000000000999";

        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO attendance_sessions (offering_id, date) VALUES ($1, '2026-11-25')",
            [nonExistentOfferingId]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected FK violation error");
        assert.equal(error.code, "23503");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });

    it("should reject attendance record insertion with non-existent session_id (FK violation 23503)", async () => {
      await dbClient.query("BEGIN");
      try {
        const nonExistentSessionId = "00000000-0000-0000-0000-000000000999";
        const validEnrollmentId = "50000000-0000-0000-0000-000000000001";

        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO attendance_records (session_id, enrollment_id, status) VALUES ($1, $2, 'present')",
            [nonExistentSessionId, validEnrollmentId]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected FK violation error");
        assert.equal(error.code, "23503");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });

    it("should reject grade insertion with non-existent enrollment_id (FK violation 23503)", async () => {
      await dbClient.query("BEGIN");
      try {
        const nonExistentEnrollmentId = "00000000-0000-0000-0000-000000000999";

        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score) VALUES ($1, 'midterm', 'Mid Exam', 85, 100)",
            [nonExistentEnrollmentId]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected FK violation error");
        assert.equal(error.code, "23503");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });
  });

  describe("2. Unique Constraints & Duplicate Prevention Enforcement", () => {
    it("should prevent duplicate student enrollments in the same offering (Unique violation 23505)", async () => {
      await dbClient.query("BEGIN");
      try {
        const studentId = "20000000-0000-0000-0000-000000000005";
        const offeringId = "40000000-0000-0000-0000-000000000001";

        // Verify enrollment exists
        const existing = await dbClient.query(
          "SELECT id FROM enrollments WHERE student_id = $1 AND offering_id = $2",
          [studentId, offeringId]
        );
        assert.ok(existing.rows.length > 0, "Initial enrollment must exist");

        // Attempt duplicate insert
        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO enrollments (student_id, offering_id, status) VALUES ($1, $2, 'enrolled')",
            [studentId, offeringId]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected duplicate enrollment unique violation");
        assert.equal(error.code, "23505", "PostgreSQL error code should be 23505 (unique_violation)");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });

    it("should prevent duplicate attendance sessions on the same date for the same offering (Unique violation 23505)", async () => {
      await dbClient.query("BEGIN");
      try {
        const offeringId = "40000000-0000-0000-0000-000000000001";
        const sessionDate = "2026-11-20";

        // Insert first session
        await dbClient.query(
          "INSERT INTO attendance_sessions (offering_id, date) VALUES ($1, $2)",
          [offeringId, sessionDate]
        );

        // Attempt duplicate insert
        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO attendance_sessions (offering_id, date) VALUES ($1, $2)",
            [offeringId, sessionDate]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected duplicate attendance session violation");
        assert.equal(error.code, "23505", "PostgreSQL error code should be 23505 (unique_violation)");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });

    it("should prevent duplicate attendance records for the same student in the same session (Unique violation 23505)", async () => {
      await dbClient.query("BEGIN");
      try {
        const offeringId = "40000000-0000-0000-0000-000000000001";
        const enrollmentId = "50000000-0000-0000-0000-000000000001";
        const sessionDate = "2026-11-21";

        // Create a temporary session
        const sessionRes = await dbClient.query(
          "INSERT INTO attendance_sessions (offering_id, date) VALUES ($1, $2) RETURNING id",
          [offeringId, sessionDate]
        );
        const sessionId = sessionRes.rows[0].id;

        // Insert first attendance record
        await dbClient.query(
          "INSERT INTO attendance_records (session_id, enrollment_id, status) VALUES ($1, $2, 'present')",
          [sessionId, enrollmentId]
        );

        // Attempt duplicate record insert for same session and enrollment
        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO attendance_records (session_id, enrollment_id, status) VALUES ($1, $2, 'absent')",
            [sessionId, enrollmentId]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected duplicate attendance record violation");
        assert.equal(error.code, "23505", "PostgreSQL error code should be 23505 (unique_violation)");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });

    it("should prevent duplicate student assignment submissions (Unique violation 23505)", async () => {
      await dbClient.query("BEGIN");
      try {
        const studentId = "20000000-0000-0000-0000-000000000005";
        const offeringId = "40000000-0000-0000-0000-000000000001";

        // Create temporary assignment
        const assignRes = await dbClient.query(
          "INSERT INTO assignments (offering_id, title, due_date, total_points) VALUES ($1, 'Integrity Test Assignment', '2026-12-01', 100) RETURNING id",
          [offeringId]
        );
        const assignmentId = assignRes.rows[0].id;

        // Insert first submission with valid status 'pending'
        await dbClient.query(
          "INSERT INTO student_assignments (student_id, assignment_id, status) VALUES ($1, $2, 'pending')",
          [studentId, assignmentId]
        );

        // Attempt duplicate submission for same student and assignment
        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO student_assignments (student_id, assignment_id, status) VALUES ($1, $2, 'done')",
            [studentId, assignmentId]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected duplicate student assignment violation");
        assert.equal(error.code, "23505", "PostgreSQL error code should be 23505 (unique_violation)");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });

    it("should prevent duplicate major exam grades for the same enrollment (Unique violation 23505 on idx_grades_unique_assessment)", async () => {
      await dbClient.query("BEGIN");
      try {
        const enrollmentId = "50000000-0000-0000-0000-000000000001";

        // Check if midterm exists or insert one
        const existing = await dbClient.query(
          "SELECT id FROM grades WHERE enrollment_id = $1 AND assessment_type = 'midterm' AND reference_id IS NULL",
          [enrollmentId]
        );
        if (existing.rows.length === 0) {
          await dbClient.query(
            "INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score) VALUES ($1, 'midterm', 'Midterm Exam', 85, 100)",
            [enrollmentId]
          );
        }

        // Attempt inserting a second midterm grade for the same enrollment
        let error = null;
        try {
          await dbClient.query(
            "INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score) VALUES ($1, 'midterm', 'Another Midterm', 90, 100)",
            [enrollmentId]
          );
        } catch (err) {
          error = err;
        }

        assert.ok(error, "Expected duplicate midterm grade violation");
        assert.equal(error.code, "23505", "PostgreSQL error code should be 23505 (unique_violation)");
      } finally {
        await dbClient.query("ROLLBACK");
      }
    });
  });
});
