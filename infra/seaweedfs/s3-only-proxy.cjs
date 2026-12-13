'use strict';
// Hosted CI candidate only. No HTTP parsing, no dynamic destinations,
// no credentials, no logging of request contents. Preserve SigV4 bytes.
const net = require('node:net');
const server = net.createServer({allowHalfOpen: true}, downstream => {
  const upstream = net.createConnection({host: 'minio', port: 9000, allowHalfOpen: true});
  const close = () => { downstream.destroy(); upstream.destroy(); };
  downstream.setTimeout(120000, close);
  upstream.setTimeout(120000, close);
  downstream.on('error', close);
  upstream.on('error', close);
  downstream.on('close', () => upstream.destroy());
  upstream.on('close', () => downstream.destroy());
  downstream.pipe(upstream);
  upstream.pipe(downstream);
});
server.maxConnections = 128;
server.on('error', () => process.exit(1));
server.listen(9000, '0.0.0.0');
process.on('SIGTERM', () => server.close(() => process.exit(0)));
