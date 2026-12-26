// Story viewer (full screen, auto-advancing) and shared overlay renderer.
import { html, raw, esc, icon, iconFill, state, get, post, del, overlay, sheet, menu, confirmBox, toast, setHTML, avatar, timeAgo, ago, emit, $, $$ } from '../lib.js';
import { mediaTag, player, musicChip, registerTrack } from '../media.js';
import { reportFlow, userRow } from '../components.js';

// one text / emoji / mention / place item, positioned in percent of the stage
export function overlayItem(o, i, { interactive = false } = {}) {
  const pos = `left:${o.x}%;top:${o.y}%;--rot:${o.rot || 0}deg;--sc:${o.size || 1}`;
  const data = `data-oi="${i}"`;
  if (o.t === 'text') return html`<div class="oi text f-${o.font}" ${raw(data)} style="${raw(pos)};color:${o.color};${o.bg ? 'background:' + o.bg : ''}">${o.text}</div>`;
  if (o.t === 'emoji') return html`<div class="oi emoji" ${raw(data)} style="${raw(pos)}">${o.text}</div>`;
  if (o.t === 'mention') return interactive ? html`<div class="oi pill" ${raw(data)} style="${raw(pos)}">@${o.text}</div>` : html`<a class="oi pill" ${raw(data)} href="#/u/${o.text}" style="${raw(pos)}">@${o.text}</a>`;
  if (o.t === 'place') return html`<div class="oi pill" ${raw(data)} style="${raw(pos)}">${icon('pin', 'xs')} ${o.text}</div>`;
  return '';
}
export const stageHtml = (s, { interactive = false } = {}) => html`
  ${mediaTag({ url: s.url, type: s.type, filter: s.filter }, { cls: 'cover', ratio: false, autoplay: false })}
  ${s.drawing ? html`<img class="draw-layer" src="${s.drawing}" alt="" draggable="false">` : ''}
  ${(s.overlays || []).map((o, i) => overlayItem(o, i, { interactive }))}`;

