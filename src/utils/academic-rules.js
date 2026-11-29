/**
 * UniMate Centralized Academic Rules Engine
 * 
 * Formalized calculation logic for:
 * 1. Grade scale, grade points, quality points, SGPA, and cumulative CGPA.
 * 2. Academic standing evaluation (Good Standing, Academic Probation, Critical Probation, Honors).
 * 3. Official academic transcript structure with semester-by-semester breakdown and cumulative progression.
 * 4. Attendance policies with 75% exam eligibility, allowable absences, and recovery calculations.
 * 5. Course assessment weighting validation (midterm, sessional, final exam, practical totaling 100%).
 * 6. Timetable logic, time interval collision detection, and daily/weekly schedule resolution.
 */

// ── 1. UOS GRADE SCALE & GRADE POINTS ────────────────────────────────────────

export const UOS_GRADE_SCALE = Object.freeze({
  79: { grade: "B+", gp: 3.94 },
  78: { grade: "B+", gp: 3.87 },
  77: { grade: "B+", gp: 3.80 },
  76: { grade: "B+", gp: 3.74 },
  75: { grade: "B+", gp: 3.67 },

  74: { grade: "B", gp: 3.60 },
  73: { grade: "B", gp: 3.54 },
  72: { grade: "B", gp: 3.47 },
  71: { grade: "B", gp: 3.40 },
  70: { grade: "B", gp: 3.34 },

  69: { grade: "B-", gp: 3.27 },
  68: { grade: "B-", gp: 3.20 },
  67: { grade: "B-", gp: 3.14 },
  66: { grade: "B-", gp: 3.07 },
  65: { grade: "B-", gp: 3.00 },

  64: { grade: "C+", gp: 2.92 },
  63: { grade: "C+", gp: 2.85 },
  62: { grade: "C+", gp: 2.78 },
  61: { grade: "C+", gp: 2.70 },
  60: { grade: "C+", gp: 2.64 },

  59: { grade: "C", gp: 2.57 },
  58: { grade: "C", gp: 2.50 },
  57: { grade: "C", gp: 2.43 },
  56: { grade: "C", gp: 2.36 },
  55: { grade: "C", gp: 2.30 },

  54: { grade: "C-", gp: 2.24 },
  53: { grade: "C-", gp: 2.18 },
  52: { grade: "C-", gp: 2.12 },
  51: { grade: "C-", gp: 2.06 },
  50: { grade: "C-", gp: 2.00 },

  49: { grade: "D", gp: 1.90 },
  48: { grade: "D", gp: 1.80 },
  47: { grade: "D", gp: 1.70 },
  46: { grade: "D", gp: 1.60 },
  45: { grade: "D", gp: 1.50 },
  44: { grade: "D", gp: 1.40 },
  43: { grade: "D", gp: 1.30 },
  42: { grade: "D", gp: 1.20 },
  41: { grade: "D", gp: 1.10 },
  40: { grade: "D", gp: 1.00 },
});

/**
 * Returns letter grade and grade point for marks on the UOS scale.
 * Marks are ceiling-rounded to the nearest integer.
 */
export const getGradePointDetails = (marks) => {
  const m = Math.max(0, Math.ceil(Number(marks) || 0));

  if (m >= 85) return { grade: "A+", gp: 4.00 };
  if (m >= 80) return { grade: "A", gp: 4.00 };

  return UOS_GRADE_SCALE[m] || { grade: "F", gp: 0.00 };
};

export const getGradePoint = (marks) => getGradePointDetails(marks).gp;

/**
 * Calculates raw weighted course marks from assessment components and offering weights.
 */
export const calculateRawMarks = (components, weights = {}) => {
  const { midTerm = 0, sessional = 0, finalExam = 0, practical = 0 } = components;
  const {
    mid_weight = 30,
    sessional_weight = 20,
    final_weight = 50,
    practical_weight = 0,
  } = weights;

  return (
    Number(midTerm) * (Number(mid_weight) / 100) +
    Number(sessional) * (Number(sessional_weight) / 100) +
    Number(finalExam) * (Number(final_weight) / 100) +
    Number(practical || 0) * (Number(practical_weight) / 100)
  );
};

