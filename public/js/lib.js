// Shared building blocks: safe templates, icons, API client, overlays, toasts, tiny event bus.

// ---------- safe HTML templates ----------
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Safe(s);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
const val = v => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(val).join('') : v == null || v === false ? '' : esc(v));
export const html = (strings, ...vals) => new Safe(strings.reduce((out, s, i) => out + s + (i < vals.length ? val(vals[i]) : ''), ''));
export const setHTML = (el, safe) => { if (Array.isArray(safe)) safe = html`${safe}`; el.innerHTML = safe instanceof Safe ? safe.s : esc(safe); };

// ---------- icons (24px grid, drawn as outlines) ----------
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
  comment: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>',
  send: '<path d="m22 2-11 11"/><path d="M22 2 15 22l-4-9-9-4z"/>',
  bookmark: '<path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  more: '<circle cx="12" cy="12" r="1.2"/><circle cx="5" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  video: '<path d="m23 7-7 5 7 5z"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
  text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
  smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  note: '<path d="M5 3h14v12l-5 6H5z"/><path d="M14 21v-6h5"/>',
  spark: '<path d="M12 2c.6 4.8 2.7 7.9 8 10-5.3 2.1-7.4 5.2-8 10-.6-4.8-2.7-7.9-8-10 5.3-2.1 7.4-5.2 8-10z"/>',
  pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  play: '<path d="M6 4l14 8-14 8z"/>',
  pause: '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  mute: '<path d="M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  brush: '<path d="M12 19l7-7 3 3-7 7zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18zM2 2l7.6 7.6"/><circle cx="11" cy="11" r="2"/>',
  undo: '<path d="M3 7v6h6"/><path d="M3 13a9 9 0 1 0 3-6.7L3 9"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  compass: '<circle cx="12" cy="12" r="10"/><path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3z"/>',
  mask: '<path d="M2 8c0-2 2-3 4-3 3 0 4 1 6 1s3-1 6-1c2 0 4 1 4 3 0 6-3 10-7 10-2 0-2-1-3-1s-1 1-3 1c-4 0-7-4-7-10z"/><path d="M8 10h.01M16 10h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2.2"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
  rotate: '<path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>',
  wand: '<path d="m15 4 5 5L8 21l-5-5zM14 7l3 3M5 3v4M3 5h4M19 15v4M17 17h4"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
};
export const icon = (name, cls = '') => raw(`<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`);
export const iconFill = (name, cls = '') => icon(name, 'fill ' + cls);

// ---------- event bus & state ----------
export const state = { me: null, config: null, unread: 0, unreadChats: 0, online: new Set() };
const bus = new EventTarget();
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
export const on = (name, fn) => { const h = e => fn(e.detail); bus.addEventListener(name, h); return () => bus.removeEventListener(name, h); };

// ---------- API ----------
export class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
export async function api(method, url, body) {
  let res;
  try {
    res = await fetch('/api' + url, {
      method, credentials: 'same-origin',
      headers: { 'x-sparks': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch { throw new ApiError('You appear to be offline. Check your connection and try again.', 0); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.me) emit('unauthorized');
    throw new ApiError(data.error || 'Something went wrong. Please try again.', res.status);
  }
  return data;
}
export const get = u => api('GET', u), post = (u, b = {}) => api('POST', u, b), patch = (u, b) => api('PATCH', u, b), del = (u, b) => api('DELETE', u, b);

export function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.setRequestHeader('x-sparks', '1');
    xhr.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let d = {}; try { d = JSON.parse(xhr.responseText); } catch {}
      xhr.status === 200 ? resolve(d) : reject(new ApiError(d.error || 'Upload failed.', xhr.status));
    };
    xhr.onerror = () => reject(new ApiError('Upload failed. Check your connection.', 0));
    xhr.send(file);
  });
}

// ---------- time ----------
export function timeAgo(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 45) return 'now';
  if (s < 3600) return Math.round(s / 60) + 'm';
  if (s < 86400) return Math.round(s / 3600) + 'h';
  if (s < 7 * 86400) return Math.round(s / 86400) + 'd';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
export const ago = ts => { const t = timeAgo(ts); return t === 'now' ? 'Just now' : /^\d+[mhd]$/.test(t) ? t + ' ago' : t; };
export const clock = ts => new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
export function dayLabel(ts) {
  const d = new Date(ts), t = new Date();
  const days = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
}
export function lastSeen(u) {
  if (u.online) return 'Active now';
  if (!u.lastSeen) return '';
  const a = timeAgo(u.lastSeen);
  return a === 'now' ? 'Active now' : `Active ${a} ago`;
}
export const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const compact = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n));

