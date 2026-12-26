import { html, icon, state, get, post, patch, del, sheet, confirmBox, toast, setHTML, avatar, $ } from '../lib.js';
import { topbar, empty, spinner, userRow } from '../components.js';
import { setTheme } from '../main.js';

export async function page(root) {
  const cur = () => { try { return localStorage.getItem('sparks.theme') || 'system'; } catch { return 'system'; } };
  const draw = () => setHTML(root, html`${topbar({ title: 'Settings', back: true })}
    <div class="settings pad col gap-lg">
      <section><h2 class="group-title flush">Appearance</h2>
        <div class="seg">${['system', 'light', 'dark'].map(t => html`<button class="${cur() === t ? 'on' : ''}" data-theme="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`)}</div></section>
      <section><h2 class="group-title flush">Discovery</h2>
        <label class="switch-row"><span><b>Show me in Discover</b><small class="muted block">Turn off to stop appearing in other people's decks. Your posts and chats stay as they are.</small></span><input type="checkbox" id="disc" ${state.me.discoverable ? 'checked' : ''}><i></i></label>
        <label class="switch-row"><span><b>Anyone can message me</b><small class="muted block">Turn off so only your matches can start a chat. People you already talk to stay as they are.</small></span><input type="checkbox" id="dmo" ${state.me.dmOpen !== false ? 'checked' : ''}></label></section>
      <section><h2 class="group-title flush">Account</h2>
        <div class="menu flat"><a class="menu-item" href="#/edit">${icon('edit')}<span>Edit profile</span></a><a class="menu-item" href="#/saved">${icon('bookmark')}<span>Saved posts</span></a>
          <button class="menu-item" id="blocked">${icon('ban')}<span>Blocked accounts</span></button><button class="menu-item" id="pw">${icon('lock')}<span>Change password</span></button></div>
        <p class="small faint" style="margin:8px 4px">Signed in as ${state.me.email}</p></section>
      ${state.me.isAdmin ? html`<section><h2 class="group-title flush">Admin</h2><div class="menu flat"><a class="menu-item" href="#/admin">${icon('shield')}<span>Moderation</span></a></div></section>` : ''}
      <section><h2 class="group-title flush">About</h2><div class="menu flat"><a class="menu-item" href="/terms" target="_blank" rel="noopener">${icon('link')}<span>Terms of use</span></a><a class="menu-item" href="/privacy" target="_blank" rel="noopener">${icon('lock')}<span>Privacy policy</span></a></div></section>
      <section><h2 class="group-title flush">Safety</h2><p class="small muted">Meet in public places on campus, tell a friend where you are going, and never send money. Use Report on any profile, post, story or message that feels wrong.</p></section>
      <button class="btn soft block" data-act="logout">${icon('logout', 'sm')} Log out</button>
      <button class="btn ghost danger-text block" id="delete">Delete account</button>
    </div>`);
  draw();
  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-theme]'); if (t) { setTheme(t.dataset.theme); draw(); }
    if (e.target.closest('#blocked')) {
      const m = sheet(html`<div class="sheet-head"><h3 class="h2">Blocked accounts</h3><button class="icon-btn" data-close>${icon('x')}</button></div><div class="sheet-body" id="bl">${spinner()}</div>`);
      const { users } = await get('/blocks');
      const paint = list => setHTML(m.$('#bl'), list.length ? html`${list.map(u => userRow(u, { sub: u.name, right: html`<button class="btn soft sm" data-un="${u.username}">Unblock</button>` }))}` : html`<p class="muted center" style="padding:20px">You have not blocked anyone.</p>`);
      paint(users); let L = users;
      m.$('#bl').addEventListener('click', async ev => { const b = ev.target.closest('[data-un]'); if (!b) return; await del(`/users/${b.dataset.un}/block`); L = L.filter(u => u.username !== b.dataset.un); paint(L); toast('Unblocked'); });
    }
    if (e.target.closest('#pw')) {
      const m = sheet(html`<div class="sheet-head"><h3 class="h2">Change password</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
        <form class="col gap-lg" id="pf"><label class="fld"><span>Current password</span><input type="password" name="current" autocomplete="current-password" required></label>
        <label class="fld"><span>New password</span><input type="password" name="next" autocomplete="new-password" minlength="8" required><small>At least 8 characters. You will be logged out of other devices.</small></label>
        <p class="form-error" id="pe" hidden></p><button class="btn primary block">Update password</button></form>`);
      m.$('#pf').onsubmit = async ev => { ev.preventDefault(); try { await post('/me/password', Object.fromEntries(new FormData(ev.target))); m.close(); toast('Password updated'); } catch (er) { const p = m.$('#pe'); p.textContent = er.message; p.hidden = false; } };
    }
    if (e.target.closest('#delete')) {
      const m = sheet(html`<div class="sheet-head"><h3 class="h2">Delete account</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
        <p class="muted">This permanently deletes your profile, posts, stories, matches and messages. It cannot be undone.</p>
        <form class="col gap-lg" id="df" style="margin-top:14px"><label class="fld"><span>Enter your password to confirm</span><input type="password" name="password" required autocomplete="current-password"></label>
        <p class="form-error" id="de" hidden></p><button class="btn danger block">Delete my account</button></form>`);
      m.$('#df').onsubmit = async ev => { ev.preventDefault(); try { await del('/me', Object.fromEntries(new FormData(ev.target))); m.close(); state.me = null; location.hash = '/'; location.reload(); } catch (er) { const p = m.$('#de'); p.textContent = er.message; p.hidden = false; } };
    }
  });
  root.addEventListener('change', async e => { if (e.target.id === 'dmo') { try { const r = await patch('/me', { dmOpen: e.target.checked }); Object.assign(state.me, r.user); toast(e.target.checked ? 'Anyone can message you' : 'Only matches can message you'); } catch (er) { e.target.checked = !e.target.checked; toast(er.message, 'error'); } return; } if (e.target.id === 'disc') { try { const r = await patch('/me', { discoverable: e.target.checked }); Object.assign(state.me, r.user); toast(e.target.checked ? 'You are visible in Discover' : 'You are hidden from Discover'); } catch (er) { e.target.checked = !e.target.checked; toast(er.message, 'error'); } } });
}
