import { pool } from "../../config/db.js";

export const createAnnouncement = async (data, client = pool) => {
  const query = `
    INSERT INTO announcements (author_id, title, content, department_id, semester, type, image_url)
    VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *;
  `;
  const result = await client.query(query, [
    data.author_id,
    data.title,
    data.content,
    data.department_id || null,
    data.semester || null,
    data.type || "general",
    data.image_url || null,
  ]);
  return result.rows[0];
};

export const addOfferingTargets = async (announcementId, offeringIds, client = pool) => {
  const values = offeringIds.flatMap((oid) => [announcementId, oid]);
  const placeholders = offeringIds
    .map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`)
    .join(", ");
  const query = `INSERT INTO announcement_offerings (announcement_id, offering_id) VALUES ${placeholders}`;
  await client.query(query, values);
};

export const findOfferingIdsByAnnouncementId = async (
  announcementId,
  client = pool,
) => {
  const result = await client.query(
    `SELECT offering_id FROM announcement_offerings WHERE announcement_id = $1`,
    [announcementId],
  );
  return result.rows.map((r) => r.offering_id);
};

export const getByOffering = async (
  offeringId,
  { page = 1, limit = 20 } = {},
) => {
  const offset = (page - 1) * limit;
  const query = `
    SELECT a.* FROM announcements a
    LEFT JOIN announcement_offerings ao ON ao.announcement_id = a.id
    WHERE ao.offering_id = $1
    ORDER BY a.created_at DESC LIMIT $2 OFFSET $3
  `;
  const result = await pool.query(query, [offeringId, limit, offset]);

  const countRes = await pool.query(
    `SELECT COUNT(*)::int AS total FROM announcement_offerings WHERE offering_id = $1`,
    [offeringId],
  );

  return {
    data: result.rows,
    meta: { total: countRes.rows[0].total, page, limit },
  };
};

export const getBySemester = async (
  semester,
  { page = 1, limit = 20 } = {},
) => {
  const offset = (page - 1) * limit;
  const [result, countRes] = await Promise.all([
    pool.query(
      `SELECT * FROM announcements WHERE semester = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [semester, limit, offset],
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total FROM announcements WHERE semester = $1`,
      [semester],
    ),
  ]);

  return {
    data: result.rows,
    meta: { total: countRes.rows[0].total, page, limit },
  };
};

export const getByDepartment = async (
  departmentId,
  { page = 1, limit = 20 } = {},
) => {
  const offset = (page - 1) * limit;
  const [result, countRes] = await Promise.all([
    pool.query(
      `SELECT * FROM announcements WHERE department_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [departmentId, limit, offset],
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total FROM announcements WHERE department_id = $1`,
      [departmentId],
    ),
  ]);

  return {
    data: result.rows,
    meta: { total: countRes.rows[0].total, page, limit },
  };
};

export const findById = async (id) => {
  const result = await pool.query(
    `SELECT * FROM announcements WHERE id = $1`,
    [id]
  );
  return result.rows[0] || null;
};

export const getRecent = async ({ page = 1, limit = 20 } = {}) => {
  const offset = (page - 1) * limit;
  const [result, countRes] = await Promise.all([
    pool.query(
      `SELECT * FROM announcements ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset],
    ),
    pool.query(`SELECT COUNT(*)::int AS total FROM announcements`),
  ]);

  return {
    data: result.rows,
    meta: { total: countRes.rows[0].total, page, limit },
  };
};

export const getRelevantForStudent = async (
  { departmentId, offeringIds, semesters },
  { page = 1, limit = 20, recentHours = null } = {},
) => {
  // New announcements have one audience. For older records with several
  // targets, require every populated audience to match.
  const visibleAnnouncements = `
    FROM announcements a
    CROSS JOIN LATERAL (
      SELECT COUNT(*) > 0 AS has_targets,
             COALESCE(BOOL_OR(ao.offering_id = ANY($2::uuid[])), false) AS matches
      FROM announcement_offerings ao
      WHERE ao.announcement_id = a.id
    ) targets
    WHERE (a.department_id IS NULL OR a.department_id = $1::int)
      AND (a.semester IS NULL OR a.semester = ANY($3::text[]))
      AND CASE
        WHEN targets.has_targets THEN targets.matches
        WHEN a.offering_id IS NOT NULL THEN a.offering_id = ANY($2::uuid[])
        ELSE true
      END
      AND (a.department_id IS NOT NULL OR a.semester IS NOT NULL
        OR a.offering_id IS NOT NULL OR targets.has_targets)
      AND ($4::int IS NULL OR a.created_at >= NOW() - $4::int * INTERVAL '1 hour')
  `;
  const values = [departmentId, offeringIds, semesters, recentHours];
  const offset = (page - 1) * limit;
  const [result, countResult] = await Promise.all([
    pool.query(
      `SELECT a.* ${visibleAnnouncements}
       ORDER BY a.created_at DESC, a.id
       LIMIT $5 OFFSET $6`,
      [...values, limit, offset],
    ),
    pool.query(`SELECT COUNT(*)::int AS total ${visibleAnnouncements}`, values),
  ]);

  return {
    data: result.rows,
    meta: { total: countResult.rows[0].total, page, limit },
  };
};

export const markAsRead = async (announcementId, userId, client = pool) => {
  const query = `
    INSERT INTO announcement_reads (announcement_id, user_id)
    VALUES ($1, $2)
    ON CONFLICT (announcement_id, user_id) DO NOTHING
    RETURNING *;
  `;
  const result = await client.query(query, [announcementId, userId]);
  return result.rows[0] || null;
};

export const findReadAnnouncementIds = async (userId, announcementIds, client = pool) => {
  if (!announcementIds || announcementIds.length === 0) {
    return [];
  }

  const result = await client.query(
    `SELECT announcement_id FROM announcement_reads WHERE user_id = $1 AND announcement_id = ANY($2::uuid[])`,
    [userId, announcementIds],
  );
  return result.rows.map((row) => row.announcement_id);
};

export const updateAnnouncement = async (id, data, client = pool) => {
  const fields = [];
  const values = [];
  let index = 1;
  
  if (data.title) {
    fields.push(`title = $${index++}`);
    values.push(data.title);
  }
  if (data.content) {
    fields.push(`content = $${index++}`);
    values.push(data.content);
  }
  
  if (fields.length === 0) return null;
  
  values.push(id);
  const query = `UPDATE announcements SET ${fields.join(", ")} WHERE id = $${index} RETURNING *`;
  
  const result = await client.query(query, values);
  return result.rows[0];
};

export const deleteAnnouncement = async (id, client = pool) => {
  const result = await client.query(`DELETE FROM announcements WHERE id = $1 RETURNING *`, [id]);
  return result.rows[0] || null;
};