// ---------- avatars ----------
const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
export function avatar(u, size = 40, { ring = false, tag = 'span', attrs = '' } = {}) {
  if (!u) return raw('');
  const inner = u.avatar
    ? `<img src="${esc(u.avatar)}" alt="" loading="lazy" draggable="false">`
    : `<b style="background:hsl(${hue(u.username || u.name)} 55% 42%)">${esc((u.name || '?').trim()[0]?.toUpperCase() || '?')}</b>`;
  const showRing = ring && (u.hasStory || u.unseen || u.unseenStory);
  const state = showRing ? (u.unseenStory || u.unseen ? 'ring' : 'ring seen') : '';
  const storyAttr = showRing ? `data-act="open-story" data-user="${esc(u.username)}" role="button" aria-label="View ${esc(u.name)}'s story"` : '';
  return raw(`<${tag} class="av ${state}" style="--s:${size}px" ${storyAttr} ${attrs}><i>${inner}</i></${tag}>`);
}

// ---------- action delegation ----------
// Any element with data-act="name" calls the registered handler(el, event).
const actions = Object.create(null);
export const act = map => Object.assign(actions, map);
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  if (el.tagName === 'A' && !el.dataset.act.startsWith('nav')) e.preventDefault();
  Promise.resolve(fn(el, e)).catch(err => { if (!(err?.silent)) toast(err.message || 'Something went wrong.', 'error'); });
});

// ---------- toasts ----------
export function toast(msg, kind = 'info') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, kind === 'error' ? 4500 : 2600);
}

// ---------- overlays (sheets, dialogs, full-screen layers) with back-button support ----------
const stack = [];
let ignorePops = 0;
export function overlay(content, { cls = '', dismiss = true, onClose } = {}) {
  const el = document.createElement('div');
  el.className = 'ov ' + cls;
  setHTML(el, content);
  const ctl = { el, closed: false, close(fromPop) {
    if (ctl.closed) return; ctl.closed = true;
    const i = stack.indexOf(ctl); if (i >= 0) stack.splice(i, 1);
    el.classList.add('closing');
    setTimeout(() => el.remove(), 180);
    if (!stack.length) document.body.classList.remove('noscroll');
    if (!fromPop) { ignorePops++; history.back(); }
    onClose?.();
  }, $: s => el.querySelector(s), $$: s => [...el.querySelectorAll(s)] };
  el.addEventListener('click', e => {
    if (dismiss && e.target === el) ctl.close();
    const c = e.target.closest('[data-close]'); if (c && el.contains(c)) ctl.close();
  });
  document.getElementById('overlays').appendChild(el);
  document.body.classList.add('noscroll');
  history.pushState({ ov: stack.length + 1 }, '');
  stack.push(ctl); ctl.dismiss = dismiss;
  return ctl;
}
window.addEventListener('popstate', () => {
  if (ignorePops > 0) { ignorePops--; return; }
  const top = stack[stack.length - 1];
  if (top) top.close(true);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { const top = stack[stack.length - 1]; if (top && top.dismiss) top.close(); }
});
export const closeAllOverlays = () => { [...stack].reverse().forEach(o => o.close()); };
export const topOverlay = () => stack[stack.length - 1];

export const sheet = (content, opts = {}) => overlay(html`<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${content}</div>`, { cls: 'ov-sheet', ...opts });
export const modal = (content, opts = {}) => overlay(html`<div class="dialog" role="dialog" aria-modal="true">${content}</div>`, { cls: 'ov-dialog', ...opts });

export function confirmBox({ title, text = '', ok = 'Confirm', danger = false, cancel = 'Cancel' }) {
  return new Promise(resolve => {
    let answer = false;
    const m = modal(html`<h3 class="h2">${title}</h3>${text ? html`<p class="muted" style="margin-top:8px">${text}</p>` : ''}
      <div class="row end" style="margin-top:20px"><button class="btn ghost" data-close>${cancel}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${ok}</button></div>`,
      { onClose: () => resolve(answer) });
    m.$('[data-yes]').onclick = () => { answer = true; m.close(); };
    m.$('[data-yes]').focus();
  });
}

// action sheet: items = [{label, icon, danger, run}]
export function menu(items, title = '') {
  const m = sheet(html`${title ? html`<div class="sheet-title">${title}</div>` : ''}<div class="menu">${items.filter(Boolean).map((it, i) =>
    html`<button class="menu-item ${it.danger ? 'danger' : ''}" data-i="${i}">${it.icon ? icon(it.icon) : ''}<span>${it.label}</span></button>`)}</div>
    <button class="btn ghost block" data-close style="margin-top:6px">Cancel</button>`);
  const list = items.filter(Boolean);
  m.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    m.close();
    try { await list[+b.dataset.i].run(); } catch (err) { if (!err?.silent) toast(err.message, 'error'); }
  });
  return m;
}

export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// link-ify #tags and @mentions inside user text (text is escaped first)
export function richText(text) {
  const safe = esc(text);
  return raw(safe
    .replace(/#([\p{L}\p{N}_]{2,30})/gu, '<a class="tag" href="#/tag/$1">#$1</a>')
    .replace(/(^|[^\w@])@([a-z0-9._]{3,24})/gi, '$1<a class="tag" href="#/u/$2">@$2</a>')
    .replace(/\n/g, '<br>'));
}
