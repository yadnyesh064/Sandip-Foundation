// Discover: swipe deck, profile details, filters, likes-you and the match celebration.
import { html, raw, esc, icon, iconFill, state, get, post, sheet, modal, menu, toast, setHTML, avatar, plural, confirmBox, timeAgo, $, $$ } from '../lib.js';
import { topbar, empty, spinner, reportFlow } from '../components.js';
import { musicChip, player } from '../media.js';

const FKEY = 'sparks.filters';
const loadFilters = () => { try { return JSON.parse(localStorage.getItem(FKEY)) || {}; } catch { return {}; } };

export function matchModal(user, matchId) {
  const m = modal(html`<div class="match">
    <div class="match-faces">${avatar(state.me, 96)}${avatar(user, 96)}<i class="match-spark">${iconFill('spark')}</i></div>
    <h2 class="display match-title">It's a match</h2>
    <p class="muted">You and ${user.name} both liked each other.</p>
    <a class="btn primary lg block" href="#/chat/${matchId}" data-close>Say hello</a>
    <button class="btn ghost block" data-close>Keep swiping</button></div>`, { cls: 'match-ov' });
  m.el.querySelector('a')?.addEventListener('click', () => m.close());
}

export async function page(root) {
  if (!state.me.onboarded) {
    setHTML(root, html`${topbar({ title: 'Discover' })}${empty('spark', 'Finish your dating profile', 'Add a photo, your campus details and interests so we can show you people.', html`<a class="btn primary" href="#/setup">Finish profile</a>`)}`);
    return;
  }
  let filters = loadFilters(), cards = [], loading = false, busy = false, likedYou = [];
  setHTML(root, html`${topbar({ title: 'Discover', keep: true, right: html`<button class="icon-btn" id="boost" aria-label="Boost your profile">${icon('zap')}</button><button class="icon-btn rel" id="filt" aria-label="Filters">${icon('sliders')}<em class="badge dot" id="fdot" hidden></em></button>` })}
    <div id="ly"></div><div class="deck-wrap"><div class="deck" id="deck"></div>
    <div class="deck-actions" id="acts"><button class="act pass" data-d="pass" aria-label="Pass">${icon('x', 'lg')}</button><button class="act spark" data-d="super" aria-label="Send a Spark">${icon('spark', 'lg')}</button><button class="act like" data-d="like" aria-label="Like">${iconFill('heart', 'lg')}</button></div></div>`);
  const deck = $('#deck', root);
  const hasFilters = () => Object.values(filters).some(Boolean);
  $('#fdot', root).hidden = !hasFilters();

  const fetchMore = async () => {
    if (loading) return; loading = true;
    try {
      const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
      const { cards: more } = await get('/discover' + (qs ? '?' + qs : ''));
      const have = new Set(cards.map(c => c.id)); cards.push(...more.filter(c => !have.has(c.id)));
    } finally { loading = false; }
  };
  const loadLikes = async () => {
    try {
      likedYou = (await get('/likes-you')).users;
      setHTML($('#ly', root), likedYou.length ? html`<button class="ly" id="lybtn"><span class="stack">${likedYou.slice(0, 3).map(u => avatar(u, 30))}</span><span><b>${plural(likedYou.length, 'person', 'people')}</b> liked you</span>${icon('right', 'sm')}</button>` : '');
    } catch {}
  };

  const cardHtml = (c, top) => {
    const sh = c.shared || [];
    return html`<article class="dcard ${top ? 'top' : ''}" data-id="${c.id}" data-p="0" aria-label="${c.name}, ${c.age}">
      <div class="photo" style="background-image:url('${raw(esc(c.photos[0]))}')"></div>
      ${c.photos.length > 1 ? html`<div class="pbars">${c.photos.map((_, i) => html`<i class="${i ? '' : 'on'}"></i>`)}</div>` : ''}
      <div class="stamp s-like">Like</div><div class="stamp s-pass">Pass</div><div class="stamp s-spark">Spark</div>
      ${c.boosted ? html`<span class="tag-boost">${icon('zap', 'xs')} Boosted</span>` : c.likedYou ? html`<span class="tag-boost liked">${iconFill('heart', 'xs')} Likes you</span>` : ''}
      <div class="dinfo"><span class="compat-tag">${icon('spark', 'xs')} ${c.compat}% match</span><div class="dname display">${c.name.split(' ')[0]}<span>${c.age}</span></div>
        <div class="dmeta">${c.institute} · ${c.dept}</div><div class="dmeta">${c.year}${c.spot ? ' · ' + c.spot : ''}</div>
        ${c.bio ? html`<p class="dbio">${c.bio}</p>` : ''}
        <div class="chips tight">${sh.slice(0, 3).map(i => html`<span class="chip hot">${i}</span>`)}${c.interests.filter(i => !sh.includes(i)).slice(0, Math.max(0, 4 - sh.length)).map(i => html`<span class="chip glass">${i}</span>`)}</div></div>
      <button class="dopen" data-open aria-label="See full profile">${icon('up')}</button>
    </article>`;
  };
  const paint = () => {
    const top3 = cards.slice(0, 3);
    if (!top3.length) {
      setHTML(deck, loading ? spinner() : empty('compass', 'You have seen everyone for now', hasFilters() ? 'Try widening your filters, or check back later.' : 'New people join all the time. Check back soon, or explore posts in the meantime.',
        html`<div class="row" style="justify-content:center"><button class="btn primary" id="refresh">Refresh</button>${hasFilters() ? html`<button class="btn soft" id="clearf">Clear filters</button>` : html`<a class="btn soft" href="#/explore">Explore posts</a>`}</div>`));
      $('#acts', root).hidden = true; return;
    }
    $('#acts', root).hidden = false;
    setHTML(deck, html`${[...top3].reverse().map((c, i) => cardHtml(c, i === top3.length - 1))}`);
    $$('.dcard', deck).reverse().forEach((el, depth) => { if (depth) { el.style.transform = `scale(${1 - depth * .05}) translateY(${depth * 14}px)`; el.style.opacity = depth > 1 ? .6 : 1; } });
    wire($('.dcard.top', deck));
  };

  const decide = async (kind, el = $('.dcard.top', deck), vx = 0) => {
    if (busy || !el) return; busy = true;
    const c = cards[0];
    const out = { like: [window.innerWidth * 1.2, 0, 24], pass: [-window.innerWidth * 1.2, 0, -24], super: [0, -window.innerHeight, 0] }[kind];
    el.classList.add('leaving'); el.style.transform = `translate(${out[0]}px, ${out[1]}px) rotate(${out[2]}deg)`; el.style.opacity = 0;
    try {
      const r = await post('/swipe', { toId: c.id, kind });
      cards.shift(); setTimeout(paint, 220); if (cards.length < 5) fetchMore().then(() => { if (cards.length <= 3) paint(); });
      if (r.matched) setTimeout(() => matchModal(r.user, r.matchId), 260);
      if (kind !== 'pass') loadLikes();
    } catch (e) { toast(e.message, 'error'); el.classList.remove('leaving'); el.style.transform = ''; el.style.opacity = ''; }
    busy = false;
  };

  function wire(el) {
    if (!el) return;
    let sx = 0, sy = 0, dx = 0, dy = 0, down = false, moved = false;
    const stamps = { like: $('.s-like', el), pass: $('.s-pass', el), spark: $('.s-spark', el) };
    el.addEventListener('pointerdown', e => { if (busy || e.target.closest('[data-open]')) return; down = true; moved = false; sx = e.clientX; sy = e.clientY; el.setPointerCapture(e.pointerId); el.classList.remove('settle'); });
    el.addEventListener('pointermove', e => {
      if (!down) return; dx = e.clientX - sx; dy = e.clientY - sy;
      if (Math.abs(dx) + Math.abs(dy) > 8) moved = true;
      el.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
      const up = dy < -60 && Math.abs(dx) < 80;
      stamps.like.style.opacity = !up && dx > 0 ? Math.min(1, dx / 100) : 0; stamps.pass.style.opacity = !up && dx < 0 ? Math.min(1, -dx / 100) : 0; stamps.spark.style.opacity = up ? Math.min(1, -dy / 120) : 0;
    });
    const end = e => {
      if (!down) return; down = false;
      if (!moved) {
        const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, c = cards[0], p = +el.dataset.p;
        if (c.photos.length > 1 && (x < .3 || x > .7) && e.clientY - r.top < r.height * .6) setPhoto(el, c, x < .3 ? p - 1 : p + 1); else openDetails(c);
        return;
      }
      if (dx > 110) decide('like', el); else if (dx < -110) decide('pass', el); else if (dy < -140 && Math.abs(dx) < 100) decide('super', el);
      else { el.classList.add('settle'); el.style.transform = ''; Object.values(stamps).forEach(s => (s.style.opacity = 0)); }
      dx = dy = 0;
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    $('[data-open]', el).onclick = () => openDetails(cards[0]);
  }
  const setPhoto = (el, c, i) => {
    i = Math.max(0, Math.min(c.photos.length - 1, i)); el.dataset.p = i;
    $('.photo', el).style.backgroundImage = `url('${c.photos[i]}')`; $$('.pbars i', el).forEach((b, k) => b.classList.toggle('on', k === i));
  };

  function openDetails(c) {
    const sh = new Set(c.shared || []);
    const m = sheet(html`<div class="profile-sheet">
      <div class="ps-photos">${c.photos.map(p => html`<img src="${p}" alt="" loading="lazy">`)}</div>
      <div class="ps-body"><h2 class="display" style="font-size:2rem">${c.name}, ${c.age}</h2>
        <p class="muted">${c.institute} · ${c.dept} · ${c.year}</p>${c.spot ? html`<p class="small muted">${icon('pin', 'xs')} Usually at ${c.spot}</p>` : ''}
        ${c.bio ? html`<p class="ps-bio">${c.bio}</p>` : ''}
        ${c.anthem ? html`<div>${musicChip(c.anthem)}</div>` : ''}
        ${c.prompts.map(p => html`<div class="prompt"><small>${p.q}</small><p>${p.a}</p></div>`)}
        ${c.interests.length ? html`<div class="chips">${c.interests.map(i => html`<span class="chip ${sh.has(i) ? 'hot' : ''}">${i}</span>`)}</div>` : ''}
        <div class="row" style="margin-top:6px"><a class="btn ghost sm" href="#/u/${c.username}" data-close>View posts</a><button class="btn soft sm" data-act="crush" data-user="${c.username}" data-on="0">${icon('spark', 'sm')} Secret crush</button><span class="grow"></span><button class="btn ghost sm" id="more">${icon('more', 'sm')} Report or block</button></div>
      </div></div>`, { cls: 'tall flush', onClose: () => player.stop() });
    m.$('#more').onclick = () => menu([
      { label: 'Report', icon: 'flag', danger: true, run: () => reportFlow('user', c.id) },
      { label: 'Block', icon: 'ban', danger: true, run: async () => { if (!await confirmBox({ title: `Block ${c.name}?`, text: 'You will no longer see each other anywhere in the app.', ok: 'Block', danger: true })) return; await post(`/users/${c.username}/block`); cards = cards.filter(x => x.id !== c.id); m.close(); paint(); toast('Blocked'); } }]);
  }

  // buttons, keyboard, filters, boost, likes-you
  root.addEventListener('click', async e => {
    const d = e.target.closest('[data-d]'); if (d) return decide(d.dataset.d);
    if (e.target.closest('#refresh')) { cards = []; paint(); await fetchMore(); return paint(); }
    if (e.target.closest('#clearf')) { filters = {}; localStorage.removeItem(FKEY); $('#fdot', root).hidden = true; cards = []; paint(); await fetchMore(); return paint(); }
    if (e.target.closest('#boost')) { try { await post('/boost'); toast('Boost is on. You will be shown first for 30 minutes.'); } catch (er) { toast(er.message, 'error'); } }
    if (e.target.closest('#filt')) openFilters();
    if (e.target.closest('#lybtn')) openLikes();
  });
  const key = e => { if (e.target.closest('input, textarea, select') || document.querySelector('.ov')) return; if (e.key === 'ArrowLeft') decide('pass'); if (e.key === 'ArrowRight') decide('like'); if (e.key === 'ArrowUp') decide('super'); };
  document.addEventListener('keydown', key);

  function openFilters() {
    const cfg = state.config, f = { ...filters };
    const m = sheet(html`<div class="sheet-head"><h3 class="h2">Filters</h3><button class="icon-btn" data-close>${icon('x')}</button></div>
      <div class="col gap-lg">
        <div class="fld"><span>Age <output id="ao"></output></span><div class="row"><input type="range" id="amin" min="18" max="45" value="${f.minAge || 18}" aria-label="Minimum age"><input type="range" id="amax" min="18" max="45" value="${f.maxAge || 45}" aria-label="Maximum age"></div></div>
        <label class="fld"><span>Institute</span><select id="finst"><option value="">Any</option>${cfg.institutes.map(i => html`<option ${f.institute === i.name ? 'selected' : ''}>${i.name}</option>`)}</select></label>
        <label class="fld"><span>Year</span><select id="fyear"><option value="">Any</option>${cfg.years.map(y => html`<option ${f.year === y ? 'selected' : ''}>${y}</option>`)}</select></label>
        <label class="fld"><span>Shared interest</span><select id="fint"><option value="">Any</option>${cfg.interests.map(y => html`<option ${f.interest === y ? 'selected' : ''}>${y}</option>`)}</select></label>
        <div class="row"><button class="btn ghost grow" id="freset">Reset</button><button class="btn primary grow" id="fapply">Show results</button></div></div>`);
    const ao = m.$('#ao'), amin = m.$('#amin'), amax = m.$('#amax');
    const lab = () => { if (+amin.value > +amax.value) amin.value = amax.value; ao.textContent = `${amin.value} - ${amax.value}${+amax.value === 45 ? '+' : ''}`; }; lab(); amin.oninput = amax.oninput = lab;
    m.$('#freset').onclick = () => { filters = {}; localStorage.removeItem(FKEY); m.close(); reload(); };
    m.$('#fapply').onclick = () => {
      filters = { minAge: +amin.value > 18 ? +amin.value : '', maxAge: +amax.value < 45 ? +amax.value : '', institute: m.$('#finst').value, year: m.$('#fyear').value, interest: m.$('#fint').value };
      localStorage.setItem(FKEY, JSON.stringify(filters)); m.close(); reload();
    };
  }
  async function reload() { cards = []; $('#fdot', root).hidden = !hasFilters(); setHTML(deck, spinner()); await fetchMore(); paint(); }

  function openLikes() {
    const m = sheet(html`<div class="sheet-head"><h3 class="h2">Liked you</h3><button class="icon-btn" data-close>${icon('x')}</button></div><div class="sheet-body">${likedYou.map(u => html`
      <div class="user-row">${avatar(u, 48)}<div class="grow"><b>${u.name}</b>, ${u.age}<br><small class="muted">${u.spark ? 'Sent you a Spark' : 'Liked your profile'}</small></div>
      <button class="btn soft sm" data-pass="${u.id}">Pass</button><button class="btn primary sm" data-like="${u.id}">Like back</button></div>`)}</div>`);
    m.el.addEventListener('click', async e => {
      const l = e.target.closest('[data-like]'), p = e.target.closest('[data-pass]'); if (!l && !p) return;
      const id = +(l || p).dataset[l ? 'like' : 'pass'];
      try { const r = await post('/swipe', { toId: id, kind: l ? 'like' : 'pass' }); likedYou = likedYou.filter(u => u.id !== id); cards = cards.filter(c => c.id !== id); m.close(); loadLikes(); paint(); if (r.matched) setTimeout(() => matchModal(r.user, r.matchId), 250); }
      catch (er) { toast(er.message, 'error'); }
    });
  }

  setHTML(deck, spinner());
  loadLikes();
  await fetchMore(); paint();
  return () => { document.removeEventListener('keydown', key); player.stop(); };
}
