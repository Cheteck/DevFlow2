const { Client } = require('pg');
const client = new Client({ 
  connectionString: 'postgresql://mosaix:mosaix@172.18.0.2:5432/mosaix_dev', 
  connectionTimeoutMillis: 5000,
  ssl: false
});
client.connect()
  .then(() => client.query('SELECT 1'))
  .then(r => { console.log('OK', r.rows); client.end(); })
  .catch(e => { console.error('ERR', e.message); client.end(); });
