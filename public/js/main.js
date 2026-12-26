// App boot, router, shell and realtime connection.
import { html, raw, icon, iconFill, state, emit, on, get, post, setHTML, toast, act, avatar, closeAllOverlays, esc, $ } from './lib.js';
import { player } from './media.js';
import './components.js';
import * as auth from './views/auth.js';
import * as feed from './views/feed.js';
import * as explore from './views/explore.js';
import * as discover from './views/discover.js';
import * as chat from './views/chat.js';
import * as notifications from './views/notifications.js';
import * as profile from './views/profile.js';
import * as campus from './views/campus.js';
import * as settings from './views/settings.js';
import * as love from './views/love.js';
import * as admin from './views/admin.js';
import { openStories } from './views/stories.js';
import { openCreateMenu } from './views/create.js';

const app = document.getElementById('app');

// ---------- routes ----------
const routes = [
  ['/', feed.home, 'home'],
  ['/explore', explore.page, 'explore'],
  ['/tag/:tag', explore.tag, 'explore'],
  ['/campus', campus.page, 'campus'],
  ['/daily', love.daily, 'home'],
  ['/crushes', love.crushes, 'discover'],
  ['/discover', discover.page, 'discover'],
  ['/chats', chat.list, 'chats'],
  ['/chat/:id', chat.thread, 'chats'],
  ['/notifications', notifications.page, 'notifications'],
  ['/u/:username', profile.page, p => (p.username === state.me.username ? 'profile' : '')],
  ['/u/:username/:tab', profile.people, p => (p.username === state.me.username ? 'profile' : '')],
  ['/post/:id', feed.single, 'home'],
  ['/saved', profile.saved, 'profile'],
  ['/edit', profile.edit, 'profile'],
  ['/settings', settings.page, 'profile'],
  ['/admin', admin.page, 'profile'],
].map(([p, fn, nav]) => ({ re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn, nav }));

let cleanup = null, shellReady = false, currentNav = '';
const needsVerify = () => state.config?.emailVerification && state.me && state.me.emailVerified === false;
const path = () => (location.hash.slice(1) || '/').split('?')[0];
export const navigate = to => { if (location.hash === '#' + to) route(); else location.hash = to; };

async function route() {
  if (!state.me) return renderAuth();
  const p = path();
  if (needsVerify()) { shellReady = false; closeAllOverlays(); return auth.verify(app, async () => { await refreshMe(); shellReady = false; navigate(state.me.onboarded ? '/' : '/setup'); }); }
  if (p === '/setup') { shellReady = false; closeAllOverlays(); return auth.setup(app, () => { shellReady = false; navigate('/'); }); }
  if (!shellReady) buildShell();
  const m = routes.map(r => ({ r, x: r.re.exec(p) })).find(o => o.x);
  const root = $('#view');
  if (typeof cleanup === 'function') { try { cleanup(); } catch {} }
  cleanup = null;
  if (!m) { setHTML(root, html`<div class="empty page-empty">${icon('compass', 'lg')}<b>Page not found</b><a class="btn soft" href="#/">Go home</a></div>`); return; }
  window.scrollTo(0, 0);
  root.className = 'content'; // views can add classes
  const params = Object.fromEntries(Object.entries(m.x.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]));
  setNav(typeof m.r.nav === 'function' ? m.r.nav(params) : m.r.nav);
  try { cleanup = (await m.r.fn(root, params)) || null; }
  catch (e) { setHTML(root, html`<div class="empty page-empty">${icon('globe', 'lg')}<b>${e.status === 404 ? 'Not available' : 'Could not load this page'}</b><span>${e.message}</span><button class="btn soft" onclick="location.reload()">Try again</button></div>`); }
}
window.addEventListener('hashchange', () => { closeAllOverlays(); route(); });

function renderAuth() {
  shellReady = false; closeSSE();
  auth.welcome(app, async () => { await refreshMe(); openSSE(); const to = needsVerify() ? '/' : state.me.onboarded ? '/' : '/setup'; if (location.hash === '#' + to) route(); else location.hash = to; });
}

