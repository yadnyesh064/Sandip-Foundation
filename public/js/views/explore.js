// Explore: search people and tags, browse popular posts; hashtag pages.
import { html, raw, icon, iconFill, get, setHTML, debounce, avatar, compact, $, esc } from '../lib.js';
import { topbar, empty, spinner, userRow, infinite } from '../components.js';
import { mediaTag } from '../media.js';

export const tile = p => html`<a class="tile" href="#/post/${p.id}" aria-label="Open post by ${p.author.username}">
  ${p.media[0].type === 'video' ? raw(`<video src="${esc(p.media[0].url)}#t=0.1" muted playsinline preload="metadata"></video>`) : mediaTag(p.media[0], { cls: 'cover', ratio: false, autoplay: false })}
  <span class="tile-flags">${p.media.length > 1 ? icon('grid', 'sm') : p.media[0].type === 'video' ? icon('film', 'sm') : ''}</span>
  <span class="tile-hover">${iconFill('heart', 'sm')} ${compact(p.likes)} ${icon('comment', 'sm')} ${compact(p.comments)}</span></a>`;
export const grid = posts => html`<div class="grid">${posts.map(tile)}</div>`;

export const switcher = on_ => html`<div class="seg wide" role="tablist"><a class="${on_ === 'explore' ? 'on' : ''}" href="#/explore">Explore</a><a class="${on_ === 'campus' ? 'on' : ''}" href="#/campus">Campus</a></div>`;

export async function page(root) {
  setHTML(root, html`${topbar({ title: 'Explore' })}
    <div class="pad-x">${switcher('explore')}
    <label class="search-field big">${icon('search', 'sm')}<input id="q" type="search" placeholder="Search people and #tags" autocomplete="off" enterkeyhint="search"></label></div>
    <div id="out">${spinner()}</div><div id="sentinel"></div>`);
  const out = $('#out', root), q = $('#q', root);
  let offset = 0, stop = null, seq = 0;
  const loadGrid = async first => {
    const d = await get('/explore?offset=' + offset); offset += d.posts.length;
    if (first) setHTML(out, d.posts.length ? html`<div class="grid" id="g"></div>` : empty('grid', 'Nothing to explore yet', 'Posts from people on campus will appear here.'));
    if (d.posts.length) $('#g', root).insertAdjacentHTML('beforeend', d.posts.map(p => tile(p).toString()).join(''));
    return d.more;
  };
  const showGrid = () => { offset = 0; stop?.(); const s = $('#sentinel', root); loadGrid(true).then(m => { if (m) stop = infinite(s, () => loadGrid(false)); }); };
  showGrid();
  q.addEventListener('input', debounce(async () => {
    const term = q.value.trim(), my = ++seq; stop?.();
    if (!term) return showGrid();
    setHTML(out, spinner());
    const d = await get('/search?q=' + encodeURIComponent(term)).catch(() => null); if (my !== seq || !d) return;
    setHTML(out, d.users.length || d.tags.length ? html`
      <div class="pad-x">${d.tags.map(t => html`<a class="user-row" href="#/tag/${t.tag}"><span class="tag-ico">#</span><div class="grow"><div class="bold">#${t.tag}</div><div class="small muted">${t.n} ${t.n === 1 ? 'post' : 'posts'}</div></div></a>`)}
      ${d.users.map(u => userRow(u, { sub: u.name }))}</div>` : empty('search', 'No results', `Nothing matches “${term}”. Check the spelling or try a username.`));
  }, 280));
}

export async function tag(root, { tag: t }) {
  setHTML(root, html`${topbar({ title: '#' + t, back: true })}<div id="o">${spinner()}</div>`);
  const d = await get('/tags/' + encodeURIComponent(t));
  setHTML($('#o', root), d.posts.length ? html`<p class="small muted pad-x" style="margin:12px 0">${d.posts.length} ${d.posts.length === 1 ? 'post' : 'posts'}</p>${grid(d.posts)}` : empty('search', 'No posts with this tag yet'));
}