// ── 2. GPA, CGPA & QUALITY POINTS ────────────────────────────────────────────

/**
 * Quality Points (QP) = Grade Point × Credit Hours
 */
export const calculateQualityPoints = (gradePoint, creditHours) => {
  const gp = Number(gradePoint) || 0;
  const credits = Number(creditHours) || 0;
  return Number((gp * credits).toFixed(4));
};

/**
 * Semester GPA (SGPA) = Sum of Semester Quality Points ÷ Sum of Semester Credit Hours.
 * Returns float rounded to 2 decimal places.
 */
export const calculateSGPA = (totalQualityPoints, totalCreditHours) => {
  const credits = Number(totalCreditHours) || 0;
  if (credits <= 0) return 0.0;
  return Number(((Number(totalQualityPoints) || 0) / credits).toFixed(2));
};

/**
 * Cumulative GPA (CGPA) = Cumulative Quality Points ÷ Cumulative Credit Hours.
 * Precision defaults to 2 decimal places (pass null for full float precision).
 */
export const calculateCGPA = (totalQualityPoints, totalCreditHours, precision = null) => {
  const credits = Number(totalCreditHours) || 0;
  if (credits <= 0) return 0.0;
  const raw = (Number(totalQualityPoints) || 0) / credits;
  return precision !== null && precision !== undefined ? Number(raw.toFixed(precision)) : raw;
};

// ── 3. ACADEMIC STANDING EVALUATION ──────────────────────────────────────────

export const ACADEMIC_STANDING = Object.freeze({
  GOOD_STANDING: "Good Standing",
  PROBATION: "Academic Probation",
  CRITICAL_PROBATION: "Critical Probation",
  HONORS: "Dean's List / Honors",
});

export const ACADEMIC_STANDING_THRESHOLDS = Object.freeze({
  GOOD_STANDING_MIN: 2.00,
  PROBATION_MIN: 1.70,
  HONORS_MIN: 3.70,
});

/**
 * Evaluates academic standing based on CGPA and completed credit hours.
 * 
 * Rules:
 * - CGPA >= 3.70: Dean's List / Honors (if credits earned)
 * - CGPA >= 2.00: Good Standing
 * - 1.70 <= CGPA < 2.00: Academic Probation (Warning status)
 * - CGPA < 1.70: Critical Academic Probation (Intervention required)
 */
export const evaluateAcademicStanding = (cgpa, totalCreditHours = 0) => {
  const numericCgpa = Number(cgpa) || 0.0;
  const credits = Number(totalCreditHours) || 0;

  if (credits === 0 && numericCgpa === 0) {
    return {
      standing: ACADEMIC_STANDING.GOOD_STANDING,
      code: "GOOD_STANDING",
      isProbation: false,
      isCritical: false,
      cgpa: 0.0,
      threshold: ACADEMIC_STANDING_THRESHOLDS.GOOD_STANDING_MIN,
      message: "No graded coursework completed yet; student is in standard standing.",
      recommendation: "Maintain a CGPA >= 2.00 to stay in Good Standing.",
    };
  }

  if (numericCgpa >= ACADEMIC_STANDING_THRESHOLDS.HONORS_MIN) {
    return {
      standing: ACADEMIC_STANDING.HONORS,
      code: "HONORS",
      isProbation: false,
      isCritical: false,
      cgpa: numericCgpa,
      threshold: ACADEMIC_STANDING_THRESHOLDS.HONORS_MIN,
      message: "Outstanding academic performance: Student qualified for Dean's List / Honors.",
      recommendation: "Maintain high academic excellence.",
    };
  }

  if (numericCgpa >= ACADEMIC_STANDING_THRESHOLDS.GOOD_STANDING_MIN) {
    return {
      standing: ACADEMIC_STANDING.GOOD_STANDING,
      code: "GOOD_STANDING",
      isProbation: false,
      isCritical: false,
      cgpa: numericCgpa,
      threshold: ACADEMIC_STANDING_THRESHOLDS.GOOD_STANDING_MIN,
      message: "Student is in Good Academic Standing.",
      recommendation: "Continue consistent performance to retain Good Standing.",
    };
  }

  if (numericCgpa >= ACADEMIC_STANDING_THRESHOLDS.PROBATION_MIN) {
    return {
      standing: ACADEMIC_STANDING.PROBATION,
      code: "PROBATION",
      isProbation: true,
      isCritical: false,
      cgpa: numericCgpa,
      threshold: ACADEMIC_STANDING_THRESHOLDS.GOOD_STANDING_MIN,
      message: "Student is on Academic Probation (CGPA below 2.00).",
      recommendation: "Academic counseling and targeted study plan required to raise CGPA above 2.00.",
    };
  }

  return {
    standing: ACADEMIC_STANDING.CRITICAL_PROBATION,
    code: "CRITICAL_PROBATION",
    isProbation: true,
    isCritical: true,
    cgpa: numericCgpa,
    threshold: ACADEMIC_STANDING_THRESHOLDS.PROBATION_MIN,
    message: "Student is on Critical Academic Probation (CGPA below 1.70).",
    recommendation: "Immediate administrative intervention, remedial coursework, and restricted credit registration.",
  };
};

