import { AppError } from "../../utils/app-error.js";
import { STUDENT, isAdmin } from "../../constants/roles.js";
import { withTransaction } from "../../utils/transaction.js";
import * as gradesRepository from "./grades.repository.js";
import * as offeringRepository from "../offering/offering.repository.js";
import * as enrollmentRepository from "../enrollment/enrollment.repository.js";
import * as teacherRepository from "../teacher/teacher.repository.js";
import * as studentRepository from "../student/student.repository.js";
import * as assignmentRepository from "../assignment/assignment.repository.js";
import * as academicRules from "../../utils/academic-rules.js";
import * as authHelpers from "../../utils/auth.helpers.js";
import { logAudit } from "../../utils/audit.js";
import { pool } from "../../config/db.js";

// Authorization helpers moved to src/utils/auth.helpers.js

// Academic rule constants moved to src/utils/academic-rules.js

export const submitGrade = async (payload, user) => {
  return withTransaction(async (client) => {
    const offering = await offeringRepository.findPlainById(
      payload.offering_id,
      client,
    );
    if (!offering) throw new AppError("Offering not found", 404);

    if (user) {
      await authHelpers.assertAccessToOffering(user, offering, client);
    }

    const enrollment = await enrollmentRepository.findByStudentAndOffering(
      payload.student_id,
      payload.offering_id,
      client,
    );

    if (!enrollment || enrollment.status !== "enrolled") {
      throw new AppError(
        "Student is not actively enrolled in this offering",
        400,
      );
    }

    const ASSESSMENT_WITH_REF = [
      "assignment",
      "quiz",
      "presentation",
      "project",
    ];
    if (ASSESSMENT_WITH_REF.includes(payload.assessment_type)) {
      if (!payload.reference_id) {
        throw new AppError(
          `Reference ID is required for ${payload.assessment_type} grades`,
          400,
        );
      }
      const assignment = await assignmentRepository.findAssignmentById(
        payload.reference_id,
        client,
      );
      if (!assignment) {
        throw new AppError("Referenced assessment not found", 404);
      }
      if (assignment.offering_id !== payload.offering_id) {
        throw new AppError(
          "Referenced assessment does not belong to this offering",
          400,
        );
      }
      // Overwrite payload fields to ensure consistency
      payload.max_score = Number(assignment.total_points);
      payload.title = assignment.title;
    }

    if (payload.score > payload.max_score) {
      throw new AppError("Score cannot exceed max score", 400);
    }

    const gradeData = {
      ...payload,
      enrollment_id: enrollment.id,
    };

    const result = await gradesRepository.upsertGrade(gradeData, client);

    logAudit(
      {
        action: "GRADE_SUBMITTED",
        actorId: user?.id,
        targetId: payload.student_id,
        metadata: {
          offeringId: payload.offering_id,
          assessmentType: payload.assessment_type,
          score: payload.score,
          maxScore: payload.max_score,
        },
      },
      `Grade submitted for student ${payload.student_id} in offering ${payload.offering_id}`,
    );

    return result;
  });
};

export const getGradesByOffering = async (offeringId, user, options) => {
  const offering = await offeringRepository.findPlainById(offeringId);
  if (!offering) throw new AppError("Offering not found", 404);
  await authHelpers.assertAccessToOffering(user, offering);

  return gradesRepository.findGradesByOffering(offeringId, options);
};

export const calculateCourseGrade = async (studentId, offeringId, user) => {
  const offering =
    await offeringRepository.findByIdWithCourseDetails(offeringId);
  if (!offering) throw new AppError("Offering not found", 404);

  const hasPractical = offering.has_practical;

  // Authorization check
  await authHelpers.assertAccessToOffering(user, offering);

  if (user.role === STUDENT) {
    const student = await studentRepository.findByUserId(user.id);
    if (!student || String(student.id) !== String(studentId)) {
      throw new AppError("Forbidden: You can only view your own grades", 403);
    }
  }

  const grades = await gradesRepository.findGradesByStudentAndOffering(
    studentId,
    offeringId,
  );

  let midScore = 0;
  let sessionalScore = 0; // Accumulated from assignments and direct sessional entries
  let sessionalMax = 0;
  let finalScore = 0;
  let practicalScore = 0;

  grades.forEach((g) => {
    const percentage = (Number(g.score) / Number(g.max_score)) * 100; // normalized to 100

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
      sessionalScore += Number(g.score);
      sessionalMax += Number(g.max_score);
    }
  });

  let sessionalPercentage = 0;
  if (sessionalMax > 0) {
    sessionalPercentage = (sessionalScore / sessionalMax) * 100;
  }

  const rawMarks = academicRules.calculateRawMarks(
    {
      midTerm: midScore,
      sessional: sessionalPercentage,
      finalExam: finalScore,
      practical: practicalScore,
    },
    offering
  );

  const finalMarks = Math.ceil(rawMarks);
  const { grade, gp } = academicRules.getGradePointDetails(finalMarks);

  return {
    raw_marks: rawMarks,
    final_marks: finalMarks,
    letter_grade: grade,
    grade_point: gp,
    has_practical: hasPractical,
    components: {
      mid_term: midScore,
      sessional: sessionalPercentage,
      final_exam: finalScore,
      practical: practicalScore,
    },
  };
};

