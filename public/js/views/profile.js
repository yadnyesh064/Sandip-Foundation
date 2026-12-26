// Profile page, followers/following, saved posts and the profile editor.
import { html, raw, esc, icon, iconFill, state, get, post, patch, del, on, emit, sheet, menu, confirmBox, toast, setHTML, avatar, plural, compact, timeAgo, lastSeen, richText, act, $, $$ } from '../lib.js';
import { topbar, empty, spinner, userRow, followBtn, reportFlow, openChat } from '../components.js';
import { grid } from './explore.js';
import { musicChip, uploadMedia, pickFiles, player } from '../media.js';
import { pickMusic } from '../music.js';

export async function page(root, { username }) {
  setHTML(root, html`${topbar({ title: username, back: username !== state.me.username })}<div id="pf">${spinner()}</div>`);
  const { user: u } = await get('/users/' + encodeURIComponent(username));
  const mine = u.id === state.me.id;
  let tab = 'posts', postsCache = null, savedCache = null;
  const bar = $('.topbar', root); bar.querySelector('.title').textContent = u.username;
  if (mine) bar.querySelector('.row').innerHTML = html`<a class="icon-btn" href="#/settings" aria-label="Settings">${icon('sliders')}</a>`.toString();
  else bar.querySelector('.row').innerHTML = html`<button class="icon-btn" id="pm" aria-label="More">${icon('more')}</button>`.toString();

  const head = () => html`
    <section class="phead">
      <div class="prow">${avatar(u, 88, { ring: true })}
        <div class="stats"><div><b>${compact(u.counts.posts)}</b><small>posts</small></div>
          <a href="#/u/${u.username}/followers"><b>${compact(u.counts.followers)}</b><small>followers</small></a>
          <a href="#/u/${u.username}/following"><b>${compact(u.counts.following)}</b><small>following</small></a></div></div>
      <div class="pname"><h2 class="h2">${u.name}${u.age && u.onboarded !== false ? html`<span class="faint">, ${u.age}</span>` : ''}</h2>
        ${!mine && u.online ? html`<span class="live"><i></i>Active now</span>` : ''}</div>
      ${u.institute ? html`<p class="small muted">${u.institute} · ${u.dept} · ${u.year}</p>` : ''}
      ${u.bio ? html`<p class="bio">${richText(u.bio)}</p>` : ''}
      ${u.anthem ? html`<div style="margin-top:8px">${musicChip(u.anthem)}</div>` : ''}
      <div class="row pactions">${mine
        ? html`<a class="btn soft grow" href="#/edit">Edit profile</a><button class="btn soft grow" data-act="new-story">Add to story</button><a class="btn soft icon-only" href="#/saved" aria-label="Saved posts">${icon('bookmark', 'sm')}</a>`
        : html`<span id="fb" class="grow row">${followBtn(u, 'grow')}</span><button class="btn soft icon-only crush-btn" data-act="crush" data-user="${u.username}" data-on="0" aria-label="Secret crush" title="Secret crush">${icon('spark', 'sm')}</button><button class="btn soft grow" data-dm="${u.username}">${icon('comment', 'sm')} Message</button>`}</div>
    </section>
    <div class="tabs" role="tablist"><button class="on" data-tab="posts" role="tab">${icon('grid')}<span class="sr">Posts</span></button><button data-tab="about" role="tab">${icon('spark')}<span class="sr">Dating profile</span></button></div>
    <div id="tabbody"></div>`;
  setHTML($('#pf', root), head());
  const body = $('#tabbody', root);

  const showPosts = async () => {
    setHTML(body, spinner());
    postsCache ||= (await get(`/users/${encodeURIComponent(u.username)}/posts`)).posts;
    setHTML(body, postsCache.length ? grid(postsCache) : empty('camera', mine ? 'Share your first post' : 'No posts yet', mine ? 'Photos and videos you share appear here.' : '', mine ? html`<button class="btn primary" data-act="create">Create a post</button>` : ''));
  };
  const showAbout = () => {
    const none = !u.interests.length && !u.prompts.length && !u.photos.length;
    setHTML(body, none ? empty('spark', mine ? 'Complete your dating profile' : 'Nothing here yet', mine ? 'Add photos, prompts and interests so people get to know you.' : '', mine ? html`<a class="btn primary" href="#/edit">Edit profile</a>` : '') : html`<div class="about">
      ${u.photos.length ? html`<div class="about-photos">${u.photos.map(p => html`<img src="${p}" alt="" loading="lazy">`)}</div>` : ''}
      ${u.prompts.map(p => html`<div class="prompt"><small>${p.q}</small><p>${p.a}</p></div>`)}
      ${u.interests.length ? html`<div class="chips">${u.interests.map(i => html`<span class="chip">${i}</span>`)}</div>` : ''}
      ${u.spot ? html`<p class="small muted">${icon('pin', 'xs')} Usually at ${u.spot}</p>` : ''}</div>`);
  };
  const show = t => { tab = t; $$('.tabs button', root).forEach(b => b.classList.toggle('on', b.dataset.tab === t)); Promise.resolve((t === 'posts' ? showPosts : showAbout)()).catch(() => {}); };
  $('.tabs', root).addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); });
  show('posts');

  root.addEventListener('click', e => { const b = e.target.closest('[data-dm]'); if (b) openChat(b.dataset.dm); });
  const pm = $('#pm', root);
  if (pm) pm.onclick = () => menu([
    { label: 'Message', icon: 'comment', run: () => openChat(u.username) },
    { label: u.blocked ? 'Unblock' : 'Block', icon: 'ban', danger: true, run: async () => {
      if (u.blocked) { await del(`/users/${u.username}/block`); toast('Unblocked'); return location.reload(); }
      if (!await confirmBox({ title: `Block ${u.name}?`, text: 'You will no longer see each other, and any match or follow is removed.', ok: 'Block', danger: true })) return;
      await post(`/users/${u.username}/block`); toast('Blocked'); location.hash = '/'; } },
    { label: 'Report', icon: 'flag', danger: true, run: () => reportFlow('user', u.id) }]);
  return () => player.stop();
}

