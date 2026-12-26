// Chats: conversation list and the real-time thread.
import { uploadFile, html, raw, esc, icon, iconFill, state, get, post, del, on, emit, overlay, sheet, menu, confirmBox, toast, setHTML, avatar, timeAgo, clock, dayLabel, lastSeen, richText, debounce, $, $$ } from '../lib.js';
import { topbar, empty, spinner, reportFlow } from '../components.js';
import { mediaTag, uploadMedia, pickFiles } from '../media.js';

const preview = (m, me) => {
  if (!m.last) return m.isMatch ? 'You matched. Say hello.' : 'Say hello.';
  const l = m.last, mine = l.senderId === me, pre = mine ? 'You: ' : '';
  if (l.deleted) return (mine ? 'You' : 'They') + ' unsent a message';
  return pre + ({ text: l.body, image: 'Sent a photo', gif: 'Sent a GIF', voice: 'Voice note', story_reply: 'Replied to a story', post_share: 'Shared a post' }[l.kind] || l.body);
};
async function syncCounts() { try { const d = await get('/me'); state.unread = d.unread; state.unreadChats = d.unreadChats; emit('badges'); } catch {} }

export async function list(root) {
  setHTML(root, html`${topbar({ title: 'Chats' })}<div id="cl">${spinner()}</div>`);
  const draw = async () => {
    const { matches } = await get('/matches');
    const fresh = matches.filter(m => !m.last && m.isMatch), reqs = matches.filter(m => m.request && m.last), convos = matches.filter(m => m.last && !m.request);
    setHTML($('#cl', root), matches.length ? html`
      ${fresh.length ? html`<h2 class="group-title">New matches</h2><div class="tray small">${fresh.map(m => html`<a class="tray-item" href="#/chat/${m.id}"><span class="av-wrap">${avatar(m.user, 62)}${m.user.online ? html`<i class="online"></i>` : ''}</span><small class="truncate">${m.user.name.split(' ')[0]}</small></a>`)}</div>` : ''}
      ${reqs.length ? html`<h2 class="group-title">Message requests</h2>${reqs.map(m => html`
        <a class="convo unread" href="#/chat/${m.id}"><span class="av-wrap">${avatar(m.user, 54, { ring: true })}</span>
          <span class="grow"><b class="truncate">${m.user.name}</b><span class="small muted truncate block">${preview(m, state.me.id)}</span></span>
          <span class="meta"><small class="faint">${timeAgo(m.last.createdAt)}</small>${m.unread ? html`<em class="count">${m.unread}</em>` : ''}</span></a>`)}` : ''}
      ${convos.length ? html`<h2 class="group-title">Messages</h2>${convos.map(m => html`
        <a class="convo ${m.unread ? 'unread' : ''}" href="#/chat/${m.id}">
          <span class="av-wrap">${avatar(m.user, 54, { ring: true })}${m.user.online ? html`<i class="online"></i>` : ''}</span>
          <span class="grow"><b class="truncate">${m.user.name}</b><span class="small muted truncate block">${preview(m, state.me.id)}</span></span>
          <span class="meta"><small class="faint">${timeAgo(m.last.createdAt)}</small>${m.unread ? html`<em class="count">${m.unread}</em>` : ''}</span></a>`)}` : ''}`
      : empty('comment', 'No chats yet', 'Message anyone from their profile, or match with someone in Discover.', html`<a class="btn primary" href="#/explore">Find people</a> <a class="btn soft" href="#/discover">Discover</a>`));
  };
  await draw().catch(e => setHTML($('#cl', root), empty('globe', 'Could not load chats', e.message)));
  const offs = ['rt:message', 'rt:message_sync', 'rt:read', 'rt:unmatch', 'rt:match'].map(ev => on(ev, debounce(() => draw().catch(() => {}), 150)));
  return () => offs.forEach(f => f());
}

const EMOJIS = ['❤️', '😂', '😮', '😢', '🔥', '👍'];

