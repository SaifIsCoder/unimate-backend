import { pool } from "../../config/db.js";
import { buildInsert, buildUpdate } from "../../utils/sql.helpers.js";

const TABLE = "enrollments";

const SELECT_WITH_DETAILS = `
  SELECT e.*, s.user_id AS student_user_id, s.roll_number, s.registration_no, s.department_id, d.name AS department_name,
         s.batch, s.section AS student_section, s.program AS student_program,
         u.email AS student_email, u.name AS student_name,
         co.semester, co.section, co.capacity,
         co.mid_weight, co.sessional_weight, co.final_weight, co.practical_weight,
         co.teacher_id, u_t.name AS teacher_name, u_t.email AS teacher_email,
         c.id AS course_id, c.code AS course_code, c.title AS course_title,
         c.credit_hours, c.has_practical
  FROM enrollments e
  JOIN students s ON s.id = e.student_id
  JOIN users u ON u.id = s.user_id
  LEFT JOIN departments d ON d.id = s.department_id
  JOIN course_offerings co ON co.id = e.offering_id
  JOIN courses c ON c.id = co.course_id
  LEFT JOIN teachers t ON t.id = co.teacher_id
  LEFT JOIN users u_t ON u_t.id = t.user_id
`;

export const create = async (data, client = pool) => {
  const query = buildInsert(TABLE, data);
  const result = await client.query(query.text, query.values);
  return result.rows[0];
};

export const findAll = async ({ page = 1, limit = 20 } = {}, client = pool) => {
  const offset = (page - 1) * limit;
  const result = await client.query(
    `${SELECT_WITH_DETAILS} ORDER BY e.id DESC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );

  const countResult = await client.query(
    `SELECT COUNT(*)::int AS total FROM enrollments`,
  );

  return {
    data: result.rows,
    meta: {
      total: countResult.rows[0].total,
      page,
      limit,
    },
  };
};

export const findById = async (id, client = pool) => {
  const result = await client.query(`${SELECT_WITH_DETAILS} WHERE e.id = $1`, [
    id,
  ]);
  return result.rows[0] || null;
};

export const findPlainById = async (id, client = pool) => {
  const result = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return result.rows[0] || null;
};

export const findByStudentAndOffering = async (studentId, offeringId, client = pool) => {
  const result = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE student_id = $1 AND offering_id = $2
     LIMIT 1`,
    [studentId, offeringId]
  );
  return result.rows[0] || null;
};

export const countActiveByOffering = async (offeringId, client = pool) => {
  const result = await client.query(
    `SELECT COUNT(*)::int AS total
     FROM ${TABLE}
     WHERE offering_id = $1 AND status IN ('pending', 'enrolled')`,
    [offeringId]
  );
  return result.rows[0].total;
};

export const findByStudent = async (
  studentId,
  { page = 1, limit = 20 } = {},
  client = pool,
) => {
  const offset = (page - 1) * limit;
  const result = await client.query(
    `${SELECT_WITH_DETAILS}
     WHERE e.student_id = $1
     ORDER BY e.id DESC
     LIMIT $2 OFFSET $3`,
    [studentId, limit, offset],
  );

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE student_id = $1`,
    [studentId],
  );

  return {
    data: result.rows,
    meta: { total: countRes.rows[0].total, page, limit },
  };
};

export const findByOffering = async (
  offeringId,
  { page = 1, limit = 50 } = {},
  client = pool,
) => {
  const offset = (page - 1) * limit;
  const result = await client.query(
    `${SELECT_WITH_DETAILS}
     WHERE e.offering_id = $1
     ORDER BY e.id DESC
     LIMIT $2 OFFSET $3`,
    [offeringId, limit, offset],
  );

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE offering_id = $1`,
    [offeringId],
  );

  return {
    data: result.rows,
    meta: { total: countRes.rows[0].total, page, limit },
  };
};

export const update = async (id, data, client = pool) => {
  const query = buildUpdate(TABLE, id, data);
  const result = await client.query(query.text, query.values);
  return result.rows[0] || null;
};

export const remove = async (id, client = pool) => {
  const result = await client.query(
    `DELETE FROM ${TABLE} WHERE id = $1 RETURNING *`,
    [id],
  );
  return result.rows[0] || null;
};