export const getStudentTranscript = async (studentId, user) => {
  const student = await studentRepository.findById(studentId);
  if (!student) {
    throw new AppError("Student not found", 404);
  }

  if (user.role === STUDENT) {
    if (String(student.user_id) !== String(user.id)) {
      throw new AppError(
        "Forbidden: You can only view your own transcript",
        403,
      );
    }
  } else if (!isAdmin(user.role)) {
    // Teachers shouldn't see full transcripts of students unless they are admins
    throw new AppError(
      "Forbidden: You are not authorized to view student transcripts",
      403,
    );
  }

  const data = await gradesRepository.findTranscriptDataForStudent(studentId);
  const transcript = academicRules.transformTranscriptData(data);

  return {
    student: {
      id: student.id,
      roll_number: student.roll_number,
      name: student.name || student.email?.split("@")[0] || "",
      email: student.email,
      department_name: student.department_name,
      department_code: student.department_code,
      batch: student.batch,
      program: student.program,
      session: student.session,
      section: student.section,
      current_semester: student.current_semester,
    },
    academic_standing: (transcript.cgpa || 0) >= 2.0 ? "Good Standing" : "Academic Probation",
    ...transcript,
  };
};

export const getStudentAssessments = async (studentId, user) => {
  if (user.role === STUDENT) {
    const student = await studentRepository.findByUserId(user.id);
    if (!student || String(student.id) !== String(studentId)) {
      throw new AppError("Forbidden: You can only view your own grades", 403);
    }
  } else if (!isAdmin(user.role)) {
    throw new AppError("Forbidden: You are not authorized to view student assessments", 403);
  }

  const query = `
    SELECT 
      g.id,
      g.assessment_type,
      g.reference_id,
      g.title,
      g.score,
      g.max_score,
      g.created_at,
      g.updated_at,
      co.id AS offering_id,
      co.semester,
      co.section,
      c.id AS course_id,
      c.code AS course_code,
      c.title AS course_title,
      c.credit_hours,
      c.has_practical,
      co.mid_weight,
      co.sessional_weight,
      co.final_weight,
      co.practical_weight
    FROM enrollments e
    JOIN course_offerings co ON co.id = e.offering_id
    JOIN courses c ON c.id = co.course_id
    LEFT JOIN grades g ON g.enrollment_id = e.id
    WHERE e.student_id = $1 AND e.status = 'enrolled'
    ORDER BY co.semester DESC, c.code ASC, g.created_at ASC
  `;
  const result = await pool.query(query, [studentId]);

  const offeringsMap = {};
  result.rows.forEach((row) => {
    if (!offeringsMap[row.offering_id]) {
      offeringsMap[row.offering_id] = {
        offering_id: row.offering_id,
        course_id: row.course_id,
        course_code: row.course_code,
        course_title: row.course_title,
        semester: row.semester,
        section: row.section,
        credit_hours: row.credit_hours,
        has_practical: row.has_practical,
        weights: {
          mid_weight: Number(row.mid_weight),
          sessional_weight: Number(row.sessional_weight),
          final_weight: Number(row.final_weight),
          practical_weight: Number(row.practical_weight),
        },
        assessments: [],
      };
    }

    if (row.id) {
      const score = Number(row.score);
      const maxScore = Number(row.max_score);
      const percentage = maxScore > 0 ? Number(((score / maxScore) * 100).toFixed(1)) : 0;
      offeringsMap[row.offering_id].assessments.push({
        id: row.id,
        assessment_type: row.assessment_type,
        reference_id: row.reference_id,
        title: row.title,
        score,
        max_score: maxScore,
        percentage,
        created_at: row.created_at,
      });
    }
  });

  const courses = Object.values(offeringsMap).map((offering) => {
    let midScore = 0;
    let sessionalScore = 0;
    let sessionalMax = 0;
    let finalScore = 0;
    let practicalScore = 0;

    offering.assessments.forEach((g) => {
      const percentage = g.max_score > 0 ? (g.score / g.max_score) * 100 : 0;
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
        sessionalScore += g.score;
        sessionalMax += g.max_score;
      }
    });

    let sessionalPercentage = 0;
    if (sessionalMax > 0) {
      sessionalPercentage = (sessionalScore / sessionalMax) * 100;
    }

    const rawMarks = academicRules.calculateRawMarks(
      {
        midTerm: midScore,
        sessional: sessionalPercentage,
        finalExam: finalScore,
        practical: practicalScore,
      },
      offering.weights
    );

    const finalMarks = Math.ceil(rawMarks);
    const { grade, gp } = academicRules.getGradePointDetails(finalMarks);

    return {
      ...offering,
      summary: {
        raw_marks: Number(rawMarks.toFixed(2)),
        final_marks: finalMarks,
        letter_grade: grade,
        grade_point: gp,
        components: {
          mid_term: Number(midScore.toFixed(1)),
          sessional: Number(sessionalPercentage.toFixed(1)),
          final_exam: Number(finalScore.toFixed(1)),
          practical: Number(practicalScore.toFixed(1)),
        },
      },
    };
  });

  return { student_id: studentId, courses };
};

