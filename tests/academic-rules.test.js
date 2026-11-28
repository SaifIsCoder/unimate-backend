import { test, describe } from "node:test";
import assert from "node:assert/strict";
import * as academicRules from "../src/utils/academic-rules.js";

describe("Academic Rules & Calculations Engine", () => {
  describe("1. Grade Points & Scale Mapping", () => {
    test("should map >= 85 marks to A+ with 4.00 GP", () => {
      const details85 = academicRules.getGradePointDetails(85);
      assert.equal(details85.grade, "A+");
      assert.equal(details85.gp, 4.0);

      const details100 = academicRules.getGradePointDetails(100);
      assert.equal(details100.grade, "A+");
      assert.equal(details100.gp, 4.0);
    });

    test("should map 80-84 marks to A with 4.00 GP", () => {
      const details80 = academicRules.getGradePointDetails(80);
      assert.equal(details80.grade, "A");
      assert.equal(details80.gp, 4.0);

      const details84 = academicRules.getGradePointDetails(84);
      assert.equal(details84.grade, "A");
      assert.equal(details84.gp, 4.0);
    });

    test("should map intermediate marks according to UOS scale with ceil rounding", () => {
      // 79 -> B+ (3.94)
      assert.equal(academicRules.getGradePointDetails(79).grade, "B+");
      assert.equal(academicRules.getGradePointDetails(79).gp, 3.94);

      // 78.2 -> rounds up to 79 -> B+ (3.94)
      assert.equal(academicRules.getGradePointDetails(78.2).gp, 3.94);

      // 50 -> C- (2.00)
      assert.equal(academicRules.getGradePointDetails(50).grade, "C-");
      assert.equal(academicRules.getGradePointDetails(50).gp, 2.0);

      // 40 -> D (1.00)
      assert.equal(academicRules.getGradePointDetails(40).grade, "D");
      assert.equal(academicRules.getGradePointDetails(40).gp, 1.0);
    });

    test("should map marks < 40 to F with 0.00 GP", () => {
      const details39 = academicRules.getGradePointDetails(39);
      assert.equal(details39.grade, "F");
      assert.equal(details39.gp, 0.0);

      const details0 = academicRules.getGradePointDetails(0);
      assert.equal(details0.grade, "F");
      assert.equal(details0.gp, 0.0);
    });

    test("should calculate raw marks correctly based on offering weights", () => {
      const components = {
        midTerm: 80,
        sessional: 90,
        finalExam: 70,
        practical: 0,
      };
      const weights = {
        mid_weight: 30,
        sessional_weight: 20,
        final_weight: 50,
        practical_weight: 0,
      };

      // 80*0.30 + 90*0.20 + 70*0.50 = 24 + 18 + 35 = 77
      const raw = academicRules.calculateRawMarks(components, weights);
      assert.equal(raw, 77);
      assert.equal(academicRules.getGradePointDetails(raw).grade, "B+");
    });
  });

  describe("2. Quality Points, SGPA & CGPA Calculation", () => {
    test("should compute quality points as GP * credit hours", () => {
      assert.equal(academicRules.calculateQualityPoints(4.0, 3), 12.0);
      assert.equal(academicRules.calculateQualityPoints(3.5, 4), 14.0);
      assert.equal(academicRules.calculateQualityPoints(2.0, 1), 2.0);
      assert.equal(academicRules.calculateQualityPoints(0, 3), 0.0);
    });

    test("should compute SGPA as total quality points / total credit hours", () => {
      // 3 courses:
      // Course 1: 3 credits, GP 4.0 -> QP 12
      // Course 2: 3 credits, GP 3.0 -> QP 9
      // Course 3: 4 credits, GP 3.5 -> QP 14
      // Total Credits: 10, Total QP: 35 -> SGPA = 3.50
      const sgpa = academicRules.calculateSGPA(35, 10);
      assert.equal(sgpa, 3.5);
    });

    test("should handle zero credit hours without division by zero", () => {
      assert.equal(academicRules.calculateSGPA(0, 0), 0.0);
      assert.equal(academicRules.calculateCGPA(0, 0), 0.0);
    });

    test("should compute cumulative CGPA across multiple semesters accurately", () => {
      // Semester 1: 15 credits, 52.5 QP (SGPA 3.50)
      // Semester 2: 18 credits, 64.8 QP (SGPA 3.60)
      // Total Credits: 33, Total QP: 117.3 -> CGPA = 117.3 / 33 = 3.5545... -> 3.55
      const cgpa = academicRules.calculateCGPA(117.3, 33, 2);
      assert.equal(cgpa, 3.55);
    });
  });

  describe("3. Academic Standing Evaluation", () => {
    test("should return GOOD_STANDING when no credits have been graded yet", () => {
      const standing = academicRules.evaluateAcademicStanding(0.0, 0);
      assert.equal(standing.code, "GOOD_STANDING");
      assert.equal(standing.isProbation, false);
      assert.equal(standing.standing, academicRules.ACADEMIC_STANDING.GOOD_STANDING);
    });

    test("should return HONORS / DEAN'S LIST for CGPA >= 3.70", () => {
      const standing = academicRules.evaluateAcademicStanding(3.85, 30);
      assert.equal(standing.code, "HONORS");
      assert.equal(standing.isProbation, false);
      assert.equal(standing.standing, academicRules.ACADEMIC_STANDING.HONORS);
    });

    test("should return GOOD_STANDING for 2.00 <= CGPA < 3.70", () => {
      const standing2 = academicRules.evaluateAcademicStanding(2.0, 30);
      assert.equal(standing2.code, "GOOD_STANDING");
      assert.equal(standing2.isProbation, false);

      const standing3 = academicRules.evaluateAcademicStanding(3.4, 30);
      assert.equal(standing3.code, "GOOD_STANDING");
      assert.equal(standing3.isProbation, false);
    });

    test("should return PROBATION for 1.70 <= CGPA < 2.00", () => {
      const standing18 = academicRules.evaluateAcademicStanding(1.85, 30);
      assert.equal(standing18.code, "PROBATION");
      assert.equal(standing18.isProbation, true);
      assert.equal(standing18.isCritical, false);
      assert.equal(standing18.standing, academicRules.ACADEMIC_STANDING.PROBATION);
    });

    test("should return CRITICAL_PROBATION for CGPA < 1.70", () => {
      const standing15 = academicRules.evaluateAcademicStanding(1.5, 30);
      assert.equal(standing15.code, "CRITICAL_PROBATION");
      assert.equal(standing15.isProbation, true);
      assert.equal(standing15.isCritical, true);
      assert.equal(standing15.standing, academicRules.ACADEMIC_STANDING.CRITICAL_PROBATION);
    });
  });

  describe("4. Official Transcript Transformation", () => {
    test("should transform raw offering & grade rows into semester breakdown with SGPA and cumulative CGPA", () => {
      const rawData = [
        // Semester 1, Course 1: 3 credits, 85 marks (A+, 4.0 GP)
        {
          id: "g1_mid",
          offering_id: "off-1",
          semester: "Semester 1",
          course_id: "c-1",
          course_code: "CS-101",
          course_title: "Intro to Programming",
          credit_hours: 3,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "midterm",
          score: 85,
          max_score: 100,
        },
        {
          id: "g1_sess",
          offering_id: "off-1",
          semester: "Semester 1",
          course_id: "c-1",
          course_code: "CS-101",
          course_title: "Intro to Programming",
          credit_hours: 3,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "sessional",
          score: 85,
          max_score: 100,
        },
        {
          id: "g1_final",
          offering_id: "off-1",
          semester: "Semester 1",
          course_id: "c-1",
          course_code: "CS-101",
          course_title: "Intro to Programming",
          credit_hours: 3,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "final",
          score: 85,
          max_score: 100,
        },
        // Semester 1, Course 2: 3 credits, 70 marks (B, 3.34 GP)
        {
          id: "g2_mid",
          offering_id: "off-2",
          semester: "Semester 1",
          course_id: "c-2",
          course_code: "ENG-101",
          course_title: "English Composition",
          credit_hours: 3,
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
          id: "g2_sess",
          offering_id: "off-2",
          semester: "Semester 1",
          course_id: "c-2",
          course_code: "ENG-101",
          course_title: "English Composition",
          credit_hours: 3,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "sessional",
          score: 70,
          max_score: 100,
        },
        {
          id: "g2_final",
          offering_id: "off-2",
          semester: "Semester 1",
          course_id: "c-2",
          course_code: "ENG-101",
          course_title: "English Composition",
          credit_hours: 3,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "final",
          score: 70,
          max_score: 100,
        },
        // Semester 2, Course 3: 4 credits, 80 marks (A, 4.0 GP)
        {
          id: "g3_mid",
          offering_id: "off-3",
          semester: "Semester 2",
          course_id: "c-3",
          course_code: "CS-102",
          course_title: "Data Structures",
          credit_hours: 4,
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
          id: "g3_sess",
          offering_id: "off-3",
          semester: "Semester 2",
          course_id: "c-3",
          course_code: "CS-102",
          course_title: "Data Structures",
          credit_hours: 4,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "sessional",
          score: 80,
          max_score: 100,
        },
        {
          id: "g3_final",
          offering_id: "off-3",
          semester: "Semester 2",
          course_id: "c-3",
          course_code: "CS-102",
          course_title: "Data Structures",
          credit_hours: 4,
          has_practical: false,
          mid_weight: 30,
          sessional_weight: 20,
          final_weight: 50,
          practical_weight: 0,
          assessment_type: "final",
          score: 80,
          max_score: 100,
        },
      ];

      const transcript = academicRules.transformTranscriptData(rawData);

      // Verify top-level structure
      assert.equal(transcript.total_credit_hours, 10);
      assert.equal(transcript.courses.length, 3);
      assert.equal(transcript.semesters.length, 2);
      assert.equal(transcript.academic_standing.standing, academicRules.ACADEMIC_STANDING.HONORS);

      // Verify Semester 1
      const sem1 = transcript.semesters.find((s) => s.semester === "Semester 1");
      assert.ok(sem1);
      assert.equal(sem1.credit_hours, 6);
      // Course 1 QP: 4.0 * 3 = 12. Course 2 QP: 3.34 * 3 = 10.02. Total: 22.02. SGPA: 22.02 / 6 = 3.67
      assert.equal(sem1.sgpa, 3.67);
      assert.equal(sem1.cumulative_credit_hours, 6);

      // Verify Semester 2
      const sem2 = transcript.semesters.find((s) => s.semester === "Semester 2");
      assert.ok(sem2);
      assert.equal(sem2.credit_hours, 4);
      // Course 3 QP: 4.0 * 4 = 16. SGPA: 16 / 4 = 4.00
      assert.equal(sem2.sgpa, 4.0);
      assert.equal(sem2.cumulative_credit_hours, 10);
      // Overall CGPA: (22.02 + 16) / 10 = 3.802 -> 3.80 (>= 3.70 is HONORS)
      assert.equal(Number(transcript.cgpa.toFixed(2)), 3.8);
    });
  });

  describe("5. Attendance Policies & Calculations", () => {
    test("should calculate 100% attendance when adjusted total is 0", () => {
      const stats = academicRules.calculateAttendanceStats(0, 0, 0);
      assert.equal(stats.attendance_percentage, 100.0);
      assert.equal(stats.is_eligible, true);
      assert.equal(stats.status, "NORMAL");
    });

    test("should accurately deduct approved leaves from total lectures", () => {
      // 20 total lectures held, 2 approved leaves -> 18 adjusted lectures
      // 15 attended -> 15/18 = 83.33%
      const stats = academicRules.calculateAttendanceStats(20, 15, 2, 3, 0);
      assert.equal(stats.total_lectures, 20);
      assert.equal(stats.leaves, 2);
      assert.equal(stats.adjusted_total, 18);
      assert.equal(stats.present, 15);
      assert.equal(stats.attendance_percentage, 83.33);
      assert.equal(stats.is_eligible, true);
      assert.equal(stats.status, "NORMAL");
    });

    test("should mark student eligible at exactly 75% threshold", () => {
      // 20 lectures, 15 present, 5 absent -> 15/20 = 75.00%
      const stats = academicRules.calculateAttendanceStats(20, 15, 0, 5, 0);
      assert.equal(stats.attendance_percentage, 75.0);
      assert.equal(stats.is_eligible, true);
      assert.equal(stats.status, "WARNING"); // Between 75% and 80%
      assert.equal(stats.remaining_allowable_absences, 0);
    });

    test("should flag ineligibility and calculate classes needed for recovery when < 75%", () => {
      // 20 lectures, 12 present, 8 absent -> 12/20 = 60.00%
      const stats = academicRules.calculateAttendanceStats(20, 12, 0, 8, 0);
      assert.equal(stats.attendance_percentage, 60.0);
      assert.equal(stats.is_eligible, false);
      assert.equal(stats.status, "CRITICAL");
      assert.equal(stats.remaining_allowable_absences, 0);

      // Recovery: 3 * adjusted_total - 4 * present = 3 * 20 - 4 * 12 = 60 - 48 = 12 classes
      assert.equal(stats.classes_needed_for_eligibility, 12);

      // Verify that after attending 12 classes:
      // (12 + 12) / (20 + 12) = 24 / 32 = 0.75 (75.00%)!
      const recovered = (12 + stats.classes_needed_for_eligibility) / (20 + stats.classes_needed_for_eligibility);
      assert.equal(recovered, 0.75);
    });

    test("should calculate remaining allowable absences correctly", () => {
      // 20 lectures, 18 present, 2 absent
      // Max allowed absences: floor(20 * 0.25) = 5
      // Current absences: 2
      // Remaining: 5 - 2 = 3
      const stats = academicRules.calculateAttendanceStats(20, 18, 0, 2, 0);
      assert.equal(stats.max_allowable_absences, 5);
      assert.equal(stats.remaining_allowable_absences, 3);
    });
  });

  describe("6. Course Assessment Weighting Formalization", () => {
    test("should validate weights that sum up to 100%", () => {
      const validWeights = {
        mid_weight: 30,
        sessional_weight: 20,
        final_weight: 50,
        practical_weight: 0,
      };
      const result = academicRules.validateAssessmentWeights(validWeights);
      assert.equal(result.isValid, true);
      assert.equal(result.total, 100);
      assert.equal(result.error, null);
    });

    test("should validate practical course split summing to 100%", () => {
      const validPractical = {
        mid_weight: 25,
        sessional_weight: 15,
        final_weight: 40,
        practical_weight: 20,
      };
      const result = academicRules.validateAssessmentWeights(validPractical);
      assert.equal(result.isValid, true);
      assert.equal(result.total, 100);
    });

    test("should reject weights that do not sum to 100%", () => {
      const invalidWeights = {
        mid_weight: 30,
        sessional_weight: 30,
        final_weight: 50, // sum = 110
        practical_weight: 0,
      };
      const result = academicRules.validateAssessmentWeights(invalidWeights);
      assert.equal(result.isValid, false);
      assert.equal(result.total, 110);
      assert.ok(result.error.includes("must total exactly 100%"));
    });

    test("should reject negative weight components", () => {
      const negativeWeights = {
        mid_weight: -10,
        sessional_weight: 20,
        final_weight: 90,
        practical_weight: 0,
      };
      const result = academicRules.validateAssessmentWeights(negativeWeights);
      assert.equal(result.isValid, false);
      assert.ok(result.error.includes("cannot be negative"));
    });
  });

  describe("7. Timetable Logic & Conflict Resolution", () => {
    test("should convert time string to minutes correctly", () => {
      assert.equal(academicRules.timeToMinutes("08:30"), 510);
      assert.equal(academicRules.timeToMinutes("08:30:00"), 510);
      assert.equal(academicRules.timeToMinutes("14:15"), 855);
      assert.equal(academicRules.timeToMinutes("00:00"), 0);
    });

    test("should validate time slot start < end and minimum duration", () => {
      const valid = academicRules.validateTimeSlot("09:00:00", "10:30:00");
      assert.equal(valid.isValid, true);
      assert.equal(valid.durationMinutes, 90);

      const inverted = academicRules.validateTimeSlot("11:00:00", "10:00:00");
      assert.equal(inverted.isValid, false);
      assert.ok(inverted.error.includes("strictly earlier"));

      const tooShort = academicRules.validateTimeSlot("10:00:00", "10:10:00");
      assert.equal(tooShort.isValid, false);
      assert.ok(tooShort.error.includes("at least 15 minutes"));
    });

    test("should detect overlapping time intervals accurately", () => {
      // Overlap: 09:00-10:30 and 10:00-11:30
      assert.equal(
        academicRules.doTimeIntervalsOverlap("09:00:00", "10:30:00", "10:00:00", "11:30:00"),
        true
      );

      // Exact adjacent (no overlap): 09:00-10:00 and 10:00-11:00
      assert.equal(
        academicRules.doTimeIntervalsOverlap("09:00:00", "10:00:00", "10:00:00", "11:00:00"),
        false
      );

      // Completely disjoint: 08:00-09:00 and 11:00-12:00
      assert.equal(
        academicRules.doTimeIntervalsOverlap("08:00:00", "09:00:00", "11:00:00", "12:00:00"),
        false
      );
    });

    test("should detect schedule conflicts on the same day", () => {
      const slotA = {
        day_of_week: "Monday",
        start_time: "09:00:00",
        end_time: "10:30:00",
      };
      const slotB = {
        day_of_week: "Monday",
        start_time: "10:00:00",
        end_time: "11:30:00",
      };
      const slotDifferentDay = {
        day_of_week: "Tuesday",
        start_time: "09:00:00",
        end_time: "10:30:00",
      };

      assert.equal(academicRules.detectScheduleConflict(slotA, slotB), true);
      assert.equal(academicRules.detectScheduleConflict(slotA, slotDifferentDay), false);
    });

    test("should detect room collision when another class is scheduled in the same room", () => {
      const existing = [
        {
          id: "sch-1",
          room: "Lab-3",
          day_of_week: "Wednesday",
          start_time: "10:00:00",
          end_time: "11:30:00",
        },
      ];

      const colliding = {
        room: "Lab-3",
        day_of_week: "Wednesday",
        start_time: "11:00:00",
        end_time: "12:30:00",
      };

      const nonCollidingDifferentRoom = {
        room: "Lab-4",
        day_of_week: "Wednesday",
        start_time: "11:00:00",
        end_time: "12:30:00",
      };

      assert.ok(academicRules.checkRoomCollision(existing, colliding));
      assert.equal(academicRules.checkRoomCollision(existing, nonCollidingDifferentRoom), null);
    });

    test("should resolve daily timetable merging regular slots and exception deviations", () => {
      const schedules = [
        {
          schedule_id: "sch-1",
          course_id: "c-1",
          course_code: "CS-101",
          course_title: "Intro to Programming",
          day_of_week: "Monday",
          start_time: "09:00:00",
          end_time: "10:30:00",
          room: "Room 101",
        },
        {
          schedule_id: "sch-2",
          course_id: "c-2",
          course_code: "CS-102",
          course_title: "Data Structures",
          day_of_week: "Monday",
          start_time: "11:00:00",
          end_time: "12:30:00",
          room: "Room 102",
        },
      ];

      // Exceptions: sch-1 rescheduled, and one extra class
      const exceptions = [
        {
          schedule_id: "sch-1",
          date: "2026-11-23", // Monday
          exception_type: "rescheduled",
          new_start_time: "09:30:00",
          new_end_time: "11:00:00",
          new_room: "Auditorium",
        },
        {
          id: "ex-extra",
          date: "2026-11-23",
          exception_type: "extra",
          course_id: "c-3",
          course_code: "CS-103",
          course_title: "AI Lab",
          new_start_time: "14:00:00",
          new_end_time: "15:30:00",
          new_room: "Lab 1",
        },
      ];

      const resolved = academicRules.resolveDailyTimetable({
        schedules,
        exceptions,
        dateStr: "2026-11-23",
      });

      assert.equal(resolved.length, 3);

      // First class should be rescheduled sch-1 at 09:30
      assert.equal(resolved[0].courseCode, "CS-101");
      assert.equal(resolved[0].isRescheduled, true);
      assert.equal(resolved[0].room, "Auditorium");
      assert.ok(resolved[0].startTime.includes("09:30"));

      // Second class should be regular sch-2 at 11:00
      assert.equal(resolved[1].courseCode, "CS-102");
      assert.equal(resolved[1].isRescheduled, false);

      // Third class should be extra class at 14:00
      assert.equal(resolved[2].courseCode, "CS-103");
      assert.ok(resolved[2].startTime.includes("14:00"));
    });
  });
});
