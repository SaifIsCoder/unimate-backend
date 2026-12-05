import Joi from "joi";

export const idParams = Joi.object({
  id: Joi.string().uuid().required(),
});

import { paginationSchema } from "../../utils/pagination.js";

export const listQuery = Joi.object({
  ...paginationSchema,
  search: Joi.string().trim().allow("").optional(),
  department_id: Joi.number().integer().optional(),
  batch: Joi.number().integer().optional(),
  semester: Joi.alternatives().try(Joi.number().integer(), Joi.string().trim()).optional(),
  is_active: Joi.alternatives().try(Joi.boolean(), Joi.string().valid("true", "false", "all")).optional(),
  sortBy: Joi.string().valid("roll_number", "name", "email", "batch", "department", "created_at", "current_semester").optional(),
  sortOrder: Joi.string().valid("asc", "desc", "ASC", "DESC").optional(),
});

export const emptyQuery = Joi.object({});

export const semesterParams = Joi.object({
  semester: Joi.string().trim().min(1).max(50).required(),
});

export const createStudentBody = Joi.object({
  user_id: Joi.string().uuid().required(),
  roll_number: Joi.string().trim().min(2).max(50).required(),
 department_id: Joi.number().integer().optional(),
  batch: Joi.number().integer().min(1900).max(2200),
});

export const updateStudentBody = Joi.object({
  roll_number: Joi.string().trim().min(2).max(50),
  department_id: Joi.number().integer().optional(),
  batch: Joi.number().integer().min(1900).max(2200).allow(null),
  program: Joi.string().trim().max(100).allow(null, "").optional(),
  session: Joi.string().trim().max(50).allow(null, "").optional(),
  section: Joi.string().trim().max(20).allow(null, "").optional(),
  gender: Joi.string().trim().max(20).allow(null, "").optional(),
  date_of_birth: Joi.date().iso().allow(null).optional(),
  current_semester: Joi.number().integer().min(1).max(20).allow(null).optional(),
  phone: Joi.string().trim().max(50).allow(null, "").optional(),
  address: Joi.string().trim().max(255).allow(null, "").optional(),
  father_name: Joi.string().trim().max(100).allow(null, "").optional(),
  guardian_phone: Joi.string().trim().max(50).allow(null, "").optional(),
  guardian_relation: Joi.string().trim().max(50).allow(null, "").optional(),
  emergency_phone: Joi.string().trim().max(50).allow(null, "").optional(),
  target_cgpa: Joi.number().min(0).max(4).allow(null).optional(),
  study_intensity: Joi.string().trim().valid("balanced", "high", "aggressive").allow(null).optional(),
}).min(1);
