import { pool } from "../../config/db.js";

export const findUserByEmail = async (email) => {
  const result = await pool.query(
    `SELECT * FROM users WHERE LOWER(email) = LOWER($1)`,
    [email],
  );
  return result.rows[0] || null;
};

export const findUserById = async (id) => {
  const result = await pool.query(`SELECT * FROM users WHERE id = $1`, [id]);
  return result.rows[0] || null;
};

export const findAuthContextById = async (id) => {
  const result = await pool.query(
    `SELECT u.id, u.role, u.is_active, a.department_id AS admin_department_id
     FROM users u
     LEFT JOIN admins a ON a.user_id = u.id
     WHERE u.id = $1`,
    [id],
  );
  return result.rows[0] || null;
};

export const findStudentByUserId = async (userId) => {
  const result = await pool.query(`SELECT * FROM students WHERE user_id = $1`, [
    userId,
  ]);
  return result.rows[0] || null;
};

export const findTeacherByUserId = async (userId) => {
  const result = await pool.query(`SELECT * FROM teachers WHERE user_id = $1`, [
    userId,
  ]);
  return result.rows[0] || null;
};

export const findAdminByUserId = async (userId) => {
  const result = await pool.query(`SELECT * FROM admins WHERE user_id = $1`, [
    userId,
  ]);
  return result.rows[0] || null;
};

export const findStudentByEmailAndRollNumber = async (email, rollNumber) => {
  const result = await pool.query(
    `SELECT u.*, s.roll_number
     FROM users u
     JOIN students s ON s.user_id = u.id
     WHERE LOWER(u.email) = LOWER($1)
       AND LOWER(s.roll_number) = LOWER($2)
       AND u.role = 'student'`,
    [email, rollNumber],
  );
  return result.rows[0] || null;
};

export const findTeacherByEmailAndEmployeeId = async (email, employeeId) => {
  const result = await pool.query(
    `SELECT u.*, t.employee_id
     FROM users u
     JOIN teachers t ON t.user_id = u.id
     WHERE LOWER(u.email) = LOWER($1)
       AND LOWER(t.employee_id) = LOWER($2)
       AND u.role = 'teacher'`,
    [email, employeeId],
  );
  return result.rows[0] || null;
};

export const setPassword = async (userId, passwordHash) => {
  const result = await pool.query(
    `UPDATE users
     SET password_hash = $1, password_changed = true, updated_at = NOW()
     WHERE id = $2
     RETURNING id, email, role, is_active, password_changed`,
    [passwordHash, userId],
  );
  return result.rows[0] || null;
};

export const authSessionRepository = {
  async createSession({ userId, familyId, jti, tokenHash, expiresAt }) {
    const result = await pool.query(
      `INSERT INTO auth_sessions (user_id, family_id, jti, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [userId, familyId, jti, tokenHash, expiresAt],
    );
    return result.rows[0] || null;
  },

  async findByJti(jti) {
    const result = await pool.query(
      `SELECT * FROM auth_sessions WHERE jti = $1`,
      [jti],
    );
    return result.rows[0] || null;
  },

  async rotateSession({ jti, replacedByJti }) {
    const result = await pool.query(
      `UPDATE auth_sessions
       SET revoked_at = NOW(), replaced_by_jti = $2
       WHERE jti = $1 AND revoked_at IS NULL
       RETURNING *`,
      [jti, replacedByJti],
    );
    return result.rows[0] || null;
  },

  async revokeByJti(jti) {
    const result = await pool.query(
      `UPDATE auth_sessions
       SET revoked_at = COALESCE(revoked_at, NOW())
       WHERE jti = $1
       RETURNING *`,
      [jti],
    );
    return result.rows[0] || null;
  },

  async revokeFamily(familyId) {
    const result = await pool.query(
      `UPDATE auth_sessions
       SET revoked_at = COALESCE(revoked_at, NOW())
       WHERE family_id = $1`,
      [familyId],
    );
    return result.rowCount || 0;
  },

  async revokeAllForUser(userId) {
    const result = await pool.query(
      `UPDATE auth_sessions
       SET revoked_at = COALESCE(revoked_at, NOW())
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
    return result.rowCount || 0;
  },
};
