// Story composer: photo/video, filters, text, emoji, mentions, places, drawing and music.
import { html, raw, esc, icon, iconFill, state, get, post, overlay, sheet, toast, setHTML, uploadFile, confirmBox, debounce, avatar, emit, $, $$ } from '../lib.js';
import { mediaTag, filterStyle, defaultFilter, filterIsPlain, uploadMedia, pickFiles, videoMeta, player, musicChip, registerTrack } from '../media.js';
import { mountFilterEditor } from '../filters-ui.js';
import { pickMusic } from '../music.js';
import { overlayItem } from './stories.js';

const EMOJI = '😀 😂 🥹 😍 🥰 😎 🤩 😜 🤔 😭 😴 🥳 🔥 ✨ 💫 ❤️ 💜 🧡 💛 💙 💚 🖤 💔 💘 😘 👀 🙌 👏 🤝 🙏 💪 🎉 🎶 🎸 ☕ 🍕 🍟 🍫 🎬 📚 💻 🏏 ⚽ 🌅 🌙 ☀️ 🌧️ 🌸 🐶 🐱 🦋'.split(' ');
const COLORS = ['#ffffff', '#1d1033', '#ff2d6f', '#ff9f1c', '#ffe14d', '#19c98a', '#38bdf8', '#8a3bff'];