// ---------- shell ----------
const NAV = [
  { id: 'home', label: 'Home', ico: 'home', href: '#/' },
  { id: 'explore', label: 'Explore', ico: 'search', href: '#/explore', desktopOnly: true },
  { id: 'discover', label: 'Discover', ico: 'spark', href: '#/discover' },
  { id: 'create', label: 'Create', ico: 'plus', act: 'create' },
  { id: 'chats', label: 'Chats', ico: 'comment', href: '#/chats', badge: 'chats' },
  { id: 'notifications', label: 'Notifications', ico: 'heart', href: '#/notifications', badge: 'notes', desktopOnly: true },
  { id: 'campus', label: 'Campus', ico: 'pin', href: '#/campus', desktopOnly: true },
  { id: 'profile', label: 'Profile', ico: 'user', href: () => '#/u/' + state.me.username },
];
function buildShell() {
  shellReady = true;
  const me = state.me;
  const link = n => `href="${typeof n.href === 'function' ? n.href() : n.href}"`;
  setHTML(app, html`
    <div class="shell has-rail">
      <nav class="sidebar" aria-label="Main">
        <a class="wordmark" href="#/">${iconFill('spark')}sparks</a>
        ${NAV.map(n => n.act
          ? html`<button class="nav-item" data-act="${n.act}">${icon(n.ico)}<span>${n.label}</span></button>`
          : html`<a class="nav-item" data-nav="${n.id}" ${raw(link(n))}>${icon(n.ico)}<span>${n.label}</span>${n.badge ? html`<em class="badge" data-badge="${n.badge}" hidden></em>` : ''}</a>`)}
        <a class="nav-item push" data-nav="settings" href="#/settings">${icon('sliders')}<span>Settings</span></a>
      </nav>
      <main class="main"><div id="view" class="content"></div></main>
      <aside class="rail" id="rail"></aside>
    </div>
    <nav class="bottomnav" aria-label="Main">
      ${NAV.filter(n => !n.desktopOnly).map(n => n.act
        ? html`<button class="create" data-act="${n.act}" aria-label="Create"><span>${icon('plus')}</span></button>`
        : html`<a data-nav="${n.id}" ${raw(link(n))} aria-label="${n.label}">${n.id === 'profile' ? avatar(me, 28) : icon(n.ico)}${n.badge ? html`<em class="badge dot" data-badge="${n.badge}" hidden></em>` : ''}</a>`)}
    </nav>`);
  updateBadges();
  feed.renderRail($('#rail'));
}
function setNav(id) {
  currentNav = id;
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === id));
}
export function updateBadges() {
  document.querySelectorAll('[data-badge]').forEach(b => {
    const n = b.dataset.badge === 'chats' ? state.unreadChats : state.unread;
    b.hidden = !n; b.textContent = b.classList.contains('dot') ? '' : n > 99 ? '99+' : n;
  });
  document.title = (state.unread + state.unreadChats ? `(${state.unread + state.unreadChats}) ` : '') + (state.config?.appName || 'Sparks Rizz');
}
on('badges', updateBadges);

act({
  create: () => openCreateMenu(),
  'open-story': (el, e) => { e.stopPropagation(); openStories(el.dataset.user); },
  'toggle-music': async (el, e) => {
    e.stopPropagation();
    const { trackByUrl } = await import('./media.js');
    const t = trackByUrl(el.dataset.music); if (t) player.toggle(t);
  },
  logout: async () => { await post('/auth/logout'); state.me = null; closeSSE(); player.stop(); route(); },
});
on('unauthorized', () => { state.me = null; route(); });

// ---------- realtime ----------
let es = null;
function openSSE() {
  closeSSE();
  es = new EventSource('/api/stream');
  const fwd = name => es.addEventListener(name, e => emit('rt:' + name, JSON.parse(e.data)));
  ['message', 'message_sync', 'message_update', 'typing', 'read', 'unmatch'].forEach(fwd);
  es.addEventListener('notification', e => {
    const n = JSON.parse(e.data); state.unread++; updateBadges(); emit('rt:notification', n);
  });
  es.addEventListener('match', e => { emit('rt:match', JSON.parse(e.data)); });
  es.onopen = () => emit('rt:open');
}
const closeSSE = () => { if (es) es.close(); es = null; };
on('rt:message', ({ message, from }) => {
  const inThread = location.hash === '#/chat/' + message.matchId && document.visibilityState === 'visible';
  if (!inThread) { state.unreadChats++; updateBadges(); if (currentNav !== 'chats') toast(`${from.name}: ${message.kind === 'image' ? 'Sent a photo' : message.kind === 'voice' ? 'Voice note' : message.kind === 'text' || message.kind === 'story_reply' ? message.body.slice(0, 70) : 'Sent something'}`); }
});

export async function refreshMe() {
  const d = await get('/me');
  state.me = d.user; state.unread = d.unread; state.unreadChats = d.unreadChats;
  updateBadges();
}

// ---------- theme ----------
export function setTheme(t) {
  try { t === 'system' ? localStorage.removeItem('sparks.theme') : localStorage.setItem('sparks.theme', t); } catch {}
  if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
}

// ---------- boot ----------
(async function boot() {
  try {
    state.config = await get('/config');
    document.title = state.config.appName;
    try { await refreshMe(); } catch (e) { if (e.status !== 401) throw e; }
  } catch (e) {
    setHTML(app, html`<div class="empty page-empty" style="min-height:100dvh">${icon('globe', 'lg')}<b>Can't reach the server</b><span>${e.message}</span><button class="btn primary" onclick="location.reload()">Try again</button></div>`);
    return;
  }
  if (state.me && !needsVerify() && !state.me.onboarded && !sessionStorage.getItem('sparks.skipSetup')) location.hash = '/setup';
  if (state.me) openSSE();
  route();
}());
on('rt:match', async ({ matchId, user }) => { const { matchModal } = await import('./views/discover.js'); matchModal(user, matchId); });

// installable app + offline shell (needs HTTPS or localhost)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
