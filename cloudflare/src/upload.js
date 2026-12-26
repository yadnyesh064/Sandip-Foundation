const express = require('express');
const crypto = require('crypto');
const files = require('../lib/files');
const C = require('../lib/core');

const r = express.Router();

// Identify the real file type from the first bytes, never trust the client's header.
function sniff(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', kind: 'image', mime: 'image/jpeg' };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', kind: 'image', mime: 'image/png' };
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return { ext: 'webp', kind: 'image', mime: 'image/webp' };
  if (b.subarray(0, 3).toString() === 'GIF') return { ext: 'gif', kind: 'image', mime: 'image/gif' };
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WAVE') return { ext: 'wav', kind: 'audio', mime: 'audio/wav' };
  if (b.subarray(0, 4).toString() === 'OggS') return { ext: 'ogg', kind: 'audio', mime: 'audio/ogg' };
  if (b.subarray(0, 3).toString() === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { ext: 'mp3', kind: 'audio', mime: 'audio/mpeg' };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: 'webm', kind: 'video', mime: 'video/webm' };
  if (b.subarray(4, 8).toString() === 'ftyp') {
    const brand = b.subarray(8, 12).toString();
    if (brand.startsWith('M4A') || brand === 'M4B ') return { ext: 'm4a', kind: 'audio', mime: 'audio/mp4' };
    return { ext: 'mp4', kind: 'video', mime: 'video/mp4' };
  }
  return null;
}
const MB = 1048576;
const LIMITS = { image: 10 * MB, video: 30 * MB, audio: 10 * MB };

r.post('/upload', C.requireAuth, express.raw({ limit: 31 * MB }), C.wrap((req, res) => {
  C.rateLimit('upload:' + req.user.id, 120, 3600000);
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) C.fail(400, 'No file received.');
  const t = sniff(buf);
  if (!t) C.fail(415, 'This file type is not supported. Use JPG, PNG, WebP, GIF, MP4, WebM, MP3, M4A, OGG or WAV.');
  if (buf.length > LIMITS[t.kind]) C.fail(413, `That ${t.kind} is too large (max ${LIMITS[t.kind] / MB} MB).`);
  const name = crypto.randomBytes(16).toString('hex') + '.' + t.ext;
  files.save(name, t.mime, buf);
  res.json({ url: '/uploads/' + name, type: t.kind });
}));

module.exports = r;
