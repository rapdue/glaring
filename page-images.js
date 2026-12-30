// Pictures of this machine in a page of show_page: <img src="C:\…\shot.png"> is put into the page as a
// data: URL, as the page can load nothing itself. Only pictures, told by their first bytes, not by
// their name: no other file gets into a page this way. No network shares: opening one sends the
// Windows login to whoever serves it.
const crypto = require('crypto');
const fs = require('fs');
const { fileURLToPath } = require('url');

const MAX_FILE = 5e6, MAX_ALL = 50e6; // bytes
const TYPES = [
  ['image/png', b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['image/jpeg', b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', b => /^GIF8[79]a/.test(b.toString('latin1', 0, 6))],
  ['image/webp', b => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
];
// An <img> and its src, quoted.
const IMG = /(<img\b[^>]*?\ssrc\s*=\s*)(["'])(.*?)\2/gi;
const LOCAL = /^(file:|[a-z]:[\\/]|[\\/])/i;

/** The page's HTML with its local pictures inside. Throws with the reason for one that cannot be. */
function embedImages(html) {
  let all = 0;
  const done = new Map();
  const dataUrl = src => {
    const file = /^file:/i.test(src) ? fileURLToPath(src) : src;
    if (/^[\\/]{2}/.test(file)) throw new Error('not from a network share');
    const stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error('not a file');
    if (stat.size > MAX_FILE) throw new Error(`larger than ${MAX_FILE / 1e6} MB`);
    const bytes = fs.readFileSync(file);
    const type = TYPES.find(([, is]) => is(bytes))?.[0];
    if (!type) throw new Error('not a PNG, JPEG, GIF or WebP picture');
    return `data:${type};base64,${bytes.toString('base64')}`;
  };
  return html.replace(IMG, (all_, before, quote, src) => {
    if (!LOCAL.test(src)) return all_;
    let url = done.get(src);
    try { url ||= dataUrl(src); } catch (e) { throw new Error(`Picture ${src}: ${e.message}`); }
    done.set(src, url);
    // Every use counts: each puts the picture into the page again.
    if ((all += url.length * 3 / 4) > MAX_ALL) throw new Error(`The pictures of the page are larger than ${MAX_ALL / 1e6} MB together.`);
    return before + quote + url + quote;
  });
}

// The pictures inside a page, and the short name each has when the page is read back (read_page).
const DATA = /data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]{200,}/g;
const SHORT = /glaring-image:[0-9a-f]{16}/g;
const shortName = url => 'glaring-image:' + crypto.createHash('sha256').update(url).digest('hex').slice(0, 16);

/** The page's HTML with a short name in place of each picture: as data: URLs they are too long to read. */
const shortenImages = html => html.replace(DATA, shortName);

/** The short names back as the pictures of these pages. Throws for one none of them has. */
function restoreImages(html, pages) {
  if (!html.match(SHORT)) return html;
  const known = new Map(pages.flatMap(page => page.match(DATA) || []).map(url => [shortName(url), url]));
  let all = 0;
  return html.replace(SHORT, name => {
    const url = known.get(name);
    if (!url) throw new Error(`Picture ${name}: no saved page has it. Write the file's path instead.`);
    if ((all += url.length * 3 / 4) > MAX_ALL) throw new Error(`The pictures of the page are larger than ${MAX_ALL / 1e6} MB together.`);
    return url;
  });
}

module.exports = { embedImages, shortenImages, restoreImages };
