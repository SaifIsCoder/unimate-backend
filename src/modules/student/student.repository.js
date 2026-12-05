import { pool } from "../../config/db.js";
import { buildInsert, buildUpdate } from "../../utils/sql.helpers.js";

const TABLE = "students";

export const create = async (data) => {
  const query = buildInsert(TABLE, data);
  const result = await pool.query(query.text, query.values);
  return result.rows[0];
};
export const createWithClient = async (client, data) => {
  const query = buildInsert(TABLE, data);
  const result = await client.query(query.text, query.values);
  return result.rows[0];
};
export const findAll = async (limit = 20, offset = 0, filters = {}, client = pool) => {
  const filterObj = typeof filters === "object" && filters !== null ? filters : { department_id: filters };
  const values = [];
  const whereClauses = [];

  if (filterObj.department_id !== undefined && filterObj.department_id !== null && filterObj.department_id !== "") {
    values.push(filterObj.department_id);
    whereClauses.push(`s.department_id = $${values.length}`);
  }

  if (filterObj.batch !== undefined && filterObj.batch !== null && filterObj.batch !== "") {
    values.push(filterObj.batch);
    whereClauses.push(`s.batch = $${values.length}`);
  }

  if (filterObj.semester !== undefined && filterObj.semester !== null && filterObj.semester !== "") {
    const semNum = parseInt(filterObj.semester, 10);
    if (!isNaN(semNum)) {
      values.push(semNum);
      const sIdx = values.length;
      whereClauses.push(`(s.current_semester = $${sIdx} OR EXISTS (
        SELECT 1 FROM enrollments e JOIN course_offerings co ON co.id = e.offering_id WHERE e.student_id = s.id AND co.semester ILIKE '%' || $${sIdx} || '%'
      ))`);
    } else {
      values.push(`%${filterObj.semester}%`);
      whereClauses.push(`EXISTS (
        SELECT 1 FROM enrollments e JOIN course_offerings co ON co.id = e.offering_id WHERE e.student_id = s.id AND co.semester ILIKE $${values.length}
      )`);
    }
  }

  if (filterObj.is_active !== undefined && filterObj.is_active !== null && filterObj.is_active !== "" && filterObj.is_active !== "all") {
    const isActive = filterObj.is_active === true || filterObj.is_active === "true";
    values.push(isActive);
    whereClauses.push(`u.is_active = $${values.length}`);
  }

  if (filterObj.search && filterObj.search.trim()) {
    values.push(`%${filterObj.search.trim()}%`);
    const sIdx = values.length;
    whereClauses.push(`(s.roll_number ILIKE $${sIdx} OR u.email ILIKE $${sIdx} OR u.name ILIKE $${sIdx} OR d.name ILIKE $${sIdx} OR d.code ILIKE $${sIdx})`);
  }

  const whereClause = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  // Sorting
  let orderBy = "ORDER BY s.id DESC";
  const sortOrder = (filterObj.sortOrder || "ASC").toUpperCase() === "DESC" ? "DESC" : "ASC";
  if (filterObj.sortBy === "roll_number") {
    orderBy = `ORDER BY s.roll_number ${sortOrder}`;
  } else if (filterObj.sortBy === "name") {
    orderBy = `ORDER BY u.name ${sortOrder} NULLS LAST`;
  } else if (filterObj.sortBy === "email") {
    orderBy = `ORDER BY u.email ${sortOrder}`;
  } else if (filterObj.sortBy === "batch") {
    orderBy = `ORDER BY s.batch ${sortOrder} NULLS LAST`;
  } else if (filterObj.sortBy === "department") {
    orderBy = `ORDER BY d.name ${sortOrder} NULLS LAST`;
  } else if (filterObj.sortBy === "current_semester") {
    orderBy = `ORDER BY s.current_semester ${sortOrder} NULLS LAST`;
  } else if (filterObj.sortBy === "created_at") {
    orderBy = `ORDER BY s.created_at ${sortOrder}`;
  }

  const limitIdx = values.length + 1;
  const offsetIdx = values.length + 2;
  values.push(limit, offset);

  const countValues = values.slice(0, values.length - 2);
  const countQuery = `SELECT COUNT(*)::int as total
     FROM students s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN departments d ON d.id = s.department_id
     ${whereClause}`;

  const [result, countResult] = await Promise.all([
    client.query(
      `SELECT s.*, u.name, u.email, u.role, u.is_active, u.avatar_url, d.name AS department_name, d.code AS department_code
       FROM students s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN departments d ON d.id = s.department_id
       ${whereClause}
       ${orderBy}
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
       values
    ),
    client.query(countQuery, countValues),
  ]);
  const total = countResult.rows[0].total;

  return {
    data: result.rows,
    meta: {
      total,
      limit,
      page: Math.floor(offset / limit) + 1,
      totalPages: Math.ceil(total / limit) || 1,
    }
  };
};

export const getDistinctBatches = async (client = pool) => {
  const result = await client.query(
    "SELECT DISTINCT batch FROM students WHERE batch IS NOT NULL ORDER BY batch DESC"
  );
  return result.rows.map((r) => r.batch);
};

export const getStudentFilters = async (client = pool) => {
  const batches = await getDistinctBatches(client);
  return { batches };
};

export const findById = async (id, client = pool) => {
  const result = await client.query(
    `SELECT s.*, u.name, u.email, u.role, u.is_active, u.avatar_url, d.name AS department_name, d.code AS department_code
     FROM students s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN departments d ON d.id = s.department_id
     WHERE s.id = $1`,
    [id],
  );
  return result.rows[0] || null;
};

export const findByUserId = async (userId, client = pool) => {
  const result = await client.query(
    `SELECT s.*, u.name, u.email, u.role, u.is_active, u.avatar_url, d.name AS department_name, d.code AS department_code
     FROM students s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN departments d ON d.id = s.department_id
     WHERE s.user_id = $1`,
    [userId],
  );
  return result.rows[0] || null;
};

export const findByDepartmentId = async (departmentId, client = pool) => {
  const result = await client.query(
    `SELECT * FROM ${TABLE} WHERE department_id = $1`,
    [departmentId],
  );
  return result.rows;
};

export const update = async (id, data, client = pool) => {
  const query = buildUpdate(TABLE, id, data);
  const result = await client.query(query.text, query.values);
  return result.rows[0] || null;
};


export const getEnrollments = async (studentId, client = pool) => {
  const result = await client.query(
    `SELECT e.*, co.semester, co.section,
            co.mid_weight, co.sessional_weight, co.final_weight, co.practical_weight,
            c.id AS course_id, c.code AS course_code, c.title AS course_title,
            c.credit_hours,
            t.id AS teacher_id, u.email AS teacher_email,
            COALESCE(u.name, split_part(u.email, '@', 1)) AS teacher_name
     FROM enrollments e
     JOIN course_offerings co ON co.id = e.offering_id
     JOIN courses c ON c.id = co.course_id
     LEFT JOIN teachers t ON t.id = co.teacher_id
     LEFT JOIN users u ON u.id = t.user_id
     WHERE e.student_id = $1
     ORDER BY e.id DESC`,
    [studentId],
  );
  return result.rows;
};
export const remove = async (id, client = pool) => {
  const result = await client.query(
    `DELETE FROM ${TABLE} WHERE id = $1 RETURNING *`,
    [id],
  );
  return result.rows[0] || null;
};
export const findBySemester = async (semester, client = pool) => {
  const query = `
    SELECT 
        s.*, 
        u.email,
        d.name AS department_name,
        json_agg(json_build_object(
            'offering_id', co.id,
            'course_title', c.title,
            'course_code', c.code,
            'section', co.section,
            'teacher', u_t.email
        )) as enrollments
    FROM students s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN departments d ON d.id = s.department_id
    JOIN enrollments e ON s.id = e.student_id
    JOIN course_offerings co ON co.id = e.offering_id
    JOIN courses c ON c.id = co.course_id
    LEFT JOIN teachers t ON t.id = co.teacher_id
    LEFT JOIN users u_t ON u_t.id = t.user_id
    WHERE co.semester = $1 AND e.status = 'enrolled'
    GROUP BY s.id, u.email, d.name;
  `;
  const result = await client.query(query, [semester]);
  return result.rows;
};
