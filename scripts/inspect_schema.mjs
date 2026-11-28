import { pool, closePool } from '../src/config/db.js';
import fs from 'fs';

async function inspect() {
  const result = {};

  // 1. Tables and row counts
  const tablesRes = await pool.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name;
  `);
  result.tables = {};
  for (const row of tablesRes.rows) {
    const t = row.table_name;
    const countRes = await pool.query(`SELECT count(*) FROM "${t}"`);
    result.tables[t] = { rowCount: parseInt(countRes.rows[0].count, 10) };
  }

  // 2. Columns per table
  const colRes = await pool.query(`
    SELECT 
      table_name, column_name, data_type, udt_name, is_nullable, column_default, character_maximum_length
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position;
  `);
  for (const col of colRes.rows) {
    if (result.tables[col.table_name]) {
      if (!result.tables[col.table_name].columns) {
        result.tables[col.table_name].columns = [];
      }
      result.tables[col.table_name].columns.push({
        name: col.column_name,
        type: col.data_type === 'USER-DEFINED' ? col.udt_name : col.data_type,
        nullable: col.is_nullable === 'YES',
        default: col.column_default,
        maxLength: col.character_maximum_length,
      });
    }
  }

  // 3. Foreign keys
  const fkRes = await pool.query(`
    SELECT
        tc.table_name, 
        kcu.column_name, 
        ccu.table_name AS foreign_table_name,
        ccu.column_name AS foreign_column_name,
        rc.update_rule,
        rc.delete_rule,
        tc.constraint_name
    FROM information_schema.table_constraints AS tc 
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    JOIN information_schema.referential_constraints AS rc
      ON rc.constraint_name = tc.constraint_name
    WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema='public'
    ORDER BY tc.table_name, kcu.column_name;
  `);
  result.foreignKeys = fkRes.rows;

  // 4. Indexes & Unique constraints
  const idxRes = await pool.query(`
    SELECT
        t.relname AS table_name,
        i.relname AS index_name,
        ix.indisunique AS is_unique,
        ix.indisprimary AS is_primary,
        pg_get_indexdef(ix.indexrelid) AS index_def
    FROM pg_class t
    JOIN pg_index ix ON t.oid = ix.indrelid
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relkind = 'r'
    ORDER BY t.relname, i.relname;
  `);
  result.indexes = idxRes.rows;

  // 5. Check constraints
  const chkRes = await pool.query(`
    SELECT
      tc.table_name,
      tc.constraint_name,
      cc.check_clause
    FROM information_schema.table_constraints tc
    JOIN information_schema.check_constraints cc
      ON tc.constraint_name = cc.constraint_name
      AND tc.constraint_schema = cc.constraint_schema
    WHERE tc.constraint_type = 'CHECK' AND tc.table_schema = 'public'
    ORDER BY tc.table_name, tc.constraint_name;
  `);
  result.checkConstraints = chkRes.rows;

  fs.writeFileSync('./schema_dump.json', JSON.stringify(result, null, 2));
  console.log('Schema dump written to schema_dump.json successfully.');

  await closePool();
}

inspect().catch(async (e) => {
  console.error(e);
  await closePool();
  process.exit(1);
});
