// Signature features: Daily Spark, Secret Crush, and the "Today" cards on the home screen.
import { html, icon, iconFill, state, get, post, del, act, setHTML, avatar, toast, ago, $ } from '../lib.js';
import { topbar, empty, spinner } from '../components.js';
import { matchModal } from './discover.js';

const NOTE_COLORS = ['sun', 'sky', 'rose', 'mint', 'lilac'];

// ---------- Secret Crush button (used on profiles and the discover card) ----------
act({
  crush: async el => {
    const u = el.dataset.user;
    if (el.dataset.on === '1') { await del('/crushes/' + encodeURIComponent(u)); el.dataset.on = '0'; el.classList.remove('on'); toast('Removed from your secret crushes'); return; }
    const r = await post('/crushes/' + encodeURIComponent(u));
    el.dataset.on = '1'; el.classList.add('on');
    if (r.matched) { const { user } = await get('/users/' + encodeURIComponent(u)); matchModal(user, r.matchId); }
    else toast('Saved. They will only know if they pick you too.');
  },
});

// ---------- home "Today" cards ----------
export async function renderToday(el) {
  try {
    const [d, c] = await Promise.all([get('/daily'), get('/crushes')]);
    setHTML(el, html`
      <a class="today-card daily" href="#/daily">
        <small>Daily Spark</small>
        <b>${d.question}</b>
        <span class="today-foot">${d.mine ? html`You answered. See ${d.total - 1 > 0 ? d.total - 1 : 'who else'} ${d.total - 1 === 1 ? 'answer' : 'answers'}` : html`${d.total ? d.total + ' answered so far. ' : ''}Add yours`}${icon('right', 'sm')}</span>
      </a>
      <a class="today-card crush" href="#/crushes">
        <small>Secret Crush</small>
        <b>${c.admirers ? `${c.admirers} ${c.admirers === 1 ? 'person has' : 'people have'} a secret crush on you` : 'Pick up to 3 people you like'}</b>
        <span class="today-foot">${c.admirers ? 'Pick yours to find out who' : 'Nobody is told unless it is mutual'}${icon('right', 'sm')}</span>
      </a>`);
  } catch { el.hidden = true; }
}

// ---------- Daily Spark page ----------
export async function daily(root) {
  setHTML(root, html`${topbar({ title: 'Daily Spark', back: true })}<div class="pad-x" id="dw">${spinner()}</div>`);
  const draw = async () => {
    const d = await get('/daily');
    setHTML($('#dw', root), html`
      <section class="dq"><small>Today's question</small><h2 class="display">${d.question}</h2></section>
      ${d.mine === null ? html`
        <form id="da" class="col gap-lg"><label class="fld"><span>Your answer <small>(visible to everyone on campus who answers too)</small></span>
          <textarea id="dat" rows="3" maxlength="140" placeholder="Keep it short and real"></textarea></label>
          <button class="btn primary lg block">Post my answer</button></form>`
      : html`
        <div class="note mine sun"><small>You</small><p>${d.mine}</p><button class="link small" id="again">Change</button></div>
        <h3 class="group-title" style="padding-left:0">${d.answers.length ? 'Others who answered' : 'You are first'}</h3>
        ${d.answers.length ? html`<div class="notes">${d.answers.map((a, i) => html`
          <article class="note ${NOTE_COLORS[(a.user.id + i) % NOTE_COLORS.length]}" style="--tilt:${(i % 2 ? 1 : -1) * (0.6 + (a.user.id % 3) * 0.4)}deg">
            <p>${a.answer}</p>
            <footer><a class="row" href="#/u/${a.user.username}">${avatar(a.user, 30)}<span><b>${a.user.name.split(' ')[0]}</b><small>${a.user.age ? ', ' + a.user.age : ''}</small></span></a>
              <span class="compat" title="Campus match">${a.user.compat}%</span></footer>
            ${a.matchId ? html`<a class="btn soft sm block" href="#/chat/${a.matchId}">${icon('comment', 'sm')} Say hi</a>`
              : html`<button class="btn primary sm block" data-spark="${a.user.id}" data-name="${a.user.username}">${icon('spark', 'sm')} Spark ${a.user.name.split(' ')[0]}</button>`}
          </article>`)}</div>` : empty('users', 'Nobody else has answered yet', 'Come back later today. New answers appear here.')}`}`);
    const f = $('#da', root);
    if (f) f.onsubmit = async e => { e.preventDefault(); const v = $('#dat', root).value.trim(); try { await post('/daily', { answer: v }); await draw(); } catch (er) { toast(er.message, 'error'); } };
    const again = $('#again', root);
    if (again) again.onclick = () => { setHTML($('#dw', root), html`<form id="da" class="col gap-lg"><div class="dq"><small>Today's question</small><h2 class="display">${d.question}</h2></div>
      <textarea class="field" id="dat" rows="3" maxlength="140">${d.mine}</textarea><button class="btn primary lg block">Save</button></form>`);
      $('#da', root).onsubmit = async e => { e.preventDefault(); try { await post('/daily', { answer: $('#dat', root).value.trim() }); await draw(); } catch (er) { toast(er.message, 'error'); } }; };
  };
  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-spark]'); if (!b) return;
    b.disabled = true;
    try {
      const r = await post('/swipe', { toId: Number(b.dataset.spark), kind: 'like' });
      if (r.matched) matchModal(r.user, r.matchId); else { b.textContent = 'Sparked'; toast('Sent. If they like you back, it is a match.'); }
    } catch (er) { toast(er.message, 'error'); b.disabled = false; }
  });
  await draw();
}

