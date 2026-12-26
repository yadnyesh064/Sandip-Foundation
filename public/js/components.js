// Reusable pieces: top bars, empty states, user rows, follow buttons, post cards, comments, share and report flows.
import { html, raw, esc, icon, iconFill, state, get, post, del, patch, api, act, sheet, modal, menu, confirmBox, toast, setHTML, avatar, timeAgo, ago, plural, compact, richText, emit, on, $, $$ } from './lib.js';
import { mediaTag, musicChip, player } from './media.js';

export const spinner = () => html`<div class="loading-row"><span class="spinner"></span></div>`;
export const empty = (ico, title, text = '', extra = '') => html`<div class="empty">${icon(ico, 'lg')}<b>${title}</b>${text ? html`<span>${text}</span>` : ''}${extra}</div>`;

export function topbar({ title = '', back = false, right = '', keep = false, brand = false } = {}) {
  return html`<header class="topbar ${keep || back ? 'keep' : ''}">
    ${back ? html`<button class="icon-btn back" data-act="back" aria-label="Back">${icon('left')}</button>` : ''}
    ${brand ? html`<a class="wordmark" href="#/">${iconFill('spark')}sparks</a>` : html`<h1 class="title grow truncate">${title}</h1>`}
    ${brand ? html`<span class="grow"></span>` : ''}
    <div class="row" style="gap:2px">${right}</div>
  </header>`;
}
act({ back: () => { if (history.length > 1 && !location.hash.startsWith('#/post/') ) history.back(); else location.hash = '/'; } });

// ---------- people ----------
export const followBtn = (u, cls = 'sm') => (u.id === state.me.id ? '' :
  html`<button class="btn ${u.following ? 'soft' : 'primary'} ${cls}" data-act="follow" data-user="${u.username}" data-following="${u.following ? 1 : 0}">${u.following ? 'Following' : 'Follow'}</button>`);

export const userRow = (u, { sub, right } = {}) => html`
  <div class="user-row">
    ${avatar(u, 46, { ring: true })}
    <a class="grow" href="#/u/${u.username}"><div class="bold truncate">${u.username}</div><div class="small muted truncate">${sub ?? u.name}</div></a>
    ${right === undefined ? followBtn(u) : right}
  </div>`;

act({
  follow: async el => {
    const user = el.dataset.user, was = el.dataset.following === '1';
    const set = f => $$(`[data-act="follow"][data-user="${CSS.escape(user)}"]`).forEach(b => {
      b.dataset.following = f ? 1 : 0; b.textContent = f ? 'Following' : 'Follow'; b.classList.toggle('soft', f); b.classList.toggle('primary', !f);
    });
    set(!was);
    try { was ? await del(`/users/${user}/follow`) : await post(`/users/${user}/follow`); emit('follow-changed', { user, following: !was }); }
    catch (e) { set(was); throw e; }
  },
});

// ---------- reporting ----------
export function reportFlow(type, id) {
  const reasons = ['Spam or scam', 'Nudity or sexual content', 'Harassment or bullying', 'Fake account or impersonation', 'Hate speech', 'Self-harm or danger', 'Something else'];
  menu(reasons.map(r => ({ label: r, run: async () => { await post('/report', { type, id, reason: r }); toast('Thanks. We will review this report.'); } })), 'Why are you reporting this?');
}

// ---------- infinite scroll ----------
export function infinite(sentinel, load) {
  let busy = false, done = false;
  const io = new IntersectionObserver(async es => {
    if (!es[0].isIntersecting || busy || done) return;
    busy = true;
    try { done = (await load()) === false; } finally { busy = false; }
    if (done) { io.disconnect(); sentinel.remove(); }
  }, { rootMargin: '600px' });
  io.observe(sentinel);
  return () => io.disconnect();
}

// ---------- posts ----------
const posts = new Map();
export const cachePost = p => { posts.set(p.id, p); return p; };

