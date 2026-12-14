import { html, raw, icon, iconFill, state, get, post, setHTML, avatar, timeAgo, on, emit, $ } from '../lib.js';
import { topbar, empty, spinner, followBtn } from '../components.js';
import { mediaTag } from '../media.js';

const href = n => n.refType === 'post' ? `#/post/${n.refId}` : n.type === 'match' ? '#/chats' : n.type === 'secret_admirer' ? '#/crushes' : n.refType === 'story' ? '#/' : n.actor ? `#/u/${n.actor.username}` : '#/';
const bucket = ts => { const d = (Date.now() - ts) / 86400000; return d < 1 ? 'Today' : d < 7 ? 'This week' : 'Earlier'; };

export async function page(root) {
  setHTML(root, html`${topbar({ title: 'Notifications' })}<div id="n">${spinner()}</div>`);
  const draw = list => {
    if (!list.length) return setHTML($('#n', root), empty('bell', 'No notifications yet', 'Likes, comments, follows and matches will show up here.'));
    const groups = {}; list.forEach(n => (groups[bucket(n.createdAt)] ||= []).push(n));
    setHTML($('#n', root), html`${Object.entries(groups).map(([g, items]) => html`<h2 class="group-title">${g}</h2>${items.map(n => html`
      <a class="notif ${n.read ? '' : 'unread'}" href="${href(n)}">
        ${n.actor ? avatar(n.actor, 44) : html`<span class="anon-av">${iconFill('spark')}</span>`}
        <div class="grow small">${n.actor ? html`<b>${n.actor.username}</b> ` : ''}${n.type === 'match' ? `matched with you. Say hello.` : n.label}${n.text ? html`<span class="muted">: “${n.text}”</span>` : ''} <span class="faint">${timeAgo(n.createdAt)}</span></div>
        ${n.thumb ? html`<span class="nthumb">${mediaTag({ url: n.thumb.url, type: n.thumb.type }, { cls: 'cover', ratio: false, autoplay: false })}</span>` : ''}
      </a>`)}`)}`);
  };
  const { notifications } = await get('/notifications');
  draw(notifications);
  await post('/notifications/read'); state.unread = 0; emit('badges');
  return on('rt:notification', async () => { draw((await get('/notifications')).notifications); await post('/notifications/read'); state.unread = 0; emit('badges'); });
}
