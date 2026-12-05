import { ADMIN, STUDENT } from "../../constants/roles.js";
import { AppError } from "../../utils/app-error.js";
import { omitUndefined } from "../../utils/sql.helpers.js";
import * as studentRepository from "./student.repository.js";
import * as userRepository from "../user/user.repository.js";
import * as gradesRepository from "../grades/grades.repository.js";
import * as academicRules from "../../utils/academic-rules.js";
import { getPagination } from "../../utils/pagination.js";
import { pool } from "../../config/db.js";

const assertStudentUser = async (userId) => {
  const user = await userRepository.findById(userId);

  if (!user) {
    throw new AppError("User not found", 404);
  }

  if (user.role !== STUDENT) {
    throw new AppError("User role must be student", 400);
  }

  return user;
};

const buildFullStudentProfile = async (student) => {
  if (!student) return null;

  // 1. Fetch transcript data to compute dynamic CGPA and credit hours
  let cgpa = 0.0;
  let totalCreditHours = 0;
  let latestSgpa = 0.0;
  const rawTranscript = await gradesRepository.findTranscriptDataForStudent(student.id);
  const transcript = academicRules.transformTranscriptData(rawTranscript);
  cgpa = Number(transcript.cgpa?.toFixed(2)) || 0.0;
  totalCreditHours = transcript.total_credit_hours || 0;

  const semesterGroups = transcript.courses?.reduce((acc, course) => {
    const key = course.semester || "Unknown";
    if (!acc[key]) {
      acc[key] = { creditHours: 0, qualityPoints: 0 };
    }
    acc[key].creditHours += Number(course.credit_hours) || 0;
    acc[key].qualityPoints += Number(course.quality_points) || 0;
    return acc;
  }, {}) || {};

  const semesters = Object.values(semesterGroups).map(sem => ({
    sgpa: sem.creditHours ? Number((sem.qualityPoints / sem.creditHours).toFixed(2)) : 0,
  }));
  latestSgpa = semesters.length > 0 ? semesters[semesters.length - 1].sgpa : 0.0;

  // 2. Fetch overall attendance
  let averageAttendance = 100.0;
  const attResult = await pool.query(`
    SELECT 
      COUNT(ar.id) FILTER (WHERE ar.status = 'present') AS present_count,
      COUNT(ar.id) FILTER (WHERE ar.status = 'leave') AS leave_count,
      (SELECT COUNT(*)::int FROM attendance_sessions s 
       JOIN enrollments en ON en.offering_id = s.offering_id 
       WHERE en.student_id = $1 AND en.status = 'enrolled') AS total_lectures
    FROM enrollments e
    LEFT JOIN attendance_records ar ON ar.enrollment_id = e.id
    WHERE e.student_id = $1 AND e.status = 'enrolled'
  `, [student.id]);

  const row = attResult.rows[0];
  const totalLectures = parseInt(row?.total_lectures, 10) || 0;
  const present = parseInt(row?.present_count, 10) || 0;
  const leave = parseInt(row?.leave_count, 10) || 0;
  const adjusted = totalLectures - leave;
  if (adjusted > 0) {
    averageAttendance = Number(((present / adjusted) * 100).toFixed(2));
  }

  // 3. Fetch active enrollments with course details
  const enrollments = await studentRepository.getEnrollments(student.id);

  return {
    ...student,
    name: student.name || student.email?.split("@")[0] || "",
    registrationNumber: student.roll_number,
    cgpa,
    sgpa: latestSgpa,
    total_credit_hours: totalCreditHours,
    creditsEnrolled: totalCreditHours,
    academic_standing: cgpa >= 2.0 ? "Good Standing" : "Academic Probation",
    average_attendance: averageAttendance,
    overall_percentage: averageAttendance,
    overallPercentage: averageAttendance,
    averageAttendance: averageAttendance,
    enrolled_courses_count: enrollments.length,
    enrolled_courses: enrollments,
    personal: {
      email: student.email,
      phone: student.phone || "",
      address: student.address || "",
      dob: student.date_of_birth ? student.date_of_birth.toISOString().split("T")[0] : null,
    },
    guardian: {
      name: student.father_name || "",
      relation: student.guardian_relation || "Father",
      phone: student.guardian_phone || "",
      emergencyPhone: student.emergency_phone || "",
    },
  };
};

export const createStudent = async (payload) => {
  await assertStudentUser(payload.user_id);

  const existingProfile = await studentRepository.findByUserId(payload.user_id);

  if (existingProfile) {
    throw new AppError("User already has a student profile", 409);
  }

  return studentRepository.create(payload);
};

export const getStudentFilters = async () => {
  return studentRepository.getStudentFilters();
};

export const getStudents = async (query = {}) => {
  const { page, limit, offset } = getPagination(query);
  return studentRepository.findAll(limit, offset, query);
};

const assertAdminDepartmentAccess = (student, requester) => {
  if (requester?.role !== ADMIN) {
    return;
  }

  if (
    requester.department_id === null ||
    requester.department_id === undefined ||
    Number(student.department_id) !== Number(requester.department_id)
  ) {
    throw new AppError("Access denied: student belongs to another department", 403);
  }
};

export const getStudentById = async (id, requester) => {
  const student = await studentRepository.findById(id);

  if (!student) {
    throw new AppError("Student not found", 404);
  }

  assertAdminDepartmentAccess(student, requester);
  return buildFullStudentProfile(student);
};

export const getStudentByUserId = async (userId) => {
  const student = await studentRepository.findByUserId(userId);
  if (!student) {
    throw new AppError("Student profile not found", 404);
  }

  return buildFullStudentProfile(student);
};

export const getStudentEnrollments = async (id, requester) => {
  const student = await studentRepository.findById(id);

  if (!student) {
    throw new AppError("Student not found", 404);
  }

  assertAdminDepartmentAccess(student, requester);
  return studentRepository.getEnrollments(id);
};

export const getStudentsBySemester = async (semester) => {
  return studentRepository.findBySemester(semester);
};

export const getStudentEnrollmentsByUserId = async (userId) => {
  const student = await studentRepository.findByUserId(userId);

  if (!student) {
    throw new AppError("Student profile not found", 404);
  }

  return studentRepository.getEnrollments(student.id);
};

export const updateStudent = async (id, payload, requester) => {
  const existingStudent = await studentRepository.findById(id);

  if (!existingStudent) {
    throw new AppError("Student not found", 404);
  }

  assertAdminDepartmentAccess(existingStudent, requester);

  if (payload.user_id) {
    await assertStudentUser(payload.user_id);
  }

  const data = omitUndefined(payload);
  return studentRepository.update(id, data);
};
export const deleteStudent = async (id, requester) => {
  const existingStudent = await studentRepository.findById(id);

  if (!existingStudent) {
    throw new AppError("Student profile not found", 404);
  }

  assertAdminDepartmentAccess(existingStudent, requester);
  const student = await studentRepository.remove(id);

  if (!student) {
    throw new AppError("Student profile not found", 404);
  }

  return student;
};
