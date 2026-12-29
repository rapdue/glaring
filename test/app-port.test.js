const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');

// The real server, started the way the desktop app does it, in its own process.
function run(data, file, busy) {
  const code = `
    const net = require('net');
    const { startOnSamePort } = require(${JSON.stringify(path.join(root, 'electron', 'app-port.js'))});
    const glaring = require(${JSON.stringify(path.join(root, 'server.js'))});
    const go = async () => {
      if (${busy}) await new Promise(r => net.createServer().listen(${busy}, '127.0.0.1', r));
      const port = await startOnSamePort(p => glaring.start(p, '127.0.0.1', { token: 't', id: 'app-port-test', app: true }), ${JSON.stringify(file)});
      console.log('PORT ' + port);
      process.exit(0);
    };
    go().catch(e => { console.error(e); process.exit(1); });`;
  const out = execFileSync(process.execPath, ['-e', code], { env: { ...process.env, GLARING_DATA: data }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000 });
  return Number(/^PORT (\d+)$/m.exec(out)[1]);
}

test('the desktop app gets the same port again, or another one when it is taken', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'glaring-port-'));
  const file = path.join(data, 'profile', 'app-port');
  try {
    const first = run(data, file, 0);
    assert.equal(run(data, file, 0), first);
    const other = run(data, file, first);
    assert.notEqual(other, first);
    assert.equal(fs.readFileSync(file, 'utf8'), String(other));
  } finally { fs.rmSync(data, { recursive: true, force: true }); }
});
