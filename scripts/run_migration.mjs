import { pool, closePool } from '../src/config/db.js';
import fs from 'fs';
import path from 'path';

async function runMigration() {
  console.log('Running non-destructive migration...');

  const migrationSql = fs.readFileSync(
    path.resolve('./prisma/migrations/20261122190000_extend_student_profile_and_indexes/migration.sql'),
    'utf8'
  );

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Run migration DDL
    console.log('Executing DDL statements...');
    await client.query(migrationSql);
    console.log('DDL executed successfully.');

    // Ensure all existing students have status = 'active' if null
    await client.query(`
      UPDATE students 
      SET status = 'active' 
      WHERE status IS NULL;
    `);

    // Backfill registration_no for existing students if not set
    const studentsRes = await client.query(`
      SELECT s.id, s.roll_number, s.batch, d.code AS dept_code
      FROM students s
      LEFT JOIN departments d ON d.id = s.department_id
      WHERE s.registration_no IS NULL;
    `);

    console.log(`Backfilling registration_no for ${studentsRes.rows.length} students...`);
    for (const student of studentsRes.rows) {
      const roll = student.roll_number;
      let regNo = null;

      if (roll === 'BSIT-F23-012') {
        regNo = '2023-US-IT-012';
      } else if (roll.startsWith('CS-24-')) {
        const num = roll.split('-')[2];
        regNo = `2024-US-CS-${num}`;
      } else if (roll.startsWith('SE-24-')) {
        const num = roll.split('-')[2];
        regNo = `2024-US-SE-${num}`;
      } else if (roll === 'STD-001') {
        regNo = '2024-US-CS-101';
      } else if (roll === 'STD-002') {
        regNo = '2024-US-CS-102';
      } else if (roll === 'R-001') {
        regNo = '2024-US-SYS-001';
      } else {
        const year = student.batch || 2024;
        const dept = student.dept_code || 'GEN';
        regNo = `${year}-US-${dept}-${roll.replace(/[^a-zA-Z0-9]/g, '')}`;
      }

      await client.query(
        `UPDATE students SET registration_no = $1 WHERE id = $2`,
        [regNo, student.id]
      );
      console.log(`  Updated student ${student.roll_number} -> registration_no: ${regNo}`);
    }

    await client.query('COMMIT');
    console.log('Migration committed successfully!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration failed and rolled back:', err);
    throw err;
  } finally {
    client.release();
    await closePool();
  }
}

runMigration().catch((err) => {
  console.error('Error running migration:', err);
  process.exit(1);
});
