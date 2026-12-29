const test = require('node:test');
const assert = require('node:assert/strict');
const { hostAllowed, originAllowed, parseHosts, fromOtherPort } = require('../hosts');

test('loopback names are allowed, with or without port', () => {
  for (const h of ['localhost', 'localhost:4455', '127.0.0.1:4455', '[::1]:4455', 'app.localhost:80', 'LOCALHOST'])
    assert.equal(hostAllowed(h), true, h);
});

test('other names are refused (DNS rebinding), unless listed', () => {
  for (const h of ['evil.example', 'evil.example:4455', '127.0.0.1.evil.example', 'localhost.evil.example', '', undefined])
    assert.equal(hostAllowed(h), false, String(h));
  const extra = parseHosts('glaring.home.arpa, .lan');
  assert.equal(hostAllowed('glaring.home.arpa', extra), true);
  assert.equal(hostAllowed('box.lan:4455', extra), true, 'leading dot: any subdomain');
  assert.equal(hostAllowed('lan', extra), false);
  assert.equal(hostAllowed('evil.example', extra), false);
});

test('origins follow the same rule; no origin (not a browser) is allowed', () => {
  assert.equal(originAllowed(undefined), true);
  assert.equal(originAllowed('http://localhost:4455'), true);
  assert.equal(originAllowed('https://glaring.home.arpa', parseHosts('glaring.home.arpa')), true);
  assert.equal(originAllowed('https://evil.example'), false);
  assert.equal(originAllowed('null'), false);
});

test('a page on another port of this machine is told apart', () => {
  assert.equal(fromOtherPort('http://localhost:4455', 'localhost:4455'), false);
  assert.equal(fromOtherPort(undefined, 'localhost:4455'), false);
  assert.equal(fromOtherPort('http://127.0.0.1:5000', '127.0.0.1:4455'), true);
  assert.equal(fromOtherPort('http://localhost:80', 'localhost'), false);
  // Names from GLARING_HOSTS may sit behind a proxy that changes the port.
  assert.equal(fromOtherPort('https://glaring.lan', 'glaring.lan:4455'), false);
  assert.equal(fromOtherPort('null', 'localhost:4455'), true);
});