export function postCard(p) {
  cachePost(p);
  const loc = p.location ? html`<span>${p.location}</span>` : '';
  return html`
  <article class="post" data-post="${p.id}">
    <header class="post-head">
      ${avatar(p.author, 38, { ring: true })}
      <div class="grow"><a class="bold truncate" href="#/u/${p.author.username}">${p.author.username}</a>
        ${p.location ? html`<div class="tiny muted truncate">${p.location}</div>` : p.music ? html`<div class="tiny muted truncate">${p.music.title} · ${p.music.artist}</div>` : ''}</div>
      <button class="icon-btn" data-act="post-menu" data-id="${p.id}" aria-label="More options">${icon('more')}</button>
    </header>
    <div class="post-media" data-dbl="${p.id}">
      <div class="carousel" tabindex="0" aria-label="Post media" style="aspect-ratio:${Math.min(1.25, Math.max(.8, p.media[0].ratio || 1))}">${p.media.map(m => html`<div class="slide">${mediaTag(m, { ratio: false })}</div>`)}</div>
      ${p.media.length > 1 ? html`<div class="dots">${p.media.map((_, i) => html`<i class="${i ? '' : 'on'}"></i>`)}</div><div class="count-pill">1/${p.media.length}</div>` : ''}
      ${p.music ? musicChip(p.music, { cls: 'on-media' }) : ''}
      <span class="burst" aria-hidden="true">${iconFill('heart')}</span>
    </div>
    <div class="post-actions">
      <button class="icon-btn like ${p.liked ? 'on' : ''}" data-act="like-post" data-id="${p.id}" aria-pressed="${p.liked}" aria-label="Like">${p.liked ? iconFill('heart') : icon('heart')}</button>
      <button class="icon-btn" data-act="comments" data-id="${p.id}" aria-label="Comments">${icon('comment')}</button>
      <button class="icon-btn" data-act="share-post" data-id="${p.id}" aria-label="Share">${icon('send')}</button>
      <span class="grow"></span>
      <button class="icon-btn save ${p.saved ? 'on' : ''}" data-act="save-post" data-id="${p.id}" aria-pressed="${p.saved}" aria-label="Save">${p.saved ? iconFill('bookmark') : icon('bookmark')}</button>
    </div>
    <div class="post-body">
      <button class="likes bold small" data-act="show-likes" data-id="${p.id}" ${p.likes ? '' : 'hidden'}>${plural(p.likes, 'like')}</button>
      ${p.caption ? html`<p class="caption clamp"><a class="bold" href="#/u/${p.author.username}">${p.author.username}</a> ${richText(p.caption)}</p>` : ''}
      ${p.caption && p.caption.length > 110 ? html`<button class="more small faint" data-act="expand-caption">more</button>` : ''}
      ${p.commentsOff ? '' : html`<button class="small faint view-comments" data-act="comments" data-id="${p.id}">${p.comments ? `View ${p.comments === 1 ? '1 comment' : 'all ' + p.comments + ' comments'}` : 'Add a comment'}</button>`}
      <time class="tiny faint">${ago(p.createdAt)}</time>
    </div>
  </article>`;
}

function paintLike(id, liked, likes) {
  $$(`[data-post="${id}"]`).forEach(art => {
    const b = $('.like', art); b.classList.toggle('on', liked); b.setAttribute('aria-pressed', liked);
    setHTML(b, liked ? iconFill('heart') : icon('heart'));
    const l = $('.likes', art); if (l) { l.hidden = !likes; l.textContent = plural(likes, 'like'); }
  });
  const c = posts.get(id); if (c) { c.liked = liked; c.likes = likes; }
}
async function toggleLike(id, force) {
  const p = posts.get(id); const was = p ? p.liked : false; const want = force ?? !was;
  if (want === was) return;
  paintLike(id, want, Math.max(0, (p?.likes || 0) + (want ? 1 : -1)));
  try { const r = want ? await post(`/posts/${id}/like`) : await del(`/posts/${id}/like`); paintLike(id, r.liked, r.likes); }
  catch (e) { paintLike(id, was, p?.likes ?? 0); throw e; }
}

