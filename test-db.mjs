import { Pool } from 'pg';
const pool = new Pool({ connectionString: 'postgresql://mosaix:mosaix@localhost:5432/mosaix_dev' });
try {
  const r = await pool.query('SELECT 1 as test');
  console.log('DB connected:', r.rows);
} catch(e) {
  console.error('DB error:', e.message);
}
await pool.end();
