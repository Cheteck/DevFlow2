const { Client } = require('pg');
const client = new Client({ 
  connectionString: 'postgresql://mosaix:mosaix@127.0.0.1:5432/mosaix_dev', 
  connectionTimeoutMillis: 5000,
  ssl: false
});
client.connect()
  .then(() => client.query('SELECT 1'))
  .then(r => { console.log('OK', r.rows); client.end(); })
  .catch(e => { console.error('ERR', e.message); client.end(); });