act({
  'like-post': el => toggleLike(+el.dataset.id),
  'save-post': async el => {
    const id = +el.dataset.id, p = posts.get(id), want = !p?.saved;
    $$(`[data-post="${id}"] .save`).forEach(b => { b.classList.toggle('on', want); setHTML(b, want ? iconFill('bookmark') : icon('bookmark')); });
    if (p) p.saved = want;
    try { want ? await post(`/posts/${id}/save`) : await del(`/posts/${id}/save`); if (want) toast('Saved to your collection'); }
    catch (e) { if (p) p.saved = !want; throw e; }
  },
  'expand-caption': el => { el.previousElementSibling.classList.remove('clamp'); el.remove(); },
  'show-likes': async el => {
    const { users } = await get(`/posts/${el.dataset.id}/likes`);
    const m = sheet(html`<div class="sheet-head"><h3 class="h2">Likes</h3><button class="icon-btn" data-close>${icon('x')}</button></div><div class="sheet-body">${users.map(u => userRow({ ...u, following: undefined }, { right: '' }))}</div>`, {});
    m.el.addEventListener('click', e => { if (e.target.closest('a')) m.close(); });
  },
  comments: el => openComments(+el.dataset.id),
  'share-post': el => sharePost(+el.dataset.id),
  'post-menu': el => postMenu(+el.dataset.id),
});

// double-tap to like, single tap toggles sound on videos
let lastTap = { t: 0, id: 0 };
document.addEventListener('pointerup', e => {
  const box = e.target.closest('.post-media'); if (!box || e.target.closest('.music-chip')) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const id = +box.dataset.dbl, t = Date.now();
  if (lastTap.id === id && t - lastTap.t < 320) {
    lastTap = { t: 0, id: 0 };
    box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop');
    toggleLike(id, true).catch(() => {});
  } else {
    lastTap = { t, id };
    const v = e.target.closest('.slide')?.querySelector('video');
    if (v) { setTimeout(() => { if (lastTap.id === id && lastTap.t === t) { v.muted = !v.muted; box.classList.toggle('unmuted', !v.muted); } }, 330); }
  }
});
document.addEventListener('scroll', e => {
  const c = e.target; if (!(c instanceof Element) || !c.classList.contains('carousel')) return;
  const i = Math.round(c.scrollLeft / c.clientWidth), box = c.parentElement;
  $$('.dots i', box).forEach((d, k) => d.classList.toggle('on', k === i));
  const pill = $('.count-pill', box); if (pill) pill.textContent = `${i + 1}/${c.children.length}`;
}, true);
document.addEventListener('keydown', e => {
  if (!e.target.classList?.contains('carousel')) return;
  if (e.key === 'ArrowRight') e.target.scrollBy({ left: e.target.clientWidth, behavior: 'smooth' });
  if (e.key === 'ArrowLeft') e.target.scrollBy({ left: -e.target.clientWidth, behavior: 'smooth' });
});

// play videos only while on screen
const vio = new IntersectionObserver(es => es.forEach(en => {
  const v = en.target;
  if (en.isIntersecting) v.play().catch(() => {}); else v.pause();
}), { threshold: .6 });
export function watchVideos(root) { $$('video[data-autoplay]', root).forEach(v => vio.observe(v)); }
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) watchVideos(n); }))).observe(document.body, { childList: true, subtree: true });

