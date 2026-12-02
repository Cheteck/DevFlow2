const net = require('net');
const socket = new net.Socket();
socket.setTimeout(5000);
socket.on('connect', () => {
  console.log('TCP connected!');
  socket.end();
});
socket.on('timeout', () => {
  console.log('TCP timeout');
  socket.destroy();
});
socket.on('error', (err) => {
  console.log('TCP error:', err.message);
  socket.destroy();
});
socket.connect(5432, '127.0.0.1');
