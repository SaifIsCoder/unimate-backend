import test, { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  calculateAttendanceStats,
  calculateCGPA,
  calculateRawMarks,
  getGradePoint,
  getGradePointDetails,
  transformTranscriptData,
} from "../src/utils/academic-rules.js";

describe("Academic Calculation & Rule Correctness Suite", () => {
  describe("1. UOS Grade Scale & Grade Point (GP) Mapping", () => {
    it("should return A+ with 4.00 GP for marks >= 85", () => {
      assert.deepEqual(getGradePointDetails(85), { grade: "A+", gp: 4.00 });
      assert.deepEqual(getGradePointDetails(92), { grade: "A+", gp: 4.00 });
      assert.deepEqual(getGradePointDetails(100), { grade: "A+", gp: 4.00 });
      assert.equal(getGradePoint(85), 4.00);
    });

    it("should return A with 4.00 GP for marks between 80 and 84", () => {
      assert.deepEqual(getGradePointDetails(80), { grade: "A", gp: 4.00 });
      assert.deepEqual(getGradePointDetails(84), { grade: "A", gp: 4.00 });
      assert.equal(getGradePoint(80), 4.00);
      assert.equal(getGradePoint(84), 4.00);
    });

    it("should correctly map B+ scale (75 to 79 marks)", () => {
      assert.deepEqual(getGradePointDetails(79), { grade: "B+", gp: 3.94 });
      assert.deepEqual(getGradePointDetails(78), { grade: "B+", gp: 3.87 });
      assert.deepEqual(getGradePointDetails(77), { grade: "B+", gp: 3.80 });
      assert.deepEqual(getGradePointDetails(76), { grade: "B+", gp: 3.74 });
      assert.deepEqual(getGradePointDetails(75), { grade: "B+", gp: 3.67 });
    });

    it("should correctly map B scale (70 to 74 marks)", () => {
      assert.deepEqual(getGradePointDetails(74), { grade: "B", gp: 3.60 });
      assert.deepEqual(getGradePointDetails(72), { grade: "B", gp: 3.47 });
      assert.deepEqual(getGradePointDetails(70), { grade: "B", gp: 3.34 });
    });

    it("should correctly map B- scale (65 to 69 marks)", () => {
      assert.deepEqual(getGradePointDetails(69), { grade: "B-", gp: 3.27 });
      assert.deepEqual(getGradePointDetails(67), { grade: "B-", gp: 3.14 });
      assert.deepEqual(getGradePointDetails(65), { grade: "B-", gp: 3.00 });
    });

    it("should correctly map C+ scale (60 to 64 marks)", () => {
      assert.deepEqual(getGradePointDetails(64), { grade: "C+", gp: 2.92 });
      assert.deepEqual(getGradePointDetails(62), { grade: "C+", gp: 2.78 });
      assert.deepEqual(getGradePointDetails(60), { grade: "C+", gp: 2.64 });
    });

    it("should correctly map C scale (55 to 59 marks)", () => {
      assert.deepEqual(getGradePointDetails(59), { grade: "C", gp: 2.57 });
      assert.deepEqual(getGradePointDetails(57), { grade: "C", gp: 2.43 });
      assert.deepEqual(getGradePointDetails(55), { grade: "C", gp: 2.30 });
    });

    it("should correctly map C- scale (50 to 54 marks)", () => {
      assert.deepEqual(getGradePointDetails(54), { grade: "C-", gp: 2.24 });
      assert.deepEqual(getGradePointDetails(52), { grade: "C-", gp: 2.12 });
      assert.deepEqual(getGradePointDetails(50), { grade: "C-", gp: 2.00 });
    });

    it("should correctly map D scale (40 to 49 marks)", () => {
      assert.deepEqual(getGradePointDetails(49), { grade: "D", gp: 1.90 });
      assert.deepEqual(getGradePointDetails(45), { grade: "D", gp: 1.50 });
      assert.deepEqual(getGradePointDetails(40), { grade: "D", gp: 1.00 });
    });

    it("should return F with 0.00 GP for marks < 40", () => {
      assert.deepEqual(getGradePointDetails(39), { grade: "F", gp: 0.00 });
      assert.deepEqual(getGradePointDetails(20), { grade: "F", gp: 0.00 });
      assert.deepEqual(getGradePointDetails(0), { grade: "F", gp: 0.00 });
      assert.equal(getGradePoint(39), 0.00);
      assert.equal(getGradePoint(0), 0.00);
    });

    it("should handle fractional marks with Math.ceil rounding as specified in rules", () => {
      // 74.1 rounds up to 75 -> B+ (3.67)
      assert.deepEqual(getGradePointDetails(74.1), { grade: "B+", gp: 3.67 });
      // 39.2 rounds up to 40 -> D (1.00)
      assert.deepEqual(getGradePointDetails(39.2), { grade: "D", gp: 1.00 });
      // 79.01 rounds up to 80 -> A (4.00)
      assert.deepEqual(getGradePointDetails(79.01), { grade: "A", gp: 4.00 });
      // 84.05 rounds up to 85 -> A+ (4.00)
      assert.deepEqual(getGradePointDetails(84.05), { grade: "A+", gp: 4.00 });
    });

    it("should handle negative marks gracefully by clamping to 0 (F)", () => {
      assert.deepEqual(getGradePointDetails(-5), { grade: "F", gp: 0.00 });
    });
  });

  describe("2. Weighted Raw Marks Calculation", () => {
    it("should calculate raw marks using default weights (Mid: 30%, Sessional: 20%, Final: 50%)", () => {
      const components = {
        midTerm: 80,       // 80 * 0.30 = 24.0
        sessional: 90,     // 90 * 0.20 = 18.0
        finalExam: 85,     // 85 * 0.50 = 42.5
        practical: 0,
      };
      const weights = {}; // uses defaults 30, 20, 50, 0
      const raw = calculateRawMarks(components, weights);
      assert.equal(raw, 84.5);
      assert.equal(Math.ceil(raw), 85);
      assert.deepEqual(getGradePointDetails(Math.ceil(raw)), { grade: "A+", gp: 4.00 });
    });

    it("should calculate raw marks with practical weight (Mid: 25%, Sessional: 15%, Final: 40%, Practical: 20%)", () => {
      const components = {
        midTerm: 70,       // 70 * 0.25 = 17.5
        sessional: 80,     // 80 * 0.15 = 12.0
        finalExam: 75,     // 75 * 0.40 = 30.0
        practical: 85,     // 85 * 0.20 = 17.0
      };
      const weights = {
        mid_weight: 25,
        sessional_weight: 15,
        final_weight: 40,
        practical_weight: 20,
      };
      const raw = calculateRawMarks(components, weights);
      assert.equal(raw, 76.5);
      assert.equal(Math.ceil(raw), 77);
      assert.deepEqual(getGradePointDetails(Math.ceil(raw)), { grade: "B+", gp: 3.80 });
    });

    it("should handle 100% in all components yielding exactly 100", () => {
      const components = { midTerm: 100, sessional: 100, finalExam: 100, practical: 0 };
      const raw = calculateRawMarks(components, {});
      assert.equal(raw, 100);
    });

    it("should handle 0 in all components yielding 0", () => {
      const components = { midTerm: 0, sessional: 0, finalExam: 0, practical: 0 };
      const raw = calculateRawMarks(components, {});
      assert.equal(raw, 0);
    });
  });

  describe("3. CGPA Calculation", () => {
    it("should correctly compute CGPA = Total Quality Points / Total Credit Hours", () => {
      // 3 courses: 3 cr @ 4.0 (12 QP), 3 cr @ 3.5 (10.5 QP), 4 cr @ 3.0 (12 QP)
      // Total QP = 34.5, Total Cr = 10 -> CGPA = 3.45
      const totalQualityPoints = 34.5;
      const totalCreditHours = 10;
      const cgpa = calculateCGPA(totalQualityPoints, totalCreditHours);
      assert.equal(cgpa, 3.45);
    });

    it("should return 0 when total credit hours is 0", () => {
      assert.equal(calculateCGPA(0, 0), 0);
      assert.equal(calculateCGPA(10, 0), 0);
    });

    it("should not round CGPA prematurely (preserves full precision for transcript display)", () => {
      // 10 Quality Points / 3 Credit Hours = 3.3333333... Pass null for full float precision
      const cgpa = calculateCGPA(10, 3, null);
      assert.ok(cgpa > 3.33 && cgpa < 3.34);
    });
  });

  describe("4. Attendance Statistics & 75% Examination Eligibility Threshold", () => {
    it("should declare student eligible when attendance is exactly 75%", () => {
      // 20 lectures, 0 leaves, 15 present -> 15/20 = 75.00%
      const stats = calculateAttendanceStats(20, 15, 0);
      assert.equal(stats.adjusted_total, 20);
      assert.equal(stats.attendance_percentage, 75.00);
      assert.equal(stats.is_eligible, true);
    });

    it("should declare student ineligible when attendance is below 75%", () => {
      // 20 lectures, 0 leaves, 14 present -> 14/20 = 70.00%
      const stats = calculateAttendanceStats(20, 14, 0);
      assert.equal(stats.adjusted_total, 20);
      assert.equal(stats.attendance_percentage, 70.00);
      assert.equal(stats.is_eligible, false);
    });

    it("should adjust total lectures by approved leaves before calculating percentage", () => {
      // 30 total lectures, 6 approved leaves -> adjusted_total = 24
      // 18 present -> 18/24 = 75.00% -> eligible
      const eligibleStats = calculateAttendanceStats(30, 18, 6);
      assert.equal(eligibleStats.leaves, 6);
      assert.equal(eligibleStats.adjusted_total, 24);
      assert.equal(eligibleStats.attendance_percentage, 75.00);
      assert.equal(eligibleStats.is_eligible, true);

      // 17 present -> 17/24 = 70.83% -> ineligible
      const ineligibleStats = calculateAttendanceStats(30, 17, 6);
      assert.equal(ineligibleStats.adjusted_total, 24);
      assert.equal(ineligibleStats.attendance_percentage, 70.83);
      assert.equal(ineligibleStats.is_eligible, false);
    });

    it("should handle edge case where all lectures were excused leaves (adjusted_total = 0)", () => {
      // 5 total lectures, 5 leaves -> adjusted_total = 0 -> default 100% attendance & eligible
      const stats = calculateAttendanceStats(5, 0, 5);
      assert.equal(stats.adjusted_total, 0);
      assert.equal(stats.attendance_percentage, 100);
      assert.equal(stats.is_eligible, true);
    });

    it("should handle 100% attendance", () => {
      const stats = calculateAttendanceStats(25, 25, 0);
      assert.equal(stats.adjusted_total, 25);
      assert.equal(stats.attendance_percentage, 100);
      assert.equal(stats.is_eligible, true);
    });

    it("should handle 0% attendance", () => {
      const stats = calculateAttendanceStats(25, 0, 0);
      assert.equal(stats.adjusted_total, 25);
      assert.equal(stats.attendance_percentage, 0);
      assert.equal(stats.is_eligible, false);
    });
  });

  describe("5. Transcript Data Transformation", () => {
    it("should aggregate grades across multiple offerings and compute correct course GP, quality points, and overall CGPA", () => {
      const rawData = [
        // Offering 1: CS101 (3 credit hours)
        {
          id: "grade-1",
          offering_id: "off-1",
          semester: "Fall 2024",
          course_code: "CS101",
          course_title: "Programming",
          credit_hours: 3,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "midterm",
          score: 80,
          max_score: 100,
        },
        {
          id: "grade-2",
          offering_id: "off-1",
          semester: "Fall 2024",
          course_code: "CS101",
          course_title: "Programming",
          credit_hours: 3,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "sessional",
          score: 20,
          max_score: 20, // 100%
        },
        {
          id: "grade-3",
          offering_id: "off-1",
          semester: "Fall 2024",
          course_code: "CS101",
          course_title: "Programming",
          credit_hours: 3,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "final",
          score: 85,
          max_score: 100, // 85%
        },
        // Offering 2: CS201 (4 credit hours)
        {
          id: "grade-4",
          offering_id: "off-2",
          semester: "Fall 2024",
          course_code: "CS201",
          course_title: "Data Structures",
          credit_hours: 4,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "midterm",
          score: 70,
          max_score: 100,
        },
        {
          id: "grade-5",
          offering_id: "off-2",
          semester: "Fall 2024",
          course_code: "CS201",
          course_title: "Data Structures",
          credit_hours: 4,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "final",
          score: 70,
          max_score: 100,
        },
      ];

      const transcript = transformTranscriptData(rawData);

      assert.equal(transcript.total_credit_hours, 7);
      assert.equal(transcript.courses.length, 2);

      // Course 1: CS101:
      // mid: 80% (24), sessional: 100% (20), final: 85% (42.5) -> raw = 86.5 -> ceil = 87 -> A+ (4.00)
      // Quality points = 4.00 * 3 = 12.0
      const c1 = transcript.courses.find((c) => c.course_code === "CS101");
      assert.equal(c1.final_marks, 87);
      assert.equal(c1.letter_grade, "A+");
      assert.equal(c1.grade_point, 4.00);
      assert.equal(c1.quality_points, 12.0);

      // Course 2: CS201:
      // mid: 70% (21), sessional: 0, final: 70% (35) -> raw = 56 -> C (2.36)
      // Quality points = 2.36 * 4 = 9.44
      const c2 = transcript.courses.find((c) => c.course_code === "CS201");
      assert.equal(c2.final_marks, 56);
      assert.equal(c2.letter_grade, "C");
      assert.equal(c2.grade_point, 2.36);
      assert.equal(c2.quality_points, 9.44);

      // Overall CGPA = (12.0 + 9.44) / 7 = 21.44 / 7 = 3.062857... (rounded to 3.06)
      const expectedCgpa = (12.0 + 9.44) / 7;
      assert.ok(Math.abs(transcript.cgpa - 3.06) < 0.01 || Math.abs(transcript.cgpa_raw - expectedCgpa) < 0.0001);
    });
  });
});