// ── 4. OFFICIAL TRANSCRIPT TRANSFORMATION ────────────────────────────────────

/**
 * Transforms raw database grade and enrollment rows into an official transcript structure:
 * - Computes course marks, grade points, and quality points.
 * - Computes semester SGPA and cumulative CGPA progression.
 * - Evaluates overall academic standing.
 * - Returns structured semester-by-semester breakdown while preserving backward compatibility.
 */
export const transformTranscriptData = (rawData) => {
  const offeringsMap = {};

  rawData.forEach((row) => {
    if (!offeringsMap[row.offering_id]) {
      offeringsMap[row.offering_id] = {
        offering_id: row.offering_id,
        course_id: row.course_id || null,
        semester: row.semester || "Unspecified",
        course_code: row.course_code,
        course_title: row.course_title,
        credit_hours: Number(row.credit_hours) || 0,
        has_practical: Boolean(row.has_practical),
        weights: {
          mid_weight: Number(row.mid_weight ?? 30),
          sessional_weight: Number(row.sessional_weight ?? 20),
          final_weight: Number(row.final_weight ?? 50),
          practical_weight: Number(row.practical_weight ?? 0),
        },
        teacher_name: row.teacher_name || null,
        grades: [],
      };
    }
    if (row.id) {
      offeringsMap[row.offering_id].grades.push(row);
    }
  });

  let totalCreditHours = 0;
  let totalQualityPoints = 0;

  const coursesResult = Object.values(offeringsMap).map((offering) => {
    let midScore = 0;
    let sessionalScore = 0;
    let sessionalMax = 0;
    let finalScore = 0;
    let practicalScore = 0;

    offering.grades.forEach((g) => {
      const maxScore = Number(g.max_score) || 0;
      const score = Number(g.score) || 0;
      const percentage = maxScore > 0 ? (score / maxScore) * 100 : 0;

      if (g.assessment_type === "midterm") midScore = percentage;
      else if (g.assessment_type === "final") finalScore = percentage;
      else if (g.assessment_type === "practical") practicalScore = percentage;
      else if (
        g.assessment_type === "sessional" ||
        g.assessment_type === "assignment" ||
        g.assessment_type === "quiz" ||
        g.assessment_type === "presentation" ||
        g.assessment_type === "project"
      ) {
        sessionalScore += score;
        sessionalMax += maxScore;
      }
    });

    let sessionalPercentage = 0;
    if (sessionalMax > 0) {
      sessionalPercentage = (sessionalScore / sessionalMax) * 100;
    }

    const rawMarks = calculateRawMarks(
      {
        midTerm: midScore,
        sessional: sessionalPercentage,
        finalExam: finalScore,
        practical: practicalScore,
      },
      offering.weights
    );

    const finalMarks = Math.ceil(rawMarks);
    const { grade, gp } = getGradePointDetails(finalMarks);
    const qualityPoints = calculateQualityPoints(gp, offering.credit_hours);

    totalCreditHours += offering.credit_hours;
    totalQualityPoints += qualityPoints;

    return {
      offering_id: offering.offering_id,
      course_id: offering.course_id,
      semester: offering.semester,
      course_code: offering.course_code,
      course: offering.course_title,
      credit_hours: offering.credit_hours,
      final_marks: finalMarks,
      letter_grade: grade,
      grade_point: gp,
      quality_points: Number(qualityPoints.toFixed(2)),
      teacher_name: offering.teacher_name || null,
      grades: offering.grades || [],
    };
  });

  // Group into structured semester-by-semester blocks
  const semesterMap = new Map();
  coursesResult.forEach((course) => {
    const semKey = course.semester || "Unspecified";
    if (!semesterMap.has(semKey)) {
      semesterMap.set(semKey, []);
    }
    semesterMap.get(semKey).push(course);
  });

  // Calculate SGPA and progressive cumulative CGPA per semester
  let runningCumulativeCredits = 0;
  let runningCumulativeQualityPoints = 0;

  const semesters = Array.from(semesterMap.entries()).map(([semesterName, semCourses]) => {
    const semCredits = semCourses.reduce((sum, c) => sum + c.credit_hours, 0);
    const semQP = semCourses.reduce((sum, c) => sum + c.quality_points, 0);
    const sgpa = calculateSGPA(semQP, semCredits);

    runningCumulativeCredits += semCredits;
    runningCumulativeQualityPoints += semQP;
    const progressiveCgpa = calculateCGPA(runningCumulativeQualityPoints, runningCumulativeCredits, 2);

    return {
      semester: semesterName,
      credit_hours: semCredits,
      quality_points: Number(semQP.toFixed(2)),
      sgpa,
      cumulative_credit_hours: runningCumulativeCredits,
      cumulative_quality_points: Number(runningCumulativeQualityPoints.toFixed(2)),
      cumulative_cgpa: progressiveCgpa,
      courses: semCourses,
    };
  });

  const cgpaRaw = calculateCGPA(totalQualityPoints, totalCreditHours, null);
  const cgpa = cgpaRaw;
  const cgpaFormatted = Number(cgpaRaw.toFixed(2));
  const academicStanding = evaluateAcademicStanding(cgpaFormatted, totalCreditHours);

  return {
    cgpa,
    cgpa_raw: cgpaRaw,
    cgpa_formatted: cgpaFormatted,
    total_credit_hours: totalCreditHours,
    total_quality_points: Number(totalQualityPoints.toFixed(2)),
    academic_standing: academicStanding,
    courses: coursesResult,
    semesters,
  };
};