// ── Mobile Student Grades Services ───────────────────────────────────────────────

export const getMyGradesSummary = async (userId) => {
  const student = await studentRepository.findByUserId(userId);
  if (!student) {
    throw new AppError("Student profile not found", 404);
  }

  const rawTranscript = await gradesRepository.findTranscriptDataForStudent(student.id);
  const transcript = academicRules.transformTranscriptData(rawTranscript);

  const semesterGroups = transcript.courses.reduce((acc, course) => {
    const key = course.semester || "Unknown";
    if (!acc[key]) {
      acc[key] = {
        semester: key,
        creditHours: 0,
        qualityPoints: 0,
      };
    }

    acc[key].creditHours += Number(course.credit_hours) || 0;
    acc[key].qualityPoints += Number(course.quality_points) || 0;
    return acc;
  }, {});

  const semesters = Object.values(semesterGroups).map((semester) => ({
    semester: semester.semester,
    creditHours: semester.creditHours,
    sgpa: semester.creditHours
      ? Number((semester.qualityPoints / semester.creditHours).toFixed(2))
      : 0,
  }));

  const latestSemester = semesters[semesters.length - 1];

  return {
    cgpa: Number(transcript.cgpa.toFixed(2)) || 0.0,
    sgpa: latestSemester?.sgpa || 0.0,
    totalCredits: transcript.total_credit_hours || 0,
    gpaGoal: Number(student.target_cgpa) || 3.0,
    studyIntensity: student.study_intensity || "balanced",
    academicStanding: transcript.academic_standing,
    academic_standing: transcript.academic_standing,
    semesters,
    courses: await Promise.all(transcript.courses.map(async c => {
      let components = [];
      let calculation = {};
      try {
        const details = await getMyCourseGradeDetails(userId, c.course_id);
        components = details.components;
        calculation = details.calculation;
      } catch (err) {
        if (err.statusCode === 404) {
          // Fallback if not found in active enrollment (e.g. past semester)
        } else {
          throw err;
        }
      }

      // Calculate progress percentage dynamically based on course weights and graded components
      const weights = calculation?.weights || {
        mid_weight: 30,
        sessional_weight: 20,
        final_weight: 50,
        practical_weight: 0
      };

      let progress = 0;
      let sessionalCount = 0;
      components.forEach(comp => {
         if (comp.assessmentType === 'midterm') progress += Number(weights.mid_weight) || 30;
         else if (comp.assessmentType === 'final') progress += Number(weights.final_weight) || 50;
         else if (comp.assessmentType === 'practical') progress += Number(weights.practical_weight) || 0;
         else sessionalCount++;
      });
      if (sessionalCount > 0) progress += Number(weights.sessional_weight) || 20;

      return {
        offering_id: c.offering_id,
        course_code: c.course_code,
        course_title: c.course,
        credit_hours: c.credit_hours,
        marks: c.final_marks,
        grade: c.letter_grade,
        gpa: c.grade_point,
        progress: Math.min(100, progress),
        components
      };
    }))
  };
};