// ---------- post menu / edit ----------
function postMenu(id) {
  const p = posts.get(id); if (!p) return;
  const link = `${location.origin}/#/post/${id}`;
  const items = [
    { label: 'Copy link', icon: 'link', run: async () => { await navigator.clipboard?.writeText(link); toast('Link copied'); } },
  ];
  if (p.mine) {
    items.push(
      { label: 'Edit caption', icon: 'edit', run: () => editCaption(p) },
      { label: p.commentsOff ? 'Turn on commenting' : 'Turn off commenting', icon: 'comment', run: async () => { const r = await patch(`/posts/${id}`, { commentsOff: !p.commentsOff }); emit('post-updated', r.post); toast(p.commentsOff ? 'Commenting is on' : 'Commenting is off'); } },
      { label: 'Delete post', icon: 'trash', danger: true, run: async () => {
        if (!await confirmBox({ title: 'Delete this post?', text: 'This removes it for everyone and cannot be undone.', ok: 'Delete', danger: true })) return;
        await del(`/posts/${id}`); $$(`[data-post="${id}"]`).forEach(a => a.remove()); emit('post-deleted', id); toast('Post deleted');
        if (location.hash.startsWith('#/post/')) history.back();
      } });
  } else {
    items.push(
      { label: 'View profile', icon: 'user', run: () => (location.hash = '/u/' + p.author.username) },
      { label: 'Report', icon: 'flag', danger: true, run: () => reportFlow('post', id) });
  }
  menu(items);
}
function editCaption(p) {
  const m = sheet(html`<div class="sheet-head"><h3 class="h2">Edit caption</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
    <textarea class="field" id="cap" rows="5" maxlength="2200">${p.caption}</textarea>
    <button class="btn primary block" id="save" style="margin-top:12px">Save</button>`);
  m.$('#save').onclick = async () => {
    try { const r = await patch(`/posts/${p.id}`, { caption: m.$('#cap').value }); emit('post-updated', r.post); m.close(); toast('Caption updated'); } catch (e) { toast(e.message, 'error'); }
  };
}
on('post-updated', np => {
  cachePost(np);
  $$(`[data-post="${np.id}"]`).forEach(a => { const t = document.createElement('div'); setHTML(t, postCard(np)); a.replaceWith(t.firstElementChild); });
});

// ---------- comments sheet ----------
export async function openComments(postId) {
  const p = posts.get(postId) || (await get(`/posts/${postId}`)).post;
  let list = [], replyTo = null;
  const m = sheet(html`
    <div class="sheet-head"><h3 class="h2">Comments</h3><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
    <div class="sheet-body" id="clist">${spinner()}</div>
    ${p.commentsOff ? html`<p class="center faint small" style="padding:12px">Comments are turned off for this post.</p>` : html`
    <div class="reply-chip" id="rchip" hidden></div>
    <form class="comment-form" id="cform">${avatar(state.me, 34)}<input id="cin" placeholder="Add a comment…" maxlength="1000" autocomplete="off"><button class="btn primary sm" id="csend" disabled>Post</button></form>`}`, { cls: 'tall' });
  const box = m.$('#clist');

  const one = (c, isReply) => html`
    <div class="comment ${isReply ? 'reply' : ''}" data-c="${c.id}">
      ${avatar(c.user, isReply ? 28 : 36)}
      <div class="grow">
        <div class="small"><a class="bold" href="#/u/${c.user.username}">${c.user.username}</a> <span class="faint tiny">${timeAgo(c.createdAt)}</span></div>
        <div class="ctext">${richText(c.body)}</div>
        <div class="tiny faint row" style="gap:14px;margin-top:4px">
          ${p.commentsOff ? '' : html`<button data-reply="${c.id}" data-u="${c.user.username}">Reply</button>`}
          ${c.likes ? html`<span>${plural(c.likes, 'like')}</span>` : ''}
          ${c.mine || p.mine ? html`<button data-del="${c.id}">Delete</button>` : ''}
        </div>
      </div>
      <button class="icon-btn small-like ${c.liked ? 'on' : ''}" data-clike="${c.id}" aria-label="Like comment">${c.liked ? iconFill('heart', 'sm') : icon('heart', 'sm')}</button>
    </div>`;
  const paint = () => {
    const top = list.filter(c => !c.parentId);
    if (!top.length) return setHTML(box, empty('comment', 'No comments yet', 'Start the conversation.'));
    setHTML(box, html`${top.map(c => { const rs = list.filter(r => r.parentId === c.id);
      return html`${one(c)}${rs.length ? html`<div class="replies">${rs.map(r => one(r, true))}</div>` : ''}`; })}`);
  };
  try { list = (await get(`/posts/${postId}/comments`)).comments; paint(); } catch (e) { setHTML(box, empty('globe', 'Could not load comments', e.message)); }

  const form = m.$('#cform'); if (!form) return;
  const input = m.$('#cin'), send = m.$('#csend'), chip = m.$('#rchip');
  input.addEventListener('input', () => (send.disabled = !input.value.trim()));
  const setReply = c => {
    replyTo = c; chip.hidden = !c;
    if (c) { setHTML(chip, html`Replying to <b>@${c.u}</b> <button type="button" data-x aria-label="Cancel reply">${icon('x', 'xs')}</button>`); input.value = `@${c.u} `; input.focus(); send.disabled = false; }
    else input.value = '';
  };
  chip.addEventListener('click', e => { if (e.target.closest('[data-x]')) setReply(null); });
  form.addEventListener('submit', async e => {
    e.preventDefault(); const body = input.value.trim(); if (!body) return;
    send.disabled = true;
    try {
      const r = await post(`/posts/${postId}/comments`, { body, parentId: replyTo?.id });
      list.push(r.comment); p.comments++; paint(); setReply(null); send.disabled = true;
      $$(`[data-post="${postId}"] .view-comments`).forEach(b => (b.textContent = `View ${p.comments === 1 ? '1 comment' : 'all ' + p.comments + ' comments'}`));
      box.scrollTop = box.scrollHeight;
    } catch (err) { toast(err.message, 'error'); send.disabled = false; }
  });
  box.addEventListener('click', async e => {
    const r = e.target.closest('[data-reply]'), d = e.target.closest('[data-del]'), l = e.target.closest('[data-clike]');
    if (e.target.closest('a')) return m.close();
    try {
      if (r) setReply({ id: +r.dataset.reply, u: r.dataset.u });
      if (d && await confirmBox({ title: 'Delete comment?', ok: 'Delete', danger: true })) { await del(`/comments/${d.dataset.del}`); list = list.filter(c => c.id !== +d.dataset.del && c.parentId !== +d.dataset.del); p.comments = list.length; paint(); }
      if (l) { const c = list.find(x => x.id === +l.dataset.clike); const res = await post(`/comments/${c.id}/like`); c.liked = res.liked; c.likes = res.likes; paint(); }
    } catch (err) { toast(err.message, 'error'); }
  });
}

