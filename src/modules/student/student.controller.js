import * as studentService from "./student.service.js";
import { sendSuccess } from "../../utils/response.js";

export const createStudent = async (req, res) => {
  const student = await studentService.createStudent(req.body);
  return sendSuccess(res, student, 201);
};

export const getStudents = async (req, res) => {
  const query = { ...req.query };
  if (req.user?.role === "admin" && req.user?.department_id) {
    query.department_id = req.user.department_id;
  }
  const students = await studentService.getStudents(query);
  return sendSuccess(res, students);
};

export const getMe = async (req, res) => {
  console.log(req.user);
  console.log("controller",req.user.id);
  const student = await studentService.getStudentByUserId(req.user.id);
  return sendSuccess(res, student);
};

export const getStudentById = async (req, res) => {
  const student = await studentService.getStudentById(req.params.id);
  return sendSuccess(res, student);
};

export const getStudentEnrollments = async (req, res) => {
  const enrollments = await studentService.getStudentEnrollments(req.params.id);
  return sendSuccess(res, enrollments);
};

export const getMyEnrollments = async (req, res) => {
  const enrollments = await studentService.getStudentEnrollmentsByUserId(req.user.id);
  return sendSuccess(res, enrollments);
};

export const updateStudent = async (req, res) => {
  const student = await studentService.updateStudent(req.params.id, req.body);
  return sendSuccess(res, student);
};

export const deleteStudent = async (req, res) => {
  await studentService.deleteStudent(req.params.id);
  return sendSuccess(res, { message: "Student profile deleted successfully" });
};

export const getStudentFilters = async (req, res) => {
  const filters = await studentService.getStudentFilters();
  return sendSuccess(res, filters);
};

export const getStudentsBySemester = async (req, res) => {
  const { semester } = req.params;
  const students = await studentService.getStudentsBySemester(semester);
  return sendSuccess(res, students);
};