export const getMyAllSemesters = async (userId) => {
  const student = await studentRepository.findByUserId(userId);
  if (!student) {
    throw new AppError("Student profile not found", 404);
  }

  const rawTranscript = await gradesRepository.findTranscriptDataForStudent(student.id);
  const transcript = academicRules.transformTranscriptData(rawTranscript);

  // Group by semester
  const semestersMap = {};
  transcript.courses.forEach(c => {
    const sem = String(c.semester || 1);
    if (!semestersMap[sem]) {
      semestersMap[sem] = {
        id: `sem-${sem}`,
        name: `Semester ${sem}`,
        term: `Term ${sem}`,
        isCurrent: sem === String(student.current_semester),
        finalNumbersUpdated: true,
        creditHours: 0,
        qualityPoints: 0,
        courses: []
      };
    }
    
    semestersMap[sem].creditHours += Number(c.credit_hours) || 0;
    semestersMap[sem].qualityPoints += Number(c.quality_points) || 0;

    let midtermScore = 0;
    let sessionalScore = 0;
    let sessionalMax = 0;
    let hasMidterm = false;
    let hasFinal = false;

    (c.grades || []).forEach(g => {
      const maxScore = Number(g.max_score) || 0;
      const score = Number(g.score) || 0;
      const pct = maxScore > 0 ? (score / maxScore) * 100 : 0;
      if (g.assessment_type === 'midterm') {
        midtermScore = Math.round(pct);
        hasMidterm = true;
      } else if (g.assessment_type === 'final') {
        hasFinal = true;
      } else if (
        g.assessment_type === 'sessional' ||
        g.assessment_type === 'assignment' ||
        g.assessment_type === 'quiz' ||
        g.assessment_type === 'presentation' ||
        g.assessment_type === 'project'
      ) {
        sessionalScore += score;
        sessionalMax += maxScore;
      }
    });

    const assignmentScore = sessionalMax > 0 ? Math.round((sessionalScore / sessionalMax) * 100) : 0;
    
    let courseProgress = 100;
    if (sem === String(student.current_semester)) {
      let p = 0;
      if (hasMidterm) p += 30;
      if (sessionalMax > 0) p += 20;
      if (hasFinal) p += 50;
      courseProgress = p;
    }

    semestersMap[sem].courses.push({
      id: c.offering_id,
      course: c.course,
      name: c.course,
      code: c.course_code,
      teacher: c.teacher_name || c.teacher || "—",
      credit_hours: c.credit_hours,
      creditHours: c.credit_hours, // duplicate for mobile
      marks: c.final_marks,
      total: c.final_marks, // for mobile
      grade: c.letter_grade,
      letter: c.letter_grade, // for mobile
      gpa: c.grade_point,
      gpaPoints: c.grade_point, // for mobile
      progress: courseProgress,
      midterm: midtermScore,
      assignments: assignmentScore
    });
  });

  const semesters = Object.values(semestersMap).map(sem => {
    sem.gpa = sem.creditHours ? Number((sem.qualityPoints / sem.creditHours).toFixed(2)) : 0;
    return sem;
  });

  // Sort semesters descending
  semesters.sort((a, b) => b.name.localeCompare(a.name));

  return semesters;
};

export const updateGpaGoals = async (userId, targetCgpa, studyIntensity) => {
  const student = await studentRepository.findByUserId(userId);
  if (!student) {
    throw new AppError("Student profile not found", 404);
  }

  // Update students table directly
  const query = `
    UPDATE students
    SET 
      target_cgpa = COALESCE($1, target_cgpa),
      study_intensity = COALESCE($2, study_intensity),
      updated_at = NOW()
    WHERE id = $3
    RETURNING *;
  `;
  const result = await pool.query(query, [targetCgpa, studyIntensity, student.id]);
  return result.rows[0];
};

export const getMyCourseGradeDetails = async (userId, courseId) => {
  const student = await studentRepository.findByUserId(userId);
  if (!student) {
    throw new AppError("Student profile not found", 404);
  }

  const offering = await gradesRepository.findStudentCourseOffering(student.id, courseId);
  if (!offering) {
    throw new AppError("Course not found in student's active enrollments", 404);
  }

  const calculation = await calculateCourseGrade(student.id, offering.offering_id, {
    id: userId,
    role: "student",
  });

  const rawGrades = await gradesRepository.findGradesByStudentAndOffering(student.id, offering.offering_id);
  const components = rawGrades.map((grade) => ({
    id: grade.id,
    assessmentType: grade.assessment_type,
    title: grade.title,
    score: Number(grade.score),
    maxScore: Number(grade.max_score),
    percentage: Number(((Number(grade.score) / Number(grade.max_score)) * 100).toFixed(2)),
  }));

  return {
    offering_id: offering.offering_id,
    course_id: offering.course_id,
    course_code: offering.course_code,
    course_title: offering.course_title,
    semester: offering.semester,
    section: offering.section,
    credit_hours: offering.credit_hours,
    weights: {
      mid_term: Number(offering.mid_weight),
      sessional: Number(offering.sessional_weight),
      final_exam: Number(offering.final_weight),
      practical: Number(offering.practical_weight),
    },
    components,
    calculation,
  };
};
