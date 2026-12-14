const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../lib/db');
const C = require('../lib/core');

const r = express.Router();
const UPLOADS = path.join(DATA_DIR, 'uploads');

// Identify real file type from the first bytes, never trust the client's header.
function sniff(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', kind: 'image' };
  if (b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', kind: 'image' };
  if (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return { ext: 'webp', kind: 'image' };
  if (b.slice(0, 3).toString() === 'GIF') return { ext: 'gif', kind: 'image' };
  if (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WAVE') return { ext: 'wav', kind: 'audio' };
  if (b.slice(0, 4).toString() === 'OggS') return { ext: 'ogg', kind: 'audio' };
  if (b.slice(0, 3).toString() === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { ext: 'mp3', kind: 'audio' };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: 'webm', kind: 'video' };
  if (b.slice(4, 8).toString() === 'ftyp') {
    const brand = b.slice(8, 12).toString();
    if (brand.startsWith('M4A') || brand === 'M4B ') return { ext: 'm4a', kind: 'audio' };
    return { ext: 'mp4', kind: 'video' };
  }
  return null;
}

const LIMITS = { image: 12 * 1024 * 1024, video: 80 * 1024 * 1024, audio: 15 * 1024 * 1024 };

r.post('/upload', C.requireAuth, express.raw({ type: () => true, limit: '80mb' }), C.wrap((req, res) => {
  C.rateLimit('upload:' + req.user.id, 120, 3600000);
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) C.fail(400, 'No file received.');
  const t = sniff(buf);
  if (!t) C.fail(415, 'This file type is not supported. Use JPG, PNG, WebP, GIF, MP4, WebM, MP3, M4A, OGG or WAV.');
  if (buf.length > LIMITS[t.kind]) C.fail(413, `That ${t.kind} is too large (max ${LIMITS[t.kind] / 1048576} MB).`);
  const name = crypto.randomBytes(16).toString('hex') + '.' + t.ext;
  fs.writeFileSync(path.join(UPLOADS, name), buf);
  res.json({ url: '/uploads/' + name, type: t.kind });
}));

module.exports = r;