export async function thread(root, { id }) {
  const mid = +id;
  const { match } = await get('/matches/' + mid); const them = match.user;
  setHTML(root, html`<div class="thread-page">
    <header class="topbar keep thread-head"><button class="icon-btn back" data-act="back" aria-label="Back">${icon('left')}</button>
      <a class="row grow" href="#/u/${them.username}" style="min-width:0">${avatar(them, 40, { ring: true })}<span class="grow" style="min-width:0"><b class="truncate block">${them.name}</b><small class="muted block" id="status">${lastSeen(them)}</small></span></a>
      <button class="icon-btn" id="tm" aria-label="More">${icon('more')}</button></header>
    <div class="msgs" id="msgs"><div id="top-s"></div><div id="mlist"></div><div id="typing" class="typing" hidden><i></i><i></i><i></i></div></div>
    <form class="composer" id="cf"><button type="button" class="icon-btn" id="att" aria-label="Send a photo">${icon('image')}</button><button type="button" class="icon-btn gifbtn" id="gif" aria-label="Send a GIF">GIF</button>
      <textarea id="ci" rows="1" placeholder="Message ${them.name.split(' ')[0]}…" maxlength="2000" aria-label="Message"></textarea>
      <button type="button" class="icon-btn" id="mic" aria-label="Record a voice note">${icon('mic')}</button>
      <button class="icon-btn send" id="cs" aria-label="Send" disabled hidden>${icon('send')}</button></form></div>`);
  const msgs = $('#msgs', root), mlist = $('#mlist', root), ids = new Set();
  let all = [], more = true, loadingOlder = false, typingTimer = null, lastTypingSent = 0;

  const bubble = (m, i) => {
    const mine = m.senderId === state.me.id, prev = all[i - 1], next = all[i + 1];
    const first = !prev || prev.senderId !== m.senderId || m.createdAt - prev.createdAt > 300000, last = !next || next.senderId !== m.senderId || next.createdAt - m.createdAt > 300000;
    const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
    let inner;
    if (m.deleted) inner = html`<span class="unsent">Message unsent</span>`;
    else if (m.kind === 'image') inner = html`<img class="mimg" src="${m.media}" alt="Photo" loading="lazy" data-img="${m.media}">`;
    else if (m.kind === 'gif') inner = html`<img class="mimg gif" src="${m.media}" alt="${m.body || 'GIF'}" loading="lazy" data-img="${m.media}">`;
    else if (m.kind === 'voice') inner = html`<div class="voice"><audio src="${m.media}" preload="none" controls></audio><small class="faint">${m.body}s</small></div>`;
    else if (m.kind === 'story_reply') inner = html`<div class="ref"><span class="ref-thumb">${m.ref ? mediaTag({ url: m.ref.url, type: m.ref.type, filter: m.ref.filter }, { cls: 'cover', ratio: false, autoplay: false }) : ''}</span><small>${mine ? 'You replied to their story' : 'Replied to your story'}</small></div><div class="btext">${richText(m.body)}</div>`;
    else if (m.kind === 'post_share') inner = html`<a class="ref post" href="#/post/${m.ref?.postId}"><span class="ref-thumb">${m.ref?.url ? mediaTag({ url: m.ref.url, type: m.ref.type }, { cls: 'cover', ratio: false, autoplay: false }) : ''}</span><span><small>Shared a post</small><b>@${m.ref?.author || ''}</b></span></a>`;
    else inner = html`<div class="btext">${richText(m.body)}</div>`;
    const rx = m.reactions?.length ? html`<span class="rx">${[...new Set(m.reactions.map(r => r.emoji))].join('')}${m.reactions.length > 1 ? m.reactions.length : ''}</span>` : '';
    const seen = mine && last && m.readAt && !all.slice(i + 1).length ? html`<small class="seen">Seen ${clock(m.readAt)}</small>` : '';
    return html`${newDay ? html`<div class="day">${dayLabel(m.createdAt)}</div>` : ''}
      <div class="msg ${mine ? 'mine' : 'theirs'} ${first ? 'first' : ''} ${last ? 'last' : ''}" data-m="${m.id}">
        <div class="bub ${m.deleted ? 'gone' : ''} ${m.kind === 'image' || m.kind === 'gif' ? 'media' : ''}" tabindex="0">${inner}${rx}</div>${last ? html`<small class="time">${clock(m.createdAt)}</small>` : ''}${seen}</div>`;
  };
  const paint = (keepBottom = true) => {
    const nearBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 140;
    setHTML(mlist, all.length ? html`${all.map(bubble)}` : html`<div class="empty small-empty">${avatar(them, 72)}<b>${match.isMatch ? 'You matched with ' + them.name : 'Message ' + them.name}</b><span>${match.isMatch ? 'Say something about their profile to break the ice.' : 'They will see this as a message request. You can send a few messages until they reply.'}</span></div>`);
    if (keepBottom && nearBottom) msgs.scrollTop = msgs.scrollHeight;
  };
  const markRead = async () => { if (document.visibilityState !== 'visible') return; await post(`/matches/${mid}/read`).catch(() => {}); syncCounts(); };

  const first = await get(`/matches/${mid}/messages`); all = first.messages; more = first.more; all.forEach(m => ids.add(m.id));
  paint(); msgs.scrollTop = msgs.scrollHeight; markRead();

  // older messages
  const io = new IntersectionObserver(async es => {
    if (!es[0].isIntersecting || !more || loadingOlder || !all.length) return; loadingOlder = true;
    const h = msgs.scrollHeight, d = await get(`/matches/${mid}/messages?before=${all[0].id}`).catch(() => null);
    if (d) { all = [...d.messages, ...all]; more = d.more; d.messages.forEach(m => ids.add(m.id)); paint(false); msgs.scrollTop += msgs.scrollHeight - h; }
    loadingOlder = false;
  }, { root: msgs }); io.observe($('#top-s', root));

  // composing
  const ci = $('#ci', root), cs = $('#cs', root);
  const grow = () => { ci.style.height = 'auto'; ci.style.height = Math.min(120, ci.scrollHeight) + 'px'; cs.disabled = !ci.value.trim(); cs.hidden = !ci.value.trim(); $('#mic', root).hidden = !!ci.value.trim(); };
  ci.addEventListener('input', () => { grow(); if (Date.now() - lastTypingSent > 2500 && ci.value) { lastTypingSent = Date.now(); post(`/matches/${mid}/typing`).catch(() => {}); } });
  const send = async payload => {
    try { const { message } = await post(`/matches/${mid}/messages`, payload); addMsg(message, true); }
    catch (e) { toast(e.message, 'error'); throw e; }
  };
  const addMsg = (m, scroll) => { if (ids.has(m.id)) return; ids.add(m.id); all.push(m); paint(); if (scroll) msgs.scrollTop = msgs.scrollHeight; };
  $('#cf', root).addEventListener('submit', async e => {
    e.preventDefault(); const body = ci.value.trim(); if (!body) return;
    ci.value = ''; grow(); try { await send({ body }); } catch { ci.value = body; grow(); }
  });
  ci.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(hover: hover)').matches) { e.preventDefault(); $('#cf', root).requestSubmit(); } });
  $('#att', root).onclick = async () => {
    const [f] = await pickFiles({ accept: 'image/*' }); if (!f) return;
    try { toast('Sending photo…'); const r = await uploadMedia(f); await send({ kind: 'image', media: r.url }); } catch (e) { toast(e.message, 'error'); }
  };

  // GIFs: search (when the app has a GIF key) or send one from your phone
  $('#gif', root).onclick = () => {
    const search = state.config.gifSearch;
    const m = sheet(html`<div class="sheet-head"><h3 class="h2">Send a GIF</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
      ${search ? html`<form id="gf"><label class="search-field">${icon('search', 'sm')}<input id="gq" placeholder="Search GIFs" autocomplete="off"></label></form><div class="gif-grid" id="gg"></div>` : ''}
      <button class="btn soft wide" id="gup" style="margin-top:12px">${icon('image', 'sm')} Choose a GIF from your phone</button>`);
    const pick = async (url, label) => { m.close(); try { await send({ kind: 'gif', media: url, body: label || '' }); } catch {} };
    m.$('#gup').onclick = async () => {
      const [f] = await pickFiles({ accept: 'image/gif' }); if (!f) return;
      if (f.type !== 'image/gif') return toast('Choose a GIF file.', 'error');
      try { m.close(); toast('Sending GIF…'); const r = await uploadMedia(f); await send({ kind: 'gif', media: r.url }); } catch (e) { toast(e.message, 'error'); }
    };
    if (!search) return;
    let tok = 0;
    const run = async () => {
      const my = ++tok, term = m.$('#gq').value.trim();
      setHTML(m.$('#gg'), html`<div class="muted center" style="padding:16px">Loading…</div>`);
      try {
        const { gifs } = await get('/gifs/search?q=' + encodeURIComponent(term)); if (my !== tok) return;
        setHTML(m.$('#gg'), gifs.length ? html`${gifs.map(g => html`<button type="button" data-g="${g.url}" data-t="${g.title}"><img src="${g.preview}" alt="${g.title}" loading="lazy"></button>`)}` : html`<div class="muted center" style="padding:16px">No GIFs found.</div>`);
      } catch (e) { if (my === tok) setHTML(m.$('#gg'), html`<div class="muted center" style="padding:16px">${e.message}</div>`); }
    };
    m.$('#gq').addEventListener('input', debounce(run, 350)); m.$('#gf').onsubmit = e => { e.preventDefault(); run(); };
    m.$('#gg').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) pick(b.dataset.g, b.dataset.t); });
    run(); setTimeout(() => m.$('#gq').focus(), 250);
  };

  // voice notes: tap the mic to start, tap again to send (max 2 minutes)
  let rec = null;
  $('#mic', root).onclick = async () => {
    const micBtn = $('#mic', root);
    if (rec) { rec.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return toast('Voice notes are not supported in this browser.', 'error');
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Allow microphone access to send voice notes.', 'error'); }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined), chunks = []; const t0 = Date.now();
    rec = mr; micBtn.classList.add('rec'); setHTML(micBtn, icon('stop'));
    const timer = setInterval(() => { const sec = Math.round((Date.now() - t0) / 1000); micBtn.setAttribute('aria-label', 'Stop and send (' + sec + 's)'); if (sec >= 120) mr.stop(); }, 500);
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      clearInterval(timer); stream.getTracks().forEach(t => t.stop()); rec = null; micBtn.classList.remove('rec'); setHTML(micBtn, icon('mic'));
      const seconds = Math.max(1, Math.round((Date.now() - t0) / 1000));
      if (seconds < 1 || !chunks.length) return;
      try { toast('Sending voice note…'); const blob = new Blob(chunks, { type: mr.mimeType }); const r = await uploadFile(blob); await send({ kind: 'voice', media: r.url, seconds }); }
      catch (e) { toast(e.message, 'error'); }
    };
    mr.start();
  };

  // message actions: long-press / right-click / double-click
  const actions = m => {
    const mine = m.senderId === state.me.id;
    const s = sheet(html`<div class="react-row">${EMOJIS.map(e => html`<button data-e="${e}" class="${m.reactions?.some(r => r.user_id === state.me.id && r.emoji === e) ? 'on' : ''}">${e}</button>`)}</div>
      <div class="menu">${m.kind === 'text' ? html`<button class="menu-item" data-a="copy">${icon('copy')}<span>Copy text</span></button>` : ''}
      ${mine && !m.deleted ? html`<button class="menu-item danger" data-a="unsend">${icon('trash')}<span>Unsend</span></button>` : ''}
      ${!mine ? html`<button class="menu-item danger" data-a="report">${icon('flag')}<span>Report</span></button>` : ''}</div>`);
    s.el.addEventListener('click', async e => {
      const em = e.target.closest('[data-e]'), a = e.target.closest('[data-a]');
      try {
        if (em) { const mine_r = m.reactions?.find(r => r.user_id === state.me.id); const r = await post(`/messages/${m.id}/react`, { emoji: mine_r?.emoji === em.dataset.e ? '' : em.dataset.e }); upd(r.message); s.close(); }
        if (a?.dataset.a === 'copy') { await navigator.clipboard?.writeText(m.body); toast('Copied'); s.close(); }
        if (a?.dataset.a === 'unsend') { s.close(); upd((await del('/messages/' + m.id)).message); }
        if (a?.dataset.a === 'report') { s.close(); reportFlow('message', m.id); }
      } catch (er) { toast(er.message, 'error'); }
    });
  };
  const upd = m => { const i = all.findIndex(x => x.id === m.id); if (i >= 0) { all[i] = m; paint(false); } };
  let pressT;
  const target = e => { const el = e.target.closest('[data-m]'); return el && all.find(m => m.id === +el.dataset.m); };
  mlist.addEventListener('contextmenu', e => { const m = target(e); if (m && e.target.closest('.bub')) { e.preventDefault(); actions(m); } });
  mlist.addEventListener('dblclick', e => { const m = target(e); if (m && e.target.closest('.bub') && !m.deleted) post(`/messages/${m.id}/react`, { emoji: '❤️' }).then(r => upd(r.message)).catch(() => {}); });
  mlist.addEventListener('pointerdown', e => { const m = target(e); if (m && e.pointerType === 'touch' && e.target.closest('.bub')) pressT = setTimeout(() => actions(m), 450); });
  ['pointerup', 'pointermove', 'pointercancel'].forEach(ev => mlist.addEventListener(ev, () => clearTimeout(pressT)));
  mlist.addEventListener('click', e => { const im = e.target.closest('[data-img]'); if (im) overlay(html`<div class="lightbox"><img src="${im.dataset.img}" alt=""><button class="icon-btn lite" data-close aria-label="Close">${icon('x')}</button></div>`, { cls: 'ov-light' }); });

  // header menu
  $('#tm', root).onclick = () => menu([
    { label: 'View profile', icon: 'user', run: () => (location.hash = '/u/' + them.username) },
    { label: match.isMatch ? 'Unmatch' : 'Delete chat', icon: 'x', danger: true, run: async () => { if (!await confirmBox({ title: match.isMatch ? `Unmatch with ${them.name}?` : `Delete this chat?`, text: 'Your conversation will be deleted for both of you.', ok: match.isMatch ? 'Unmatch' : 'Delete', danger: true })) return; await del('/matches/' + mid); toast(match.isMatch ? 'Unmatched' : 'Chat deleted'); location.hash = '/chats'; } },
    { label: 'Block', icon: 'ban', danger: true, run: async () => { if (!await confirmBox({ title: `Block ${them.name}?`, text: 'You will no longer see each other anywhere in the app.', ok: 'Block', danger: true })) return; await post(`/users/${them.username}/block`); location.hash = '/chats'; } },
    { label: 'Report', icon: 'flag', danger: true, run: () => reportFlow('user', them.id) }]);

  // realtime
  const status = $('#status', root), tyEl = $('#typing', root);
  const offs = [
    on('rt:message', ({ message }) => { if (message.matchId !== mid) return; addMsg(message, true); markRead(); tyEl.hidden = true; }),
    on('rt:message_sync', ({ message }) => { if (message.matchId === mid) addMsg(message, true); }),
    on('rt:message_update', ({ message }) => { if (message.matchId === mid) upd(message); }),
    on('rt:read', ({ matchId, at }) => { if (matchId !== mid) return; all.forEach(m => { if (m.senderId === state.me.id && !m.readAt) m.readAt = at; }); paint(false); }),
    on('rt:typing', ({ matchId }) => { if (matchId !== mid) return; tyEl.hidden = false; status.textContent = 'typing…'; msgs.scrollTop = msgs.scrollHeight; clearTimeout(typingTimer); typingTimer = setTimeout(() => { tyEl.hidden = true; status.textContent = lastSeen({ ...them, online: true }); }, 3200); }),
    on('rt:unmatch', ({ matchId }) => { if (matchId === mid) { toast('This match ended.'); location.hash = '/chats'; } }),
  ];
  const vis = () => document.visibilityState === 'visible' && markRead(); document.addEventListener('visibilitychange', vis);
  return () => { offs.forEach(f => f()); io.disconnect(); document.removeEventListener('visibilitychange', vis); };
}