async function posterOf(file) {
  if (!/^video\//.test(file.type)) return URL.createObjectURL(file);
  return new Promise(res => {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(file);
    v.onloadeddata = () => { v.currentTime = Math.min(.2, v.duration / 2); };
    v.onseeked = () => { const c = document.createElement('canvas'); c.width = 120; c.height = Math.round(120 * v.videoHeight / v.videoWidth) || 160; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', .6)); };
    v.onerror = () => res('');
  });
}

export async function openStoryComposer(preFile) {
  const [file] = preFile ? [preFile] : await pickFiles({ accept: 'image/*,video/*' });
  if (!file) return;
  const isVideo = /^video\//.test(file.type);
  let videoSecs = 0;
  if (isVideo) { const m = await videoMeta(file); if (m.duration > 90.5) return toast('Story videos can be up to 90 seconds.', 'error'); videoSecs = m.duration; }
  const src = URL.createObjectURL(file), thumb = await posterOf(file);
  const S = { filter: defaultFilter(), overlays: [], music: null, strokes: [], color: '#ff2d6f', brush: 8, mode: 'edit', sel: -1,
    duration: Number.isFinite(videoSecs) && videoSecs > 0 ? Math.min(90, Math.max(3, Math.round(videoSecs))) : (isVideo ? 15 : 5), durationPicked: false };

  const ov = overlay(html`
    <div class="sc">
      <div class="sc-stage" id="stage">
        <div class="mw cover" id="mw" style="${raw(filterStyle(S.filter))}">${isVideo ? raw(`<video src="${src}" autoplay muted loop playsinline></video>`) : raw(`<img src="${src}" alt="">`)}</div>
        <canvas id="draw" width="720" height="1280"></canvas>
        <div class="sc-items" id="items"></div>
        <div class="sc-music" id="mchip"></div>
        <div class="sc-trash" id="trash" hidden>${icon('trash')}</div>
      </div>
      <div class="sc-top" id="top">
        <button class="icon-btn lite" id="close" aria-label="Discard">${icon('x')}</button><span class="grow"></span>
        <button class="icon-btn lite" id="t-text" aria-label="Add text">${icon('text')}</button>
        <button class="icon-btn lite" id="t-emoji" aria-label="Add emoji">${icon('smile')}</button>
        <button class="icon-btn lite" id="t-mention" aria-label="Mention someone">@</button>
        <button class="icon-btn lite" id="t-place" aria-label="Add place">${icon('pin')}</button>
        <button class="icon-btn lite" id="t-draw" aria-label="Draw">${icon('brush')}</button>
        <button class="icon-btn lite" id="t-music" aria-label="Add music">${icon('music')}</button>
      </div>
      <div class="sc-draw-bar" id="drawbar" hidden>
        <div class="swatches">${COLORS.map(c => html`<button data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`)}</div>
        <input type="range" id="brush" min="3" max="30" value="8" aria-label="Brush size">
        <button class="icon-btn lite" id="undo" aria-label="Undo">${icon('undo')}</button>
        <button class="btn light sm" id="ddone">Done</button>
      </div>
      <div class="sc-text" id="textbar" hidden>
        <div class="sc-text-top"><div class="row" id="fonts">${['sans', 'serif', 'hand', 'mono'].map(f => html`<button class="fbtn f-${f}" data-f="${f}">Aa</button>`)}<button class="fbtn" id="tbg" aria-label="Background">${icon('check', 'sm')}</button></div><button class="btn light sm" id="tdone">Done</button></div>
        <textarea id="ttext" maxlength="160" placeholder="Type something" rows="3"></textarea>
        <div class="swatches" id="tcol">${COLORS.map(c => html`<button data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`)}</div>
      </div>
      <div class="sc-bottom" id="bottom">
        <div id="fe"></div>
        <div class="sc-len" id="clip" hidden>
          <label for="start">${icon('music', 'sm')} Song part <output id="startout"></output></label>
          <input type="range" id="start" min="0" max="0" step="1" value="0">
        </div>
        <div class="sc-len">
          <label for="len">${icon('clock', 'sm')} Length <output id="lenout">${S.duration}s</output></label>
          <input type="range" id="len" min="3" max="90" step="1" value="${S.duration}">
          <div class="sc-len-quick">${[5, 10, 15, 30, 60, 90].map(n => html`<button type="button" data-len="${n}" aria-pressed="${n === S.duration}">${n}s</button>`)}</div>
        </div>
        <div class="row"><span class="grow small faint">Visible for 24 hours</span><button class="btn primary lg" id="share">${icon('send', 'sm')} Share to story</button></div>
      </div>
      <div class="sc-progress" id="prog" hidden><div class="spinner big"></div><span id="ptxt">Uploading…</span></div>
    </div>`, { cls: 'ov-composer', dismiss: false, onClose: () => { URL.revokeObjectURL(src); player.stop(); } });

  const stage = ov.$('#stage'), items = ov.$('#items'), mw = ov.$('#mw'), cv = ov.$('#draw'), ctx = cv.getContext('2d');
  const fe = mountFilterEditor(ov.$('#fe'), { thumb: thumb, filter: S.filter, dark: true, onChange: f => { S.filter = f; mw.setAttribute('style', filterStyle(f)); } });

  // ----- length -----
  const setLen = n => {
    S.duration = n; S.durationPicked = true; ov.$('#len').value = n; ov.$('#lenout').textContent = n + 's';
    ov.$$('[data-len]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.len === n));
  };
  ov.$('#len').addEventListener('input', e => setLen(+e.target.value));
  ov.$('#len').addEventListener('change', () => lengthChosen());
  ov.$('.sc-len-quick').addEventListener('click', e => { const b = e.target.closest('[data-len]'); if (b) { setLen(+b.dataset.len); lengthChosen(); } });

  // ----- which part of the song plays -----
  const clock = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  const playClip = () => { if (S.music) player.play({ ...S.music, startAt: S.music.startAt || 0, clipLen: S.duration }); };
  const clipLabel = from => (ov.$('#startout').textContent = `${clock(from)} to ${clock(from + S.duration)}`);
  let probeSeq = 0;
  const paintClip = () => {
    const my = ++probeSeq, song = S.music;
    ov.$('#clip').hidden = true;
    if (!song) return;
    const probe = new Audio();
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => {
      if (my !== probeSeq) return;
      const max = Math.max(0, Math.floor(probe.duration - S.duration) || 0);
      const from = Math.min(song.startAt || 0, max), moved = from !== (song.startAt || 0);
      song.startAt = from;
      ov.$('#start').max = max; ov.$('#start').value = from; clipLabel(from);
      ov.$('#clip').hidden = !max; // nothing to choose when the story is longer than the song
      if (moved) playClip();
    };
    probe.src = song.previewUrl;
  };
  ov.$('#start').addEventListener('input', e => clipLabel(+e.target.value));
  ov.$('#start').addEventListener('change', e => { if (S.music) { S.music.startAt = +e.target.value; playClip(); } });
  const lengthChosen = () => { paintClip(); playClip(); };

  // ----- items -----
  const paintItems = () => {
    setHTML(items, html`${S.overlays.map((o, i) => overlayItem(o, i, { interactive: true }))}`);
    $$('.oi', items).forEach(el => el.classList.toggle('sel', +el.dataset.oi === S.sel));
  };
  const addItem = o => { const n = S.overlays.length; S.overlays.push({ x: 50 + ((n % 3) - 1) * 12, y: 38 + (n % 5) * 9, rot: 0, size: 1, ...o }); S.sel = S.overlays.length - 1; paintItems(); };
  const mchip = () => setHTML(ov.$('#mchip'), S.music ? html`${musicChip(S.music, { cls: 'on-media' })}<button class="icon-btn lite sm" id="rmmusic" aria-label="Remove music">${icon('x', 'sm')}</button>` : '');

  // drag, pinch and rotate
  const ptrs = new Map(); let target = null, base = null;
  items.addEventListener('pointerdown', e => {
    const el = e.target.closest('.oi'); if (!el) return;
    el.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    target = +el.dataset.oi; S.sel = target; $$('.oi', items).forEach(n => n.classList.toggle('sel', n === el));
    const o = S.overlays[target]; base = { o: { ...o }, pts: [...ptrs.values()].map(p => ({ ...p })) };
    ov.$('#trash').hidden = false;
  });
  items.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId) || target == null) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = stage.getBoundingClientRect(), o = S.overlays[target], pts = [...ptrs.values()];
    if (pts.length === 1) {
      const p0 = base.pts[0]; if (!p0) return;
      o.x = Math.min(100, Math.max(0, base.o.x + (pts[0].x - p0.x) / r.width * 100));
      o.y = Math.min(100, Math.max(0, base.o.y + (pts[0].y - p0.y) / r.height * 100));
    } else if (pts.length >= 2) {
      if (base.pts.length < 2) { base = { o: { ...o }, pts: pts.map(p => ({ ...p })) }; return; }
      const d0 = Math.hypot(base.pts[0].x - base.pts[1].x, base.pts[0].y - base.pts[1].y), d1 = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const a0 = Math.atan2(base.pts[1].y - base.pts[0].y, base.pts[1].x - base.pts[0].x), a1 = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      o.size = Math.min(4, Math.max(.5, base.o.size * d1 / d0)); o.rot = base.o.rot + (a1 - a0) * 180 / Math.PI;
    }
    const el = items.querySelector(`[data-oi="${target}"]`);
    el.style.left = o.x + '%'; el.style.top = o.y + '%'; el.style.setProperty('--rot', o.rot + 'deg'); el.style.setProperty('--sc', o.size);
    const tr = ov.$('#trash').getBoundingClientRect(); ov.$('#trash').classList.toggle('hot', e.clientX > tr.left - 20 && e.clientX < tr.right + 20 && e.clientY > tr.top - 20);
  });
  const endPtr = e => {
    if (!ptrs.has(e.pointerId)) return;
    const hot = ov.$('#trash').classList.contains('hot'); ptrs.delete(e.pointerId);
    if (!ptrs.size) { ov.$('#trash').hidden = true; ov.$('#trash').classList.remove('hot'); if (hot && target != null) { S.overlays.splice(target, 1); S.sel = -1; paintItems(); } target = null; }
    else base = { o: { ...S.overlays[target] }, pts: [...ptrs.values()].map(p => ({ ...p })) };
  };
  items.addEventListener('pointerup', endPtr); items.addEventListener('pointercancel', endPtr);
  items.addEventListener('wheel', e => { const el = e.target.closest('.oi'); if (!el) return; e.preventDefault(); const o = S.overlays[+el.dataset.oi]; o.size = Math.min(4, Math.max(.5, o.size * (e.deltaY < 0 ? 1.08 : .93))); el.style.setProperty('--sc', o.size); }, { passive: false });

  // ----- tools -----
  ov.$('#t-emoji').onclick = () => {
    const m = sheet(html`<div class="sheet-head"><h3 class="h2">Emoji</h3><button class="icon-btn" data-close>${icon('x')}</button></div><div class="emoji-grid">${EMOJI.map(e => html`<button data-e="${e}">${e}</button>`)}</div>`);
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-e]'); if (b) { addItem({ t: 'emoji', text: b.dataset.e, size: 1.6 }); m.close(); } });
  };
  ov.$('#t-place').onclick = () => {
    const m = sheet(html`<div class="sheet-head"><h3 class="h2">Add a place</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
      <div class="chips">${state.config.spots.map(s => html`<button class="chip" data-s="${s}">${s}</button>`)}</div>
      <form class="row" id="pf" style="margin-top:14px"><input class="field grow" id="pi" placeholder="Or type a place" maxlength="40"><button class="btn primary">Add</button></form>`);
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) { addItem({ t: 'place', text: b.dataset.s }); m.close(); } });
    m.$('#pf').onsubmit = e => { e.preventDefault(); const v = m.$('#pi').value.trim(); if (v) { addItem({ t: 'place', text: v }); m.close(); } };
  };
  ov.$('#t-mention').onclick = () => {
    const m = sheet(html`<div class="sheet-head"><h3 class="h2">Mention</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
      <label class="search-field">${icon('search', 'sm')}<input id="mi" placeholder="Search people" autocomplete="off"></label><div class="sheet-body" id="mr"></div>`);
    const run = debounce(async () => {
      const q = m.$('#mi').value.trim(); if (!q) return setHTML(m.$('#mr'), '');
      const { users } = await get('/search?q=' + encodeURIComponent(q));
      setHTML(m.$('#mr'), users.map(u => html`<button class="user-row wide" data-u="${u.username}">${avatar(u, 40)}<span class="grow left"><b>${u.username}</b><br><small class="muted">${u.name}</small></span></button>`));
    }, 250);
    m.$('#mi').addEventListener('input', run); setTimeout(() => m.$('#mi').focus(), 250);
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-u]'); if (b) { addItem({ t: 'mention', text: b.dataset.u }); m.close(); } });
  };
  ov.$('#t-music').onclick = async () => {
    const t = await pickMusic({ current: S.music, skipStart: true });
    if (t === null) return playClip(); // picker closed without a choice: keep the chosen song playing
    S.music = t ? { ...t, startAt: 0 } : null; mchip(); paintClip(); if (S.music) playClip(); else player.stop();
  };
  ov.$('#mchip').addEventListener('click', e => { if (e.target.closest('#rmmusic')) { S.music = null; player.stop(); mchip(); paintClip(); } });

  // text editor
  let tf = 'sans', tc = '#ffffff', tbg = false, editing = -1;
  const tb = ov.$('#textbar'), ta = ov.$('#ttext');
  const styleText = () => { ta.className = 'f-' + tf; ta.style.color = tc; ta.style.background = tbg ? (tc === '#1d1033' ? '#ffffff' : '#00000099') : 'transparent'; $$('#fonts .fbtn[data-f]', tb).forEach(b => b.classList.toggle('on', b.dataset.f === tf)); };
  ov.$('#t-text').onclick = () => { editing = -1; ta.value = ''; tb.hidden = false; styleText(); setTimeout(() => ta.focus(), 50); };
  items.addEventListener('dblclick', e => { const el = e.target.closest('.oi.text'); if (!el) return; editing = +el.dataset.oi; const o = S.overlays[editing]; ta.value = o.text; tf = o.font; tc = o.color; tbg = !!o.bg; tb.hidden = false; styleText(); ta.focus(); });
  tb.addEventListener('click', e => {
    const f = e.target.closest('[data-f]'), c = e.target.closest('[data-c]');
    if (f) tf = f.dataset.f; if (c) tc = c.dataset.c; if (e.target.closest('#tbg')) tbg = !tbg;
    if (f || c || e.target.closest('#tbg')) styleText();
    if (e.target.closest('#tdone')) {
      const text = ta.value.trim(); tb.hidden = true;
      if (text) { const bg = tbg ? (tc === '#1d1033' ? '#ffffff' : '#000000') : null; if (editing >= 0) Object.assign(S.overlays[editing], { text, font: tf, color: tc, bg }); else addItem({ t: 'text', text, font: tf, color: tc, bg, size: 1 }); paintItems(); }
    }
  });

  // drawing
  const drawBar = ov.$('#drawbar'); let drawing = false;
  const redraw = () => { ctx.clearRect(0, 0, 720, 1280); for (const s of S.strokes) { ctx.strokeStyle = s.c; ctx.lineWidth = s.w; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); s.p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (s.p.length === 1) ctx.lineTo(s.p[0][0] + .1, s.p[0][1]); ctx.stroke(); } };
  const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 720, (e.clientY - r.top) / r.height * 1280]; };
  ov.$('#t-draw').onclick = () => { S.mode = 'draw'; cv.classList.add('on'); drawBar.hidden = false; ov.$('#top').hidden = ov.$('#bottom').hidden = true; };
  ov.$('#ddone').onclick = () => { S.mode = 'edit'; cv.classList.remove('on'); drawBar.hidden = true; ov.$('#top').hidden = ov.$('#bottom').hidden = false; };
  ov.$('#undo').onclick = () => { S.strokes.pop(); redraw(); };
  ov.$('#brush').oninput = e => (S.brush = +e.target.value);
  drawBar.addEventListener('click', e => { const c = e.target.closest('[data-c]'); if (c) S.color = c.dataset.c; });
  cv.addEventListener('pointerdown', e => { if (S.mode !== 'draw') return; cv.setPointerCapture(e.pointerId); drawing = true; S.strokes.push({ c: S.color, w: S.brush * 1.6, p: [pt(e)] }); redraw(); });
  cv.addEventListener('pointermove', e => { if (!drawing) return; S.strokes.at(-1).p.push(pt(e)); redraw(); });
  cv.addEventListener('pointerup', () => (drawing = false)); cv.addEventListener('pointercancel', () => (drawing = false));

  // close + share
  const dirty = () => S.durationPicked || S.overlays.length || S.strokes.length || S.music || !filterIsPlain(S.filter);
  ov.$('#close').onclick = async () => { if (!dirty() || await confirmBox({ title: 'Discard this story?', text: 'Your edits will be lost.', ok: 'Discard', danger: true })) ov.close(); };
  ov.$('#share').onclick = async () => {
    const prog = ov.$('#prog'), txt = ov.$('#ptxt'); prog.hidden = false;
    try {
      const media = await uploadMedia(file, p => (txt.textContent = `Uploading ${Math.round(p * 100)}%`));
      let drawing = null;
      if (S.strokes.length) { txt.textContent = 'Saving drawing…'; const blob = await new Promise(r => cv.toBlob(r, 'image/png')); drawing = (await uploadFile(blob)).url; }
      txt.textContent = 'Sharing…';
      await post('/stories', { url: media.url, filter: S.filter, overlays: S.overlays, drawing, music: S.music, duration: S.duration });
      ov.close(); toast('Shared to your story'); emit('stories-changed');
    } catch (e) { prog.hidden = true; toast(e.message, 'error'); }
  };
  paintItems(); mchip();
}