// ── 5. ATTENDANCE POLICIES & CALCULATIONS ────────────────────────────────────

export const ATTENDANCE_POLICY = Object.freeze({
  ELIGIBILITY_THRESHOLD: 75, // 75% examination eligibility threshold
  WARNING_THRESHOLD: 80,     // 80% warning threshold (danger zone)
  STANDARD_SEMESTER_CLASSES: 32, // standard university classes per offering
});

/**
 * Calculates standardized attendance statistics and examination eligibility.
 * 
 * Rules:
 * - Adjusted Total = Total Lectures held to date - Approved Leaves
 * - If Adjusted Total = 0 -> Attendance % = 100%
 * - Attendance % = (Present / Adjusted Total) * 100
 * - Eligible for examination if Attendance % >= 75%
 * - Remaining Allowable Absences = Maximum unexcused absences before falling below 75%
 * - Classes Needed for Eligibility = Consecutive sessions to attend to recover to >= 75%
 */
export const calculateAttendanceStats = (
  totalLectures,
  presentCount,
  leaveCount,
  absentCount = 0,
  lateCount = 0,
  plannedTotalLectures = null
) => {
  const total = Math.max(0, parseInt(totalLectures, 10) || 0);
  const present = Math.max(0, parseInt(presentCount, 10) || 0);
  const leaves = Math.max(0, parseInt(leaveCount, 10) || 0);
  const absent = Math.max(0, parseInt(absentCount, 10) || 0);
  const late = Math.max(0, parseInt(lateCount, 10) || 0);

  // Adjusted Total = Total Lectures - Approved Leaves
  const adjustedTotal = Math.max(0, total - leaves);

  // If Adjusted Total = 0 -> Attendance % = 100.00
  let attendancePercentage = 100.0;
  if (adjustedTotal > 0) {
    attendancePercentage = Number(((present / adjustedTotal) * 100).toFixed(2));
  }

  // 75% Exam Eligibility Policy Check
  const isEligible = attendancePercentage >= ATTENDANCE_POLICY.ELIGIBILITY_THRESHOLD;

  // Maximum allowable absences calculation (25% maximum absence rate)
  const baseTotalForAbsences =
    plannedTotalLectures && plannedTotalLectures > adjustedTotal
      ? plannedTotalLectures - leaves
      : adjustedTotal;

  const maxAllowableAbsences = Math.floor(
    baseTotalForAbsences * (1 - ATTENDANCE_POLICY.ELIGIBILITY_THRESHOLD / 100)
  );
  const remainingAllowableAbsences = Math.max(0, maxAllowableAbsences - absent);

  // Recovery calculation: Consecutive upcoming classes required to regain 75%
  // (present + x) / (adjustedTotal + x) >= 0.75 => x >= 3*adjustedTotal - 4*present
  let classesNeededForEligibility = 0;
  if (!isEligible && adjustedTotal > 0) {
    const deficit = 3 * adjustedTotal - 4 * present;
    classesNeededForEligibility = deficit > 0 ? Math.ceil(deficit) : 0;
  }

  let status = "NORMAL";
  if (attendancePercentage < ATTENDANCE_POLICY.ELIGIBILITY_THRESHOLD) {
    status = "CRITICAL"; // Below 75%: Ineligible for examination
  } else if (attendancePercentage < ATTENDANCE_POLICY.WARNING_THRESHOLD) {
    status = "WARNING"; // 75% - 79.99%: Danger of debarment
  }

  return {
    total_lectures: total,
    totalLectures: total,
    leaves,
    adjusted_total: adjustedTotal,
    adjustedTotal,
    present,
    absent,
    late,
    attendance_percentage: attendancePercentage,
    attendancePercentage,
    eligible: isEligible,
    isEligible,
    is_eligible: isEligible,
    eligible_for_exam: isEligible, // Alias for client display contract
    max_allowable_absences: maxAllowableAbsences,
    maxAllowableAbsences,
    remaining_allowable_absences: remainingAllowableAbsences,
    remainingAllowableAbsences,
    classes_needed_for_eligibility: classesNeededForEligibility,
    classesNeededForEligibility,
    status,
  };
};

