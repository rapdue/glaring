const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('the image has every file the server loads', () => {
  const needed = new Set(['server.js']);
  for (const file of needed)
    for (const [, name] of read(file).matchAll(/require\('\.\/([\w-]+)(?:\.js)?'\)/g))
      needed.add(name + '.js'); // a Set also visits what is added while it is read
  const copied = [...read('Dockerfile').matchAll(/^COPY (?!--)(.+) \.\/$/gm)].flatMap(m => m[1].split(/\s+/));
  const missing = [...needed].filter(file => !copied.includes(file) && !copied.includes('*.js'));
  assert.deepEqual(missing, []);
});