// ---------- share to a match ----------
export async function sharePost(id) {
  const link = `${location.origin}/#/post/${id}`;
  const m = sheet(html`<div class="sheet-head"><h3 class="h2">Share</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
    <div class="sheet-body" id="sl">${spinner()}</div>
    <button class="btn soft block" id="copy" style="margin-top:8px">${icon('link', 'sm')} Copy link</button>`);
  m.$('#copy').onclick = async () => { await navigator.clipboard?.writeText(link); toast('Link copied'); m.close(); };
  try {
    const { matches } = await get('/matches');
    setHTML(m.$('#sl'), matches.length ? html`<p class="small muted" style="margin-bottom:6px">Send to a match</p>${matches.map(x => html`
      <div class="user-row">${avatar(x.user, 44)}<div class="grow bold truncate">${x.user.name}</div><button class="btn primary sm" data-send="${x.id}">Send</button></div>`)}`
      : html`<p class="small muted center" style="padding:10px">Matches you can message will show up here.</p>`);
    m.$('#sl').addEventListener('click', async e => {
      const b = e.target.closest('[data-send]'); if (!b) return;
      b.disabled = true;
      try { await post(`/matches/${b.dataset.send}/messages`, { kind: 'post_share', postId: id }); b.textContent = 'Sent'; b.classList.replace('primary', 'soft'); }
      catch (err) { toast(err.message, 'error'); b.disabled = false; }
    });
  } catch (e) { setHTML(m.$('#sl'), ''); }
}

// open (or start) a conversation with anyone: matches go straight in, others become a message request
export async function openChat(username) {
  try { const { matchId } = await post('/chats/with/' + encodeURIComponent(username)); location.hash = '/chat/' + matchId; }
  catch (e) { toast(e.message, 'error'); }
}
