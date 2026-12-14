// Home feed (stories tray + posts), single post page and the desktop side rail.
import { html, raw, icon, iconFill, state, get, on, act, setHTML, avatar, toast, emit, $, $$ } from '../lib.js';
import { postCard, topbar, empty, spinner, infinite, userRow, followBtn, cachePost, watchVideos } from '../components.js';
import { renderToday } from './love.js';
import { openStories } from './stories.js';
import { openStoryComposer } from './storycomposer.js';

const trayHtml = tray => html`
  <div class="tray" role="list">
    <button class="tray-item" data-act="${tray.me.hasStory ? 'open-story' : 'new-story'}" data-user="${state.me.username}" role="listitem">
      <span class="av-wrap">${avatar(state.me, 64)}${tray.me.hasStory ? html`<span class="ring-layer"></span>` : html`<i class="plus-badge">${icon('plus', 'xs')}</i>`}</span>
      <small>Your moment</small></button>
    ${tray.users.map(u => html`<button class="tray-item" data-act="open-story" data-user="${u.username}" role="listitem">
      <span class="av-wrap">${avatar(u, 64)}<span class="ring-layer ${u.unseen ? '' : 'seen'}"></span></span><small class="truncate">${u.username}</small></button>`)}
  </div>`;

act({ 'new-story': () => openStoryComposer() });

export async function home(root) {
  let tab = sessionStorage.getItem('sparks.feedTab') || 'following';
  setHTML(root, html`
    ${topbar({ brand: true, right: html`<a class="icon-btn" href="#/explore" aria-label="Search">${icon('search')}</a><a class="icon-btn rel" href="#/notifications" aria-label="Notifications">${icon('heart')}<em class="badge dot" data-badge="notes" hidden></em></a>` })}
    <div id="today" class="today"></div>
    <div id="tray" class="tray-wrap"></div>
    <div class="seg feed-seg" role="tablist"><button data-tab="following" role="tab">Following</button><button data-tab="campus" role="tab">For you</button></div>
    <div id="posts"></div><div id="sentinel"></div>`);
  emit('badges');
  const tray = $('#tray', root), list = $('#posts', root);
  let before = 0, count = 0, stop = null, seq = 0;

  renderToday($('#today', root));
  const loadTray = async () => { try { setHTML(tray, trayHtml(await get('/stories/tray'))); } catch {} };
  const load = async reset => {
    const my = ++seq;
    if (reset) { before = 0; count = 0; setHTML(list, spinner()); }
    const d = await get(`/feed?tab=${tab}${tab === 'campus' ? '&offset=' + count : before ? '&before=' + before : ''}`);
    if (my !== seq) return false;
    if (reset) setHTML(list, '');
    if (d.posts.length) { list.insertAdjacentHTML('beforeend', html`${d.posts.map(postCard)}`.toString()); before = d.posts.at(-1).id; count += d.posts.length; }
    if (reset && !d.posts.length) setHTML(list, tab === 'following'
      ? empty('users', 'Your feed is empty', 'Follow people or share your first post. Posts from your matches show up here too.', html`<div class="row" style="justify-content:center;margin-top:8px"><a class="btn primary" href="#/explore">Find people</a><button class="btn soft" data-act="create">Create a post</button></div>`)
      : empty('grid', 'No posts on campus yet', 'Be the first to share something.', html`<button class="btn primary" data-act="create">Create a post</button>`));
    return d.more;
  };
  const setTab = t => {
    tab = t; sessionStorage.setItem('sparks.feedTab', t);
    $$('.feed-seg button', root).forEach(b => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); });
    stop?.(); let s = $('#sentinel', root); if (!s) { s = document.createElement('div'); s.id = 'sentinel'; root.appendChild(s); }
    load(true).then(more => { if (more !== false) stop = infinite(s, () => load(false)); }).catch(e => setHTML(list, empty('globe', 'Could not load your feed', e.message)));
  };
  $('.feed-seg', root).addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
  loadTray(); setTab(tab);
  const offs = [
    on('post-created', p => { if (!$('#posts', root)) return; const l = $('#posts', root); $('.empty', l)?.remove(); l.insertAdjacentHTML('afterbegin', postCard(p).toString()); }),
    on('stories-changed', loadTray),
  ];
  return () => { stop?.(); offs.forEach(f => f()); };
}

export async function single(root, { id }) {
  setHTML(root, html`${topbar({ title: 'Post', back: true })}<div id="p">${spinner()}</div>`);
  const { post } = await get('/posts/' + id);
  setHTML($('#p', root), postCard(post));
  on('post-deleted', () => {});
}

// right-hand rail on wide screens: who you could follow
export async function renderRail(el) {
  if (!el) return;
  const draw = async () => {
    try {
      const { users } = await get('/suggestions');
      setHTML(el, html`
        <div class="user-row me">${avatar(state.me, 52, { ring: true })}<a class="grow" href="#/u/${state.me.username}"><div class="bold">${state.me.username}</div><div class="small muted">${state.me.name}</div></a></div>
        ${users.length ? html`<h3 class="small bold muted" style="margin:18px 0 6px">People on campus</h3>${users.slice(0, 6).map(u => userRow(u, { sub: u.institute || u.name }))}` : ''}
        <p class="tiny faint" style="margin-top:24px">${state.config.appName} · ${state.config.campus}</p>`);
    } catch {}
  };
  draw(); on('stories-changed', () => {});
}
