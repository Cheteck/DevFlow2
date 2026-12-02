import { Pool } from 'pg';
const pool = new Pool({ connectionString: 'postgresql://mosaix:mosaix@172.18.0.2:5432/mosaix_dev', connectionTimeoutMillis: 5000 });
try {
  const r = await pool.query('SELECT 1 as test');
  console.log('DB connected:', r.rows);
} catch(e) {
  console.error('DB error:', e.message);
}
await pool.end();