// ── 6. COURSE ASSESSMENT WEIGHTING FORMALIZATION ─────────────────────────────

export const DEFAULT_ASSESSMENT_WEIGHTS = Object.freeze({
  mid_weight: 30,
  sessional_weight: 20,
  final_weight: 50,
  practical_weight: 0,
});

export const ASSESSMENT_WEIGHT_FIELDS = Object.freeze([
  "mid_weight",
  "sessional_weight",
  "final_weight",
  "practical_weight",
]);

/**
 * Validates that course assessment weights sum to exactly 100%.
 * Ensures no negative weights and handles float precision.
 */
export const validateAssessmentWeights = (weights = {}) => {
  const mid = Number(weights.mid_weight ?? DEFAULT_ASSESSMENT_WEIGHTS.mid_weight);
  const sessional = Number(weights.sessional_weight ?? DEFAULT_ASSESSMENT_WEIGHTS.sessional_weight);
  const finalExam = Number(weights.final_weight ?? DEFAULT_ASSESSMENT_WEIGHTS.final_weight);
  const practical = Number(weights.practical_weight ?? DEFAULT_ASSESSMENT_WEIGHTS.practical_weight);

  if (mid < 0 || sessional < 0 || finalExam < 0 || practical < 0) {
    return {
      isValid: false,
      total: mid + sessional + finalExam + practical,
      error: "Assessment weights cannot be negative numbers",
    };
  }

  const total = mid + sessional + finalExam + practical;
  if (Math.abs(total - 100) > 0.01) {
    return {
      isValid: false,
      total: Number(total.toFixed(2)),
      error: `Assessment weights must total exactly 100% (received ${Number(total.toFixed(2))}%)`,
    };
  }

  return {
    isValid: true,
    total: 100,
    error: null,
    weights: {
      mid_weight: mid,
      sessional_weight: sessional,
      final_weight: finalExam,
      practical_weight: practical,
    },
  };
};

