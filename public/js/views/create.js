// Create menu and the post composer (multi-photo/video, per-item filters, music, place, caption).
import { html, raw, esc, icon, state, post, overlay, sheet, toast, setHTML, confirmBox, emit, $, $$ } from '../lib.js';
import { mediaTag, filterStyle, defaultFilter, filterIsPlain, uploadMedia, pickFiles, videoMeta, player, musicChip } from '../media.js';
import { mountFilterEditor } from '../filters-ui.js';
import { pickMusic } from '../music.js';
import { openStoryComposer } from './storycomposer.js';

export function openCreateMenu() {
  const m = sheet(html`<div class="sheet-title">Create</div>
    <div class="menu big">
      <button class="menu-item" id="cp"><span class="ci">${icon('grid')}</span><span><b>Post</b><small>Photos or videos with music and filters</small></span></button>
      <button class="menu-item" id="cs"><span class="ci">${icon('spark')}</span><span><b>Story</b><small>Disappears after 24 hours</small></span></button>
    </div>`);
  m.$('#cp').onclick = () => { m.close(); setTimeout(() => openPostComposer(), 200); };
  m.$('#cs').onclick = () => { m.close(); setTimeout(() => openStoryComposer(), 200); };
}

async function thumbOf(file) {
  if (!/^video\//.test(file.type)) return URL.createObjectURL(file);
  return new Promise(res => {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(file);
    v.onloadeddata = () => { v.currentTime = Math.min(.2, v.duration / 2); };
    v.onseeked = () => { const c = document.createElement('canvas'); c.width = 160; c.height = Math.round(160 * v.videoHeight / v.videoWidth) || 160; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', .6)); };
    v.onerror = () => res('');
  });
}

export async function openPostComposer(initial = []) {
  const files = initial.length ? initial : await pickFiles({ accept: 'image/*,video/*', multiple: true });
  if (!files.length) return;
  const items = [];
  const addFiles = async list => {
    for (const f of list) {
      if (items.length >= 10) { toast('You can add up to 10 items.'); break; }
      const isVideo = /^video\//.test(f.type);
      if (!isVideo && !/^image\//.test(f.type)) { toast(`${f.name} is not a photo or video.`, 'error'); continue; }
      if (isVideo && (await videoMeta(f)).duration > 90) { toast('Videos can be up to 90 seconds.', 'error'); continue; }
      items.push({ file: f, isVideo, src: URL.createObjectURL(f), thumb: await thumbOf(f), filter: defaultFilter() });
    }
  };
  await addFiles(files);
  if (!items.length) return;
  let cur = 0, step = 1, music = null, location = '', caption = '', commentsOff = false, fe = null;

  const ov = overlay(html`<div class="pc" id="pc"></div>`, { cls: 'ov-composer light', dismiss: false, onClose: () => { player.stop(); items.forEach(i => URL.revokeObjectURL(i.src)); } });
  const root = ov.$('#pc');

  const dirty = () => caption || music || location || items.some(i => !filterIsPlain(i.filter)) || items.length > files.length;
  const leave = async () => { if (!dirty() || await confirmBox({ title: 'Discard this post?', text: 'Your edits will be lost.', ok: 'Discard', danger: true })) ov.close(); };

  function drawEdit() {
    const it = items[cur];
    setHTML(root, html`
      <header class="pc-head"><button class="icon-btn" id="x" aria-label="Close">${icon('x')}</button><h2 class="h3 grow center">New post</h2><button class="btn primary sm" id="next">Next</button></header>
      <div class="pc-body edit">
        <div class="pc-preview">
          <div class="pc-stage" style="${raw(filterStyle(it.filter))}"><div class="mw fit" id="pmw" style="${raw(filterStyle(it.filter))}">${it.isVideo ? raw(`<video src="${it.src}" autoplay muted loop playsinline></video>`) : raw(`<img src="${it.src}" alt="">`)}</div></div>
          <div class="pc-thumbs">${items.map((x, i) => html`<button class="pt ${i === cur ? 'on' : ''}" data-i="${i}" aria-label="Item ${i + 1}"><img src="${x.thumb}" alt="" style="filter:${raw(esc(filterStyle(x.filter).match(/--filter:([^;]*)/)[1]))}"></button>`)}
            ${items.length < 10 ? html`<button class="pt add" id="add" aria-label="Add more">${icon('plus')}</button>` : ''}</div>
        </div>
        <div class="pc-tools"><div id="fe"></div>
          <div class="row" style="margin-top:12px;gap:8px">
            ${items.length > 1 ? html`<button class="btn soft sm" id="all">Apply to all</button><button class="btn ghost sm" id="rm">${icon('trash', 'sm')} Remove</button>` : ''}
          </div></div>
      </div>`);
    const mw = root.querySelector('#pmw'), stageEl = root.querySelector('.pc-stage');
    fe = mountFilterEditor(root.querySelector('#fe'), { thumb: it.thumb, filter: it.filter, onChange: f => {
      it.filter = f; mw.setAttribute('style', filterStyle(f)); const cssv = filterStyle(f).match(/--filter:([^;]*)/)[1];
      const t = root.querySelector(`.pt[data-i="${cur}"] img`); if (t) t.style.filter = cssv;
    } });
  }
  function drawDetails() {
    setHTML(root, html`
      <header class="pc-head"><button class="icon-btn" id="back" aria-label="Back">${icon('left')}</button><h2 class="h3 grow center">Details</h2><button class="btn primary sm" id="share">Share</button></header>
      <div class="pc-body details">
        <div class="pc-mini">${mediaTag({ url: items[0].src, type: items[0].isVideo ? 'video' : 'image', filter: items[0].filter }, { cls: 'cover', ratio: false, autoplay: false })}${items.length > 1 ? html`<span class="count-pill">${items.length}</span>` : ''}</div>
        <div class="col gap-lg grow">
          <label class="fld"><span>Caption</span><textarea id="cap" rows="4" maxlength="2200" placeholder="Write a caption. Use #tags and @mentions.">${caption}</textarea></label>
          <button class="row-btn" id="mus">${icon('music')}<span class="grow left">${music ? html`<b>${music.title}</b><br><small class="muted">${music.artist}</small>` : 'Add music'}</span>${icon('right', 'sm')}</button>
          <label class="fld"><span>Location</span><input id="loc" list="spots" maxlength="60" placeholder="Add a campus spot" value="${location}"><datalist id="spots">${state.config.spots.map(s => html`<option value="${s}">`)}</datalist></label>
          <label class="switch-row"><span>Turn off commenting</span><input type="checkbox" id="coff" ${commentsOff ? 'checked' : ''}><i></i></label>
        </div>
      </div>
      <div class="sc-progress" id="prog" hidden><div class="spinner big"></div><span id="ptxt">Uploading…</span></div>`);
  }
  const render = () => (step === 1 ? drawEdit() : drawDetails());
  render();

  root.addEventListener('click', async e => {
    const q = s => e.target.closest(s);
    if (q('#x')) return leave();
    if (q('#back')) { caption = $('#cap', root).value; location = $('#loc', root).value; commentsOff = $('#coff', root).checked; step = 1; return render(); }
    if (q('#next')) { step = 2; return render(); }
    const t = q('[data-i]'); if (t) { cur = +t.dataset.i; return render(); }
    if (q('#add')) { await addFiles(await pickFiles({ accept: 'image/*,video/*', multiple: true })); cur = items.length - 1; return render(); }
    if (q('#all')) { items.forEach(i => (i.filter = { ...items[cur].filter })); toast('Filter applied to all'); return render(); }
    if (q('#rm')) { items.splice(cur, 1); cur = Math.max(0, cur - 1); return render(); }
    if (q('#mus')) { caption = $('#cap', root).value; location = $('#loc', root).value; commentsOff = $('#coff', root).checked; const t2 = await pickMusic({ current: music }); if (t2 !== null) music = t2 || null; return render(); }
    if (q('#share')) {
      caption = $('#cap', root).value; location = $('#loc', root).value.trim(); commentsOff = $('#coff', root).checked;
      const prog = $('#prog', root), txt = $('#ptxt', root); prog.hidden = false;
      try {
        const media = [];
        for (let i = 0; i < items.length; i++) {
          const r = await uploadMedia(items[i].file, p => (txt.textContent = `Uploading ${i + 1} of ${items.length} · ${Math.round(p * 100)}%`));
          media.push({ url: r.url, filter: items[i].filter, ratio: r.ratio });
        }
        txt.textContent = 'Publishing…';
        const { post: p } = await post('/posts', { caption, media, music, location, commentsOff });
        ov.close(); toast('Posted'); emit('post-created', p);
        if (!/^#\/($|u\/)/.test(window.location.hash)) window.location.hash = '/';
      } catch (err) { prog.hidden = true; toast(err.message, 'error'); }
    }
  });
}