export async function people(root, { username, tab }) {
  const kind = tab === 'following' ? 'following' : 'followers';
  setHTML(root, html`${topbar({ title: username, back: true })}<div class="seg wide pad-x-s"><a class="${kind === 'followers' ? 'on' : ''}" href="#/u/${username}/followers">Followers</a><a class="${kind === 'following' ? 'on' : ''}" href="#/u/${username}/following">Following</a></div><div id="pl" class="pad-x">${spinner()}</div>`);
  const { users } = await get(`/users/${encodeURIComponent(username)}/${kind}`);
  setHTML($('#pl', root), users.length ? users.map(u => userRow(u)) : empty('users', kind === 'followers' ? 'No followers yet' : 'Not following anyone yet'));
}

export async function saved(root) {
  setHTML(root, html`${topbar({ title: 'Saved', back: true })}<div id="s">${spinner()}</div>`);
  const { posts } = await get('/saved');
  setHTML($('#s', root), posts.length ? grid(posts) : empty('bookmark', 'Nothing saved yet', 'Tap the bookmark on any post to keep it here. Only you can see this.'));
}

// ---------- editor ----------
export async function edit(root) {
  const cfg = state.config, me = { ...state.me };
  const d = { ...me, interestedIn: me.onboarded ? me.interestedIn : (me.gender ? me.interestedIn : ''), prompts: [...(me.prompts || [])], photos: [...(me.photos || [])], interests: [...(me.interests || [])], anthem: me.anthem || null };
  while (d.prompts.length < 3) d.prompts.push({ q: cfg.prompts[d.prompts.length], a: '' });
  const draw = () => {
    const inst = cfg.institutes.find(i => i.name === d.institute);
    setHTML(root, html`${topbar({ title: 'Edit profile', back: true, right: html`<button class="btn primary sm" id="save">Save</button>` })}
    <div class="edit-form pad col gap-lg">
      <div class="center"><button class="photo-drop round" id="ava" aria-label="Change photo">${d.avatar ? html`<img src="${d.avatar}" alt="">` : icon('camera', 'lg')}</button><div class="small muted" style="margin-top:6px">Profile photo</div></div>
      <div class="fld"><span>More photos for Discover <small>(up to 5)</small></span><div class="photo-row">${d.photos.map((p, i) => html`<div class="ph"><img src="${p}" alt=""><button data-rm="${i}" aria-label="Remove photo">${icon('x', 'xs')}</button></div>`)}${d.photos.length < 5 ? html`<button class="ph add" id="addp" aria-label="Add photo">${icon('plus')}</button>` : ''}</div></div>
      <label class="fld"><span>Name</span><input id="name" value="${d.name}" maxlength="60"></label>
      <label class="fld"><span>Username</span><input id="username" value="${d.username}" maxlength="24" autocapitalize="none"></label>
      <label class="fld"><span>Bio</span><textarea id="bio" rows="3" maxlength="300">${d.bio}</textarea></label>
      <div class="fld"><span>I am</span><div class="chips">${[['male', 'Man'], ['female', 'Woman'], ['nonbinary', 'Non-binary']].map(([v, l]) => html`<button type="button" class="chip ${d.gender === v ? 'on' : ''}" data-g="${v}">${l}</button>`)}</div></div>
      <div class="fld"><span>Show me</span><div class="chips">${[['male', 'Men'], ['female', 'Women'], ['everyone', 'Everyone']].map(([v, l]) => html`<button type="button" class="chip ${d.interestedIn === v ? 'on' : ''}" data-i="${v}">${l}</button>`)}</div></div>
      <label class="fld"><span>Institute</span><select id="inst"><option value="">Select</option>${cfg.institutes.map(i => html`<option value="${i.name}" ${i.name === d.institute ? 'selected' : ''}>${i.name}</option>`)}</select></label>
      <label class="fld"><span>Department</span><select id="dept"><option value="">Select</option>${(inst?.departments || []).map(x => html`<option ${x === d.dept ? 'selected' : ''}>${x}</option>`)}</select></label>
      <div class="fld"><span>Year</span><div class="chips">${cfg.years.map(y => html`<button type="button" class="chip ${d.year === y ? 'on' : ''}" data-y="${y}">${y}</button>`)}</div></div>
      <label class="fld"><span>Favourite spot</span><select id="spot"><option value="">None</option>${cfg.spots.map(x => html`<option ${x === d.spot ? 'selected' : ''}>${x}</option>`)}</select></label>
      <div class="fld"><span>Interests <small>(${d.interests.length}/12)</small></span><div class="chips">${cfg.interests.map(i => html`<button type="button" class="chip ${d.interests.includes(i) ? 'on' : ''}" data-t="${i}">${i}</button>`)}</div></div>
      <div class="fld"><span>Prompts</span>${d.prompts.map((p, i) => html`<div class="prompt-edit"><select data-pq="${i}">${cfg.prompts.map(q => html`<option ${q === p.q ? 'selected' : ''}>${q}</option>`)}</select><input data-pa="${i}" value="${p.a}" maxlength="160" placeholder="Your answer"></div>`)}</div>
      <div class="fld"><span>Profile song</span><button class="row-btn" id="song">${icon('music')}<span class="grow left">${d.anthem ? html`<b>${d.anthem.title}</b><br><small class="muted">${d.anthem.artist}</small>` : 'Choose a song'}</span>${icon('right', 'sm')}</button></div>
      <p class="form-error" id="err" hidden></p>
    </div>`);
  };
  draw();
  const read = () => { d.name = $('#name', root).value; d.username = $('#username', root).value; d.bio = $('#bio', root).value; d.spot = $('#spot', root).value; d.prompts.forEach((p, i) => { p.q = $(`[data-pq="${i}"]`, root).value; p.a = $(`[data-pa="${i}"]`, root).value; }); };
  root.addEventListener('click', async e => {
    const q = s => e.target.closest(s);
    if (q('[data-g]')) { read(); d.gender = q('[data-g]').dataset.g; return draw(); }
    if (q('[data-i]')) { read(); d.interestedIn = q('[data-i]').dataset.i; return draw(); }
    if (q('[data-y]')) { read(); d.year = q('[data-y]').dataset.y; return draw(); }
    if (q('[data-t]')) { read(); const v = q('[data-t]').dataset.t; if (d.interests.includes(v)) d.interests = d.interests.filter(x => x !== v); else if (d.interests.length < 12) d.interests.push(v); else toast('You can pick up to 12.'); return draw(); }
    if (q('[data-rm]')) { read(); d.photos.splice(+q('[data-rm]').dataset.rm, 1); return draw(); }
    if (q('#ava') || q('#addp')) {
      const isAva = !!q('#ava'); const [f] = await pickFiles({ accept: 'image/*' }); if (!f) return; read();
      try { toast('Uploading…'); const r = await uploadMedia(f); if (isAva) d.avatar = r.url; else d.photos.push(r.url); draw(); } catch (er) { toast(er.message, 'error'); }
    }
    if (q('#song')) { read(); const t = await pickMusic({ current: d.anthem }); if (t !== null) d.anthem = t || null; draw(); }
    if (q('#save')) {
      read(); const btn = q('#save'); btn.disabled = true; const err = $('#err', root); err.hidden = true;
      try {
        const payload = { name: d.name, username: d.username, bio: d.bio, avatar: d.avatar, photos: d.photos, interests: d.interests, anthem: d.anthem, prompts: d.prompts.filter(p => p.a.trim()) };
        if (d.gender) payload.gender = d.gender; if (d.interestedIn) payload.interestedIn = d.interestedIn;
        if (d.institute) payload.institute = d.institute; if (d.dept) payload.dept = d.dept; if (d.year) payload.year = d.year; payload.spot = d.spot || null;
        const r = await patch('/me', payload); Object.assign(state.me, r.user); toast('Profile saved'); location.hash = '/u/' + state.me.username;
      } catch (er) { err.textContent = er.message; err.hidden = false; btn.disabled = false; err.scrollIntoView({ block: 'center' }); }
    }
  });
  root.addEventListener('change', e => { if (e.target.id === 'inst') { read(); d.institute = e.target.value; d.dept = ''; draw(); } if (e.target.id === 'dept') d.dept = e.target.value; });
}
