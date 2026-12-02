const http = require('http');

function request(path) {
  return new Promise((resolve, reject) => {
    const req = http.get('http://localhost:3000' + path, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.setTimeout(5000, () => reject(new Error('timeout')));
  });
}

async function test() {
  try {
    const health = await request('/health');
    console.log('Health:', health.status, health.body.substring(0, 200));
    
    const ready = await request('/ready');
    console.log('Ready:', ready.status, ready.body.substring(0, 200));
    
    const root = await request('/');
    console.log('Root:', root.status, root.body.substring(0, 300));
  } catch(e) {
    console.error('Error:', e.message);
  }
}

test();
