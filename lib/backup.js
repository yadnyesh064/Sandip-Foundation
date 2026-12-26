// Daily database snapshots, kept next to the data (data/backups). A snapshot is a consistent copy made by
// SQLite itself (VACUUM INTO), so it is safe to take while the app is running. Uploads (photos/videos) are
// plain files in data/uploads and are not duplicated here.
const fs = require('fs');
const path = require('path');
const { db, DATA_DIR } = require('./db');

const DIR = path.join(DATA_DIR, 'backups');
const KEEP = Math.max(1, Number(process.env.SPARKS_BACKUP_KEEP) || 7);
const today = () => new Date().toISOString().slice(0, 10);

function write(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.rmSync(tmp, { force: true });
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  fs.renameSync(tmp, file);
  return file;
}

// one snapshot per day; older ones beyond KEEP are removed
function daily() {
  const file = path.join(DIR, `sparks-${today()}.db`);
  if (!fs.existsSync(file)) {
    write(file);
    const all = fs.readdirSync(DIR).filter(f => /^sparks-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    for (const f of all.slice(0, Math.max(0, all.length - KEEP))) fs.rmSync(path.join(DIR, f), { force: true });
  }
  return file;
}

// a fresh snapshot for the admin to download (written to a temp file the caller deletes)
function fresh() { return write(path.join(DIR, `download-${process.pid}-${Date.now()}.tmpdb`)); }

module.exports = { daily, fresh, DIR };