// ---------- Secret Crush page ----------
export async function crushes(root) {
  setHTML(root, html`${topbar({ title: 'Secret Crush', back: true })}<div class="pad-x" id="cw">${spinner()}</div>`);
  const draw = async () => {
    const d = await get('/crushes');
    setHTML($('#cw', root), html`
      <section class="dq pink"><small>How it works</small><h2 class="display">Pick up to ${d.max}. They only find out if they pick you too.</h2>
        <p>${d.admirers ? `${d.admirers} ${d.admirers === 1 ? 'person on campus has' : 'people on campus have'} a secret crush on you. Add yours and you might find out who.` : 'If someone picks you, you will see a count here, never a name.'}</p></section>
      <h3 class="group-title" style="padding-left:0">Your picks (${d.crushes.length}/${d.max})</h3>
      ${d.crushes.length ? d.crushes.map(u => html`<div class="user-row">${avatar(u, 48)}<div class="grow"><b>${u.name}</b><br><small class="muted">@${u.username}</small></div>
        ${u.matched ? html`<span class="chip hot">Matched</span>` : html`<button class="btn ghost sm" data-rm="${u.username}">Remove</button>`}</div>`) : html`<p class="muted small">Nobody yet.</p>`}
      ${d.crushes.length < d.max ? html`<label class="fld" style="margin-top:18px"><span>Find someone</span><input id="cs" type="search" placeholder="Search by name or username" autocomplete="off"></label><div id="cres"></div>` : ''}`);
    const inp = $('#cs', root); let t;
    if (inp) inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      const v = inp.value.trim(); if (v.length < 2) return setHTML($('#cres', root), '');
      const r = await get('/search?q=' + encodeURIComponent(v)).catch(() => ({ users: [] }));
      setHTML($('#cres', root), html`${r.users.filter(u => u.id !== state.me.id).map(u => html`<div class="user-row">${avatar(u, 44)}<div class="grow"><b>${u.name}</b><br><small class="muted">@${u.username}</small></div>
        <button class="btn primary sm" data-add="${u.username}">${icon('spark', 'sm')} Pick</button></div>`)}`); }, 250); };
  };
  root.onclick = async e => {
    const rm = e.target.closest('[data-rm]'), add = e.target.closest('[data-add]');
    try {
      if (rm) { await del('/crushes/' + encodeURIComponent(rm.dataset.rm)); await draw(); }
      if (add) {
        const r = await post('/crushes/' + encodeURIComponent(add.dataset.add));
        if (r.matched) { const { user } = await get('/users/' + encodeURIComponent(add.dataset.add)); matchModal(user, r.matchId); } else toast('Saved. Only a mutual pick is revealed.');
        await draw();
      }
    } catch (er) { toast(er.message, 'error'); }
  };
  await draw();
}
