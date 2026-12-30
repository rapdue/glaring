// Upload from the browser into a folder of this computer (the file view). A file comes in parts, one
// request each: a proxy or tunnel in front limits the size and the duration of a single request.
const fs = require('fs');
const path = require('path');

const WIN = process.platform === 'win32';

// "a.txt", then "a (2).txt": an upload never overwrites.
function freePath(dir, name) {
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  let p = path.join(dir, name);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

// q: dir, name, id (names the upload), offset (bytes already sent), last ('1' on the last part).
// `body` is the request. -> {size} or, after the last part, {size, path}
async function upload(q, body) {
  const name = String(q.name || ''), id = String(q.id || ''), offset = Number(q.offset);
  if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name) || (WIN && /[<>:"|?*]/.test(name))) throw new Error('Not a file name: ' + name);
  if (!/^[a-z0-9]{8,32}$/i.test(id) || !Number.isSafeInteger(offset) || offset < 0) throw new Error('Not an upload');
  if (!q.dir) throw new Error('Folder missing');
  const dir = path.resolve(String(q.dir));
  const part = path.join(dir, `.upload-${id}.part`);
  const have = offset ? fs.statSync(part).size : 0;
  if (have !== offset) throw new Error('A part of the upload is missing');
  try {
    const out = fs.createWriteStream(part, { flags: offset ? 'a' : 'wx' });
    await require('stream/promises').pipeline(body, out);
    const size = fs.statSync(part).size;
    if (q.last !== '1') return { size };
    const target = freePath(dir, name);
    fs.renameSync(part, target);
    return { size, path: target };
  } catch (e) {
    fs.rmSync(part, { force: true }); // nothing half stays behind
    throw e;
  }
}

module.exports = { upload };
