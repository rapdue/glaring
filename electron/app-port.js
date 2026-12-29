// The desktop app's server keeps its port from one start to the next: what the window keeps in
// localStorage (finished subagents that were cleared, open sections of the git view, ...) belongs to
// the origin, port included, and would be empty again after every restart. The port is still a
// random one, and only the app's own window gets answers on it (token).
const fs = require('fs');
const net = require('net');
const path = require('path');

// Asked before the server starts, not by letting it fail: it is started once only.
const isFree = port => new Promise(resolve => {
  const probe = net.createServer().once('error', () => resolve(false)).listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
});

/** start(port): resolves the port it listens on (0: any free one). file: where the port is kept. */
async function startOnSamePort(start, file) {
  let last = 0;
  try { last = Number(fs.readFileSync(file, 'utf8')) || 0; } catch { /* first start */ }
  // Taken by somebody else now, or reserved by the system: another one.
  const port = await start(last > 1023 && last < 65536 && await isFree(last) ? last : 0);
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, String(port)); } catch { /* next start takes another */ }
  return port;
}

module.exports = { startOnSamePort };
