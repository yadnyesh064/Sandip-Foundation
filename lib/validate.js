// Input validators for media references, filters, overlays and music metadata.
const { clean, fail, jparse } = require('./core');

const num = (v, min, max, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d; };

function mediaUrl(u, { required = true } = {}) {
  if (!u && !required) return null;
  if (typeof u !== 'string' || !/^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp|gif|mp4|webm|mp3|m4a|ogg|wav)$/.test(u)) fail(400, 'Invalid media reference.');
  return u;
}

// a GIF in chat: one that was uploaded, or one picked from the GIF search (Giphy hosts only)
function gifUrl(u) {
  if (typeof u === 'string' && u.startsWith('/uploads/')) {
    if (!/\.gif$/.test(u)) fail(400, 'That is not a GIF.');
    return mediaUrl(u);
  }
  let x; try { x = new URL(u); } catch { fail(400, 'Invalid GIF.'); }
  if (x.protocol !== 'https:' || !/^(media\d*|i)\.giphy\.com$/.test(x.hostname) || u.length > 400) fail(400, 'Invalid GIF.');
  return x.href;
}

function filter(f) {
  if (!f || typeof f !== 'object') return null;
  const preset = /^[a-z0-9_-]{1,24}$/.test(f.preset || '') ? f.preset : 'normal';
  const out = { preset, b: num(f.b, 50, 150, 100), c: num(f.c, 50, 150, 100), s: num(f.s, 0, 200, 100), w: num(f.w, -50, 50, 0), f: num(f.f, 0, 100, 0), v: num(f.v, 0, 100, 0) };
  const plain = preset === 'normal' && out.b === 100 && out.c === 100 && out.s === 100 && !out.w && !out.f && !out.v;
  return plain ? null : out;
}

const ITUNES_HOST = /(^|\.)(apple\.com|mzstatic\.com|dzcdn\.net|deezer\.com)$/; // iTunes and Deezer preview/artwork hosts
function music(m) {
  if (!m || typeof m !== 'object') return null;
  const title = clean(m.title, 120), artist = clean(m.artist, 120);
  if (!title) return null;
  const out = { title, artist, source: m.source === 'upload' ? 'upload' : 'itunes', startAt: num(m.startAt, 0, 600, 0) };
  if (out.source === 'upload') {
    out.previewUrl = mediaUrl(m.previewUrl);
    if (!/\.(mp3|m4a|ogg|wav)$/.test(out.previewUrl)) fail(400, 'Invalid audio file.');
  } else {
    let u; try { u = new URL(m.previewUrl); } catch { fail(400, 'Invalid track.'); }
    if (u.protocol !== 'https:' || !ITUNES_HOST.test(u.hostname)) fail(400, 'Invalid track.');
    out.previewUrl = u.href;
    out.id = clean(m.id, 40);
    if (m.artwork) { try { const a = new URL(m.artwork); if (a.protocol === 'https:' && ITUNES_HOST.test(a.hostname)) out.artwork = a.href; } catch {} }
    if (m.link) { try { const a = new URL(m.link); if (a.protocol === 'https:' && ITUNES_HOST.test(a.hostname)) out.link = a.href; } catch {} }
  }
  return out;
}

const COLORS = /^#[0-9a-fA-F]{6}$/;
function overlays(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).map(o => {
    if (!o || typeof o !== 'object') return null;
    const base = { x: num(o.x, 0, 100, 50), y: num(o.y, 0, 100, 50), rot: num(o.rot, -180, 180, 0), size: num(o.size, 0.5, 4, 1) };
    if (o.t === 'text') {
      const text = clean(o.text, 160); if (!text) return null;
      return { t: 'text', ...base, text, color: COLORS.test(o.color) ? o.color : '#ffffff', bg: COLORS.test(o.bg) ? o.bg : null, font: ['sans', 'serif', 'hand', 'mono'].includes(o.font) ? o.font : 'sans' };
    }
    if (o.t === 'emoji') { const text = clean(o.text, 12); return text ? { t: 'emoji', ...base, text } : null; }
    if (o.t === 'mention') { const text = clean(o.text, 30).replace(/[^a-zA-Z0-9._]/g, ''); return text ? { t: 'mention', ...base, text } : null; }
    if (o.t === 'place') { const text = clean(o.text, 40); return text ? { t: 'place', ...base, text } : null; }
    return null;
  }).filter(Boolean);
}

function username(u) {
  u = String(u || '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9._]{1,22}[a-z0-9]$/.test(u) || /\.\./.test(u)) fail(400, 'Usernames are 3-24 characters: letters, numbers, dots and underscores.');
  return u;
}

function tagsFrom(text) {
  const set = new Set();
  for (const m of String(text || '').matchAll(/#([\p{L}\p{N}_]{2,30})/gu)) set.add(m[1].toLowerCase());
  return [...set].slice(0, 15);
}

module.exports = { num, mediaUrl, gifUrl, filter, music, overlays, username, tagsFrom, jparse };
