// Uploaded photos, audio and video live in SQLite as 1 MB chunks (a single SQLite value is limited to 2 MB).
const { q } = require('./db');
const CH = 1024 * 1024;
const ab = (buf, o, len) => buf.buffer.slice(buf.byteOffset + o, buf.byteOffset + o + len);

function save(name, type, buf) {
  q.tx(() => {
    q.run('INSERT INTO files (name, type, size, created_at) VALUES (?,?,?,?)', name, type, buf.length, Date.now());
    for (let i = 0, o = 0; o < buf.length; i++, o += CH) q.run('INSERT INTO file_chunks (name, idx, data) VALUES (?,?,?)', name, i, ab(buf, o, Math.min(CH, buf.length - o)));
  });
}
const meta = name => q.get('SELECT name, type, size FROM files WHERE name=?', name);
// bytes [start, end] inclusive
function read(name, start, end) {
  const out = new Uint8Array(end - start + 1);
  const first = Math.floor(start / CH), last = Math.floor(end / CH);
  for (const row of q.all('SELECT idx, data FROM file_chunks WHERE name=? AND idx BETWEEN ? AND ? ORDER BY idx', name, first, last)) {
    const d = new Uint8Array(row.data), base = row.idx * CH;
    const from = Math.max(start, base), to = Math.min(end, base + d.length - 1);
    out.set(d.subarray(from - base, to - base + 1), from - start);
  }
  return out;
}
function remove(url) {
  const name = String(url || '').split('/').pop();
  if (!/^[a-f0-9]{32}\.\w+$/.test(name)) return;
  q.run('DELETE FROM file_chunks WHERE name=?', name);
  q.run('DELETE FROM files WHERE name=?', name);
}
module.exports = { save, meta, read, remove };