// ── 7. TIMETABLE LOGIC & CONFLICT RESOLUTION ─────────────────────────────────

export const DAYS_OF_WEEK = Object.freeze([
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
]);

/**
 * Converts "HH:mm" or "HH:mm:ss" string to minutes from midnight (0 - 1439).
 */
export const timeToMinutes = (timeStr) => {
  if (!timeStr || typeof timeStr !== "string") return null;
  const parts = timeStr.trim().split(":");
  if (parts.length < 2) return null;
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1], 10);
  if (isNaN(hours) || isNaN(minutes)) return null;
  return hours * 60 + minutes;
};

/**
 * Validates a class time slot.
 * Ensures start_time < end_time and minimum duration of 15 minutes.
 */
export const validateTimeSlot = (startTime, endTime) => {
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);

  if (startMin === null || endMin === null) {
    return {
      isValid: false,
      error: "Invalid time format. Expected HH:mm or HH:mm:ss format.",
    };
  }

  if (startMin >= endMin) {
    return {
      isValid: false,
      error: `Start time (${startTime}) must be strictly earlier than end time (${endTime}).`,
    };
  }

  const durationMinutes = endMin - startMin;
  if (durationMinutes < 15) {
    return {
      isValid: false,
      error: "Class slot duration must be at least 15 minutes.",
    };
  }

  return {
    isValid: true,
    error: null,
    durationMinutes,
  };
};

/**
 * Checks if two time intervals [startA, endA) and [startB, endB) overlap.
 */
export const doTimeIntervalsOverlap = (startA, endA, startB, endB) => {
  const aStart = timeToMinutes(startA);
  const aEnd = timeToMinutes(endA);
  const bStart = timeToMinutes(startB);
  const bEnd = timeToMinutes(endB);

  if (aStart === null || aEnd === null || bStart === null || bEnd === null) {
    return false;
  }

  return aStart < bEnd && aEnd > bStart;
};

/**
 * Detects schedule conflict between two weekly timetable slots.
 * Conflict occurs if they occur on the same day of week and their time intervals overlap.
 */
export const detectScheduleConflict = (slotA, slotB) => {
  if (!slotA || !slotB) return false;
  if (slotA.day_of_week !== slotB.day_of_week) return false;

  return doTimeIntervalsOverlap(
    slotA.start_time,
    slotA.end_time,
    slotB.start_time,
    slotB.end_time
  );
};

/**
 * Detects room collision against a list of existing schedule slots.
 */
export const checkRoomCollision = (existingSlots = [], candidateSlot, excludeId = null) => {
  if (!candidateSlot?.room) return null;
  const candidateRoom = String(candidateSlot.room).trim().toLowerCase();

  return (
    existingSlots.find((slot) => {
      if (excludeId && String(slot.id || slot.schedule_id) === String(excludeId)) {
        return false;
      }
      if (!slot.room) return false;
      if (String(slot.room).trim().toLowerCase() !== candidateRoom) return false;
      return detectScheduleConflict(slot, candidateSlot);
    }) || null
  );
};

/**
 * Resolves a daily schedule by combining recurring weekly schedules with date exceptions.
 */