let active = null, opening = false;
export async function openStories(username, opts) {
  if (active || opening) return; // a double tap must not open two viewers
  opening = true;
  try { await runViewer(username, opts); } finally { opening = false; }
}
async function runViewer(username, { sequence } = {}) {
  let queue = sequence;
  if (!queue) {
    const tray = await get('/stories/tray');
    const names = tray.users.map(u => u.username);
    const i = names.indexOf(username);
    queue = i >= 0 ? names.slice(i) : [username];
  }
  const ov = overlay(html`<div class="sv"><div class="sv-bg"></div><div class="sv-stage" id="stage"></div></div>`, { cls: 'ov-story', dismiss: false, onClose: () => { cancelAnimationFrame(raf); clearTimeout(hold); document.removeEventListener('keydown', key); player.stop(); player.muted = false; active = null; emit('stories-changed'); } });
  active = ov;
  const stage = ov.$('#stage'), bg = ov.$('.sv-bg');
  let uIdx = -1, data = null, sIdx = 0, raf = 0, startedAt = 0, elapsed = 0, dur = 5000, paused = false, hold = null, muted = false, video = null, sheetOpen = false;

  const goUser = async (i, last = false) => {
    if (i < 0) { sIdx = 0; return show(); }
    if (i >= queue.length) return ov.close();
    let d; try { d = await get(`/users/${encodeURIComponent(queue[i])}/stories`); } catch { return i > uIdx ? goUser(i + 1) : ov.close(); }
    if (ov.closed) return; // closed while loading: do not start music in the background
    if (!d.stories.length) return goUser(i + 1);
    uIdx = i; data = d;
    const firstUnseen = d.stories.findIndex(s => !s.seen);
    sIdx = last ? d.stories.length - 1 : (d.user.id === state.me.id ? 0 : Math.max(0, firstUnseen));
    show();
  };
  const next = () => (sIdx < data.stories.length - 1 ? (sIdx++, show()) : goUser(uIdx + 1));
  const prev = () => (sIdx > 0 ? (sIdx--, show()) : uIdx > 0 ? goUser(uIdx - 1, true) : show());

  function show() {
    cancelAnimationFrame(raf);
    if (ov.closed) return;
    const s = data.stories[sIdx], mine = s.mine;
    elapsed = 0; paused = false; video = null;
    setHTML(stage, html`
      <div class="sv-bars">${data.stories.map((_, i) => html`<i><b style="width:${i < sIdx ? 100 : 0}%"></b></i>`)}</div>
      <div class="sv-head">
        ${avatar(data.user, 36)}
        <a class="bold" href="#/u/${data.user.username}" data-close-sv>${data.user.username}</a><span class="faint small">${timeAgo(s.createdAt)}</span>
        <span class="grow"></span>
        ${s.music || s.type === 'video' ? html`<button class="icon-btn lite" id="mute" aria-label="Toggle sound">${icon(muted ? 'mute' : 'volume')}</button>` : ''}
        <button class="icon-btn lite" id="more" aria-label="More">${icon('more')}</button>
        <button class="icon-btn lite" id="x" aria-label="Close">${icon('x')}</button>
      </div>
      <div class="sv-media">${stageHtml(s)}</div>
      ${s.music ? html`<div class="sv-music">${musicChip(s.music, { cls: 'on-media' })}</div>` : ''}
      <div class="sv-tap"><i id="tp"></i><i id="tn"></i></div>
      <div class="sv-foot">${footer(s)}</div>`);
    bg.style.backgroundImage = s.type === 'image' ? `url('${s.url}')` : 'none';
    if (!mine) post(`/stories/${s.id}/view`).catch(() => {}); else s.seen = true;
    s.seen = true;
    // audio
    if (s.music) { registerTrack(s.music); player.muted = muted; player.play({ ...s.music, startAt: s.music.startAt || 0, clipLen: s.duration || (s.type === 'video' ? 0 : 5) }); } else player.stop();
    video = $('video', stage);
    if (video) { video.muted = !!s.music || muted; video.currentTime = 0;
      dur = (s.duration || 15) * 1000;
      // no chosen length: play the whole video once. A chosen length longer than the video loops it.
      const v = video, useFull = () => { if (!s.duration && Number.isFinite(v.duration)) dur = Math.min(90, v.duration) * 1000; };
      v.onloadedmetadata = useFull; if (v.readyState >= 1) useFull();
      v.play().catch(() => {}); v.onerror = () => next(); }
    else dur = (s.duration || 5) * 1000;
    startedAt = performance.now(); raf = requestAnimationFrame(tick);
  }
  const footer = s => {
    if (s.mine) return html`<button class="seen-btn" id="viewers">${icon('eye', 'sm')} ${s.viewCount} ${s.viewCount === 1 ? 'viewer' : 'viewers'} ${s.likeCount ? html`· ${iconFill('heart', 'xs')} ${s.likeCount}` : ''}</button>`;
    return html`<form class="sv-reply" id="rf">${data.user.matchId
      ? html`<input id="ri" placeholder="Reply to ${data.user.username}…" maxlength="500" autocomplete="off"><button class="icon-btn lite" id="rs" aria-label="Send reply" hidden>${icon('send')}</button>`
      : html`<span class="grow faint small">Match with ${data.user.username} to reply</span>`}
      <button type="button" class="icon-btn lite heart ${s.liked ? 'on' : ''}" id="lk" aria-label="Like story">${s.liked ? iconFill('heart') : icon('heart')}</button></form>`;
  };
  const tick = t => {
    const s = data.stories[sIdx];
    const isPaused = paused || sheetOpen;
    if (!isPaused) elapsed += t - startedAt;
    startedAt = t;
    const pct = Math.min(100, elapsed / dur * 100);
    const bar = $$('.sv-bars i b', stage)[sIdx]; if (bar) bar.style.width = pct + '%';
    if (pct >= 100) return next();
    raf = requestAnimationFrame(tick);
  };
  const setPaused = p => { paused = p; if (video) p ? video.pause() : video.play().catch(() => {}); if (p) player.pause(); else if (data.stories[sIdx].music) player.play(data.stories[sIdx].music); };

  // gestures: tap sides, hold to pause, swipe down to close
  let sy = 0, moved = false;
  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('button, a, input, form, .music-chip')) return;
    sy = e.clientY; moved = false; hold = setTimeout(() => { hold = 'held'; setPaused(true); }, 220);
  });
  stage.addEventListener('pointermove', e => { if (sy && Math.abs(e.clientY - sy) > 10) moved = true; });
  stage.addEventListener('pointerup', e => {
    if (!hold && !sy) return;
    const wasHold = hold === 'held'; clearTimeout(hold); hold = null;
    if (wasHold) setPaused(false);
    if (e.clientY - sy > 110) { sy = 0; return ov.close(); }
    if (!wasHold && !moved && sy) { const r = stage.getBoundingClientRect(); (e.clientX - r.left < r.width * .33) ? prev() : next(); }
    sy = 0;
  });
  stage.addEventListener('pointercancel', () => { clearTimeout(hold); hold = null; sy = 0; if (paused) setPaused(false); });

  stage.addEventListener('click', async e => {
    const s = data.stories[sIdx];
    if (e.target.closest('#x') || e.target.closest('[data-close-sv]')) { ov.close(); return; }
    if (e.target.closest('#mute')) { muted = !muted; player.muted = muted; if (video) video.muted = !!s.music || muted; setHTML(e.target.closest('#mute'), icon(muted ? 'mute' : 'volume')); }
    if (e.target.closest('#lk')) {
      const r = await post(`/stories/${s.id}/like`).catch(err => toast(err.message, 'error')); if (!r) return;
      s.liked = r.liked; const b = e.target.closest('#lk'); b.classList.toggle('on', r.liked); setHTML(b, r.liked ? iconFill('heart') : icon('heart'));
    }
    if (e.target.closest('#viewers')) {
      sheetOpen = true; setPaused(true);
      const { viewers } = await get(`/stories/${s.id}/viewers`);
      const sh = sheet(html`<div class="sheet-head"><h3 class="h2">Viewers</h3><button class="icon-btn" data-close>${icon('x')}</button></div><div class="sheet-body">
        ${viewers.length ? viewers.map(v => userRow(v, { sub: ago(v.at), right: v.liked ? html`<span class="liked-mark">${iconFill('heart')}</span>` : '' })) : html`<p class="muted center" style="padding:20px">Nobody has viewed this yet.</p>`}</div>`, { onClose: () => { sheetOpen = false; setPaused(false); } });
    }
    if (e.target.closest('#more')) {
      sheetOpen = true; setPaused(true);
      const items = s.mine
        ? [{ label: 'Delete story', icon: 'trash', danger: true, run: async () => {
            if (!await confirmBox({ title: 'Delete this story?', ok: 'Delete', danger: true })) throw Object.assign(new Error(''), { silent: true });
            await del(`/stories/${s.id}`); data.stories.splice(sIdx, 1); toast('Story deleted');
            if (!data.stories.length) return goUser(uIdx + 1); sIdx = Math.min(sIdx, data.stories.length - 1); show(); } }]
        : [{ label: 'Report', icon: 'flag', danger: true, run: () => reportFlow('story', s.id) }];
      const mm = menu(items); const oc = mm.el; new MutationObserver((_, ob) => { if (!document.body.contains(oc)) { sheetOpen = false; setPaused(false); ob.disconnect(); } }).observe(document.getElementById('overlays'), { childList: true });
    }
  });
  stage.addEventListener('input', e => { if (e.target.id === 'ri') { $('#rs', stage).hidden = !e.target.value.trim(); } });
  stage.addEventListener('focusin', e => { if (e.target.id === 'ri') { sheetOpen = true; setPaused(true); } });
  stage.addEventListener('focusout', e => { if (e.target.id === 'ri') { sheetOpen = false; setPaused(false); } });
  stage.addEventListener('submit', async e => {
    e.preventDefault(); const inp = $('#ri', stage); const body = inp?.value.trim(); if (!body) return;
    try { await post(`/matches/${data.user.matchId}/messages`, { kind: 'story_reply', storyId: data.stories[sIdx].id, body }); inp.value = ''; inp.blur(); $('#rs', stage).hidden = true; toast('Reply sent'); }
    catch (err) { toast(err.message, 'error'); }
  });
  function key(e) { if (ov.closed) return; if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') prev(); if (e.key === 'Escape') ov.close(); if (e.key === ' ' && e.target.tagName !== 'INPUT') { e.preventDefault(); setPaused(!paused); } }
  document.addEventListener('keydown', key);
  await goUser(0);
}
