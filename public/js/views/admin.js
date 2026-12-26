// Moderation panel for admins listed in SPARKS_ADMINS.
import { html, icon, state, get, post, setHTML, avatar, toast, ago, confirmBox, $ } from '../lib.js';
import { topbar, empty, spinner } from '../components.js';
import { mediaTag } from '../media.js';

const LABEL = { user: 'Profile', post: 'Post', comment: 'Comment', story: 'Moment', confession: 'Confession', message: 'Message' };

export async function page(root) {
  if (!state.me.isAdmin) return setHTML(root, html`${topbar({ title: 'Moderation', back: true })}${empty('shield', 'Admins only', 'Your account is not an admin.')}`);
  let tab = 'open';
  setHTML(root, html`${topbar({ title: 'Moderation', back: true })}<div class="pad-x"><div id="ov" class="stats-row"></div>
    <p class="small muted" style="margin:12px 0 0">Backups are saved on the server every day. <a href="/api/admin/backup" download>Download a copy now</a> and keep it somewhere safe. It contains emails and password hashes.</p>
    <div class="seg wide" style="margin-top:12px"><button data-t="open" class="on">Open reports</button><button data-t="done">Resolved</button><button data-t="people">People</button></div><div id="mb">${spinner()}</div></div>`);
  const stat = (n, l) => html`<div class="stat"><b>${n}</b><small>${l}</small></div>`;
  const loadOverview = async () => { const o = await get('/admin/overview'); setHTML($('#ov', root), html`${stat(o.users, 'people')}${stat(o.newUsers7d, 'new this week')}${stat(o.posts, 'posts')}${stat(o.openReports, 'open reports')}${stat(o.banned, 'suspended')}`); };

  const reportCard = r => html`<article class="rep" data-id="${r.id}">
    <header><span class="chip hot">${LABEL[r.type] || r.type}</span>${r.others ? html`<span class="chip">${r.others} other report${r.others === 1 ? '' : 's'}</span>` : ''}<span class="faint small grow">${ago(r.createdAt)}</span></header>
    <p class="small"><b>Reason:</b> ${r.reason || 'No reason given'}${r.reporter ? html` <span class="faint">(by @${r.reporter.username})</span>` : ''}</p>
    ${r.gone ? html`<p class="muted small">This content no longer exists.</p>` : html`<div class="rep-body">
      ${r.preview.media ? html`<span class="rep-media">${mediaTag({ url: r.preview.media.url, type: r.preview.media.type }, { cls: 'cover', ratio: false, autoplay: false })}</span>` : ''}
      <div>${r.owner ? html`<a class="row" href="#/u/${r.owner.username}">${avatar(r.owner, 28)}<b>@${r.owner.username}</b>${r.owner.banned ? html`<span class="chip">suspended</span>` : ''}</a>` : html`<small class="faint">Author hidden (anonymous)</small>`}
      ${r.preview.text ? html`<p class="rep-text">${r.preview.text}</p>` : ''}</div></div>`}
    ${r.status === 'open' ? html`<footer class="row"><button class="btn soft sm" data-a="dismiss">Dismiss</button>
      ${r.type !== 'user' && !r.gone ? html`<button class="btn soft sm" data-a="remove">Remove content</button>` : ''}
      ${r.canBan ? html`<button class="btn danger sm" data-a="ban">Suspend author</button>` : ''}</footer>` : ''}</article>`;

  const showReports = async status => {
    setHTML($('#mb', root), spinner());
    const { reports } = await get('/admin/reports?status=' + status);
    setHTML($('#mb', root), reports.length ? html`${reports.map(reportCard)}` : empty('check', status === 'open' ? 'No open reports' : 'Nothing resolved yet', status === 'open' ? 'You are all caught up.' : ''));
  };
  const showPeople = () => {
    setHTML($('#mb', root), html`<label class="fld"><span>Find a person</span><input id="aq" type="search" placeholder="Name, username or email"></label><div id="ar"><p class="muted small" style="margin-top:12px">Showing suspended accounts. Type to search everyone.</p></div>`);
    let t; const run = async () => {
      const { users } = await get('/admin/users?q=' + encodeURIComponent($('#aq', root).value));
      setHTML($('#ar', root), users.length ? html`${users.map(u => html`<div class="user-row">${avatar(u, 44)}<div class="grow"><b>${u.name}</b> <small class="muted">@${u.username}</small><br><small class="faint">${u.email}${u.reports ? ` · ${u.reports} report${u.reports === 1 ? '' : 's'}` : ''}</small></div>
        ${u.id === state.me.id ? '' : html`<button class="btn ${u.banned ? 'soft' : 'danger'} sm" data-ban="${u.id}" data-on="${u.banned ? 0 : 1}">${u.banned ? 'Restore' : 'Suspend'}</button>`}</div>`)}` : html`<p class="muted small">Nobody found.</p>`);
    };
    $('#aq', root).oninput = () => { clearTimeout(t); t = setTimeout(run, 250); }; run();
  };
  const show = () => tab === 'people' ? showPeople() : showReports(tab);

  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-t]'); if (t) { tab = t.dataset.t; root.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b === t)); return show(); }
    try {
      const a = e.target.closest('[data-a]');
      if (a) {
        const id = a.closest('.rep').dataset.id;
        if (a.dataset.a === 'ban' && !await confirmBox({ title: 'Suspend this person?', text: 'They are logged out, hidden from the app and cannot log in. You can restore them later.', ok: 'Suspend', danger: true })) return;
        await post('/admin/reports/' + id, { action: a.dataset.a }); toast('Done'); await Promise.all([show(), loadOverview()]);
      }
      const b = e.target.closest('[data-ban]');
      if (b) {
        if (b.dataset.on === '1' && !await confirmBox({ title: 'Suspend this person?', ok: 'Suspend', danger: true })) return;
        await post(`/admin/users/${b.dataset.ban}/ban`, { banned: b.dataset.on === '1' }); toast(b.dataset.on === '1' ? 'Suspended' : 'Restored'); showPeople(); loadOverview();
      }
    } catch (er) { toast(er.message, 'error'); }
  });
  await Promise.all([loadOverview(), show()]);
}