export const resolveDailyTimetable = ({ schedules = [], exceptions = [], dateStr }) => {
  if (!dateStr) return [];

  const dateObj = new Date(`${dateStr}T00:00:00Z`);
  const jsDays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const dayName = jsDays[dateObj.getUTCDay()];

  const daySchedules = schedules.filter((s) => s.day_of_week === dayName);

  const dateExceptions = exceptions.filter((e) => {
    const eDate = e.date instanceof Date ? e.date.toISOString().split("T")[0] : String(e.date).split("T")[0];
    return eDate === dateStr;
  });

  const resolved = [];

  for (const sch of daySchedules) {
    const exception = dateExceptions.find(
      (e) =>
        (e.exception_type === "cancelled" || e.exception_type === "rescheduled") &&
        e.schedule_id === (sch.schedule_id || sch.id) &&
        (!e.offering_id || e.offering_id === sch.offering_id)
    );

    if (exception) {
      if (exception.exception_type === "cancelled") {
        resolved.push({
          id: sch.schedule_id || sch.id,
          schedule_id: sch.schedule_id || sch.id,
          offering_id: sch.offering_id,
          course_id: sch.course_id,
          course_code: sch.course_code,
          course_title: sch.course_title,
          courseName: sch.course_title,
          courseCode: sch.course_code,
          room: sch.room,
          start_time: sch.start_time,
          end_time: sch.end_time,
          startTime: `${dateStr}T${sch.start_time.substring(0, 5)}:00Z`,
          endTime: `${dateStr}T${sch.end_time.substring(0, 5)}:00Z`,
          status: "cancelled",
          aiPrepSuggested: false,
          isCancelled: true,
          isRescheduled: false,
          rescheduledRoom: "",
          date: dateStr,
        });
      } else if (exception.exception_type === "rescheduled") {
        const newStart = exception.new_start_time || sch.start_time;
        const newEnd = exception.new_end_time || sch.end_time;
        const newRoom = exception.new_room || sch.room;

        resolved.push({
          id: sch.schedule_id || sch.id,
          schedule_id: sch.schedule_id || sch.id,
          offering_id: sch.offering_id,
          course_id: sch.course_id,
          course_code: sch.course_code,
          course_title: sch.course_title,
          courseName: sch.course_title,
          courseCode: sch.course_code,
          room: newRoom,
          start_time: newStart,
          end_time: newEnd,
          startTime: `${dateStr}T${newStart.substring(0, 5)}:00Z`,
          endTime: `${dateStr}T${newEnd.substring(0, 5)}:00Z`,
          status: "upcoming",
          aiPrepSuggested: false,
          isCancelled: false,
          isRescheduled: true,
          rescheduledRoom: exception.new_room || "",
          date: dateStr,
        });
      }
    } else {
      resolved.push({
        id: sch.schedule_id || sch.id,
        schedule_id: sch.schedule_id || sch.id,
        offering_id: sch.offering_id,
        course_id: sch.course_id,
        course_code: sch.course_code,
        course_title: sch.course_title,
        courseName: sch.course_title,
        courseCode: sch.course_code,
        room: sch.room,
        start_time: sch.start_time,
        end_time: sch.end_time,
        startTime: `${dateStr}T${sch.start_time.substring(0, 5)}:00Z`,
        endTime: `${dateStr}T${sch.end_time.substring(0, 5)}:00Z`,
        status: "upcoming",
        aiPrepSuggested: false,
        isCancelled: false,
        isRescheduled: false,
        rescheduledRoom: "",
        date: dateStr,
      });
    }
  }

  // Process extra classes for this date
  const extraClasses = dateExceptions.filter((e) => e.exception_type === "extra");
  for (const extra of extraClasses) {
    const { new_start_time: extraStart, new_end_time: extraEnd } = extra;
    if (!extraStart || !extraEnd) continue;
    resolved.push({
      id: extra.id || extra.exception_id,
      schedule_id: null,
      offering_id: extra.offering_id,
      course_id: extra.course_id,
      course_code: extra.course_code,
      course_title: extra.course_title,
      courseName: extra.course_title,
      courseCode: extra.course_code,
      room: extra.new_room || "Room TBA",
      start_time: extraStart,
      end_time: extraEnd,
      startTime: `${dateStr}T${extraStart.substring(0, 5)}:00Z`,
      endTime: `${dateStr}T${extraEnd.substring(0, 5)}:00Z`,
      status: "upcoming",
      aiPrepSuggested: false,
      isCancelled: false,
      isRescheduled: false,
      rescheduledRoom: "",
      date: dateStr,
    });
  }

  resolved.sort((a, b) =>
    a.startTime.localeCompare(b.startTime) || Number(b.isRescheduled) - Number(a.isRescheduled)
  );

  // Multiple exception rows can resolve to the same effective slot.
  const activeSlots = new Set();
  return resolved.filter((slot) => {
    if (slot.isCancelled) return true;
    const key = `${slot.offering_id || slot.course_id || slot.id}:${slot.startTime}:${slot.endTime}`;
    if (activeSlots.has(key)) return false;
    activeSlots.add(key);
    return true;
  });
};
