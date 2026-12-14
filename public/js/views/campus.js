// Campus: who is hanging out where, and anonymous confessions.
import { html, state, get, post, del, setHTML, avatar, timeAgo, toast, confirmBox, menu, sheet, icon, iconFill, plural, $, $$, act, emit } from '../lib.js';
import { topbar, empty, spinner, reportFlow } from '../components.js';
import { switcher } from './explore.js';

export async function page(root) {
  let tab = sessionStorage.getItem('sparks.campusTab') || 'hangouts';
  setHTML(root, html`${topbar({ title: 'Campus' })}<div class="pad-x">${switcher('campus')}
    <div class="seg"><button data-t="hangouts">Hangouts</button><button data-t="confessions">Confessions</button></div></div><div id="c"></div>`);
  const box = $('#c', root);
  const hang = async () => {
    setHTML(box, spinner());
    const d = await get('/hangouts');
    setHTML(box, html`<div class="pad-x col gap-lg">
      ${d.mine ? html`<div class="banner">${icon('pin')}<div class="grow"><b>You're at ${d.mine.spot}</b><br><small>Visible for 3 hours${d.mine.note ? ' · ' + d.mine.note : ''}</small></div><button class="btn soft sm" data-out>Leave</button></div>` : ''}
      ${d.spots.map(s => html`<section class="spot"><header><h3 class="h3">${s.name}</h3><span class="small muted">${s.people.length ? plural(s.people.length, 'person', 'people') + ' here' : 'Empty right now'}</span>
        <button class="btn ${d.mine?.spot === s.name ? 'soft' : 'primary'} sm" data-in="${s.name}" ${d.mine?.spot === s.name ? 'disabled' : ''}>${d.mine?.spot === s.name ? 'You are here' : 'Check in'}</button></header>
        ${s.people.length ? html`<div class="spot-people">${s.people.map(p => html`<a href="#/u/${p.username}" class="sp">${avatar(p, 44)}<small class="truncate">${p.username}</small>${p.note ? html`<em class="tiny muted truncate">${p.note}</em>` : ''}</a>`)}</div>` : ''}</section>`)}</div>`);
  };
  const conf = async () => {
    setHTML(box, spinner());
    const { confessions } = await get('/confessions');
    const card = c => html`<article class="confession" data-id="${c.id}"><p>${c.body}</p><footer>
      <button class="icon-btn like ${c.liked ? 'on' : ''}" data-like="${c.id}" aria-label="Like">${c.liked ? iconFill('heart', 'sm') : icon('heart', 'sm')}</button><span class="small muted" data-lc>${c.likes || ''}</span>
      <span class="grow"></span><span class="tiny faint">${timeAgo(c.createdAt)}</span>
      <button class="icon-btn" data-more="${c.id}" data-mine="${c.mine ? 1 : 0}" aria-label="More">${icon('more', 'sm')}</button></footer></article>`;
    setHTML(box, html`<div class="pad-x col gap-lg"><button class="compose-conf" data-new>${icon('mask')}<span>Confess something anonymously…</span></button>
      <p class="tiny faint">Nobody can see who wrote a confession, including the people you match with. Be kind: harassment gets reported.</p>
      <div id="cl" class="col">${confessions.length ? confessions.map(card) : empty('mask', 'No confessions yet', 'Be the first to share something.')}</div></div>`);
    box._card = card;
  };
  const show = t => { tab = t; sessionStorage.setItem('sparks.campusTab', t); $$('.seg button[data-t]', root).forEach(b => b.classList.toggle('on', b.dataset.t === t)); return (t === 'hangouts' ? hang() : conf()).catch(e => setHTML(box, empty('globe', 'Could not load', e.message))); };
  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-t]'); if (t) return show(t.dataset.t);
    const inn = e.target.closest('[data-in]'), out = e.target.closest('[data-out]');
    try {
      if (inn) {
        const m = sheet(html`<div class="sheet-head"><h3 class="h2">${inn.dataset.in}</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
          <label class="fld"><span>What are you up to? <small>(optional)</small></span><input id="note" maxlength="80" placeholder="Playing guitar, come say hi"></label>
          <button class="btn primary block" id="go" style="margin-top:14px">Check in for 3 hours</button>`);
        m.$('#go').onclick = async () => { try { await post('/hangouts/checkin', { spot: inn.dataset.in, note: m.$('#note').value }); m.close(); toast('Checked in'); hang(); } catch (er) { toast(er.message, 'error'); } };
      }
      if (out) { await del('/hangouts/checkin'); hang(); }
      if (e.target.closest('[data-new]')) {
        const m = sheet(html`<div class="sheet-head"><h3 class="h2">New confession</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
          <textarea class="field" id="ct" rows="5" maxlength="600" placeholder="What's on your mind?"></textarea><button class="btn primary block" id="go" style="margin-top:12px">Post anonymously</button>`);
        m.$('#go').onclick = async () => { try { await post('/confessions', { body: m.$('#ct').value }); m.close(); toast('Posted anonymously'); conf(); } catch (er) { toast(er.message, 'error'); } };
      }
      const lk = e.target.closest('[data-like]');
      if (lk) { const r = await post(`/confessions/${lk.dataset.like}/like`); lk.classList.toggle('on', r.liked); lk.innerHTML = (r.liked ? iconFill('heart', 'sm') : icon('heart', 'sm')).toString(); lk.nextElementSibling.textContent = r.likes || ''; }
      const mo = e.target.closest('[data-more]');
      if (mo) menu([mo.dataset.mine === '1' ? { label: 'Delete', icon: 'trash', danger: true, run: async () => { await del('/confessions/' + mo.dataset.more); conf(); } } : { label: 'Report', icon: 'flag', danger: true, run: () => reportFlow('confession', +mo.dataset.more) }]);
    } catch (er) { toast(er.message, 'error'); }
  });
  show(tab);
}
