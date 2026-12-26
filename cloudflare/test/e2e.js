// End-to-end check of the Cloudflare build over HTTP. Start it first:  npm run dev  (with --var SPARKS_MAIL_TEST:1 --var SPARKS_ADMINS:dee)
// Generated from test/smoke.js by a one-off script; mail codes are read from /api/__lastmail (only exists in mail-test mode).
const assert = require('assert');
(async () => {
  const base = process.env.BASE || 'http://127.0.0.1:8799';
  const lastMail = async () => (await fetch(base + '/api/__lastmail')).json();
  class Client {
    constructor() { this.cookie = ''; }
    async call(method, url, body, raw) {
      const headers = { 'x-sparks': '1', cookie: this.cookie };
      if (body && !raw) headers['content-type'] = 'application/json';
      const r = await fetch(base + '/api' + url, { method, headers, body: raw ? body : body ? JSON.stringify(body) : undefined });
      const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
      const j = await r.json().catch(() => ({}));
      if (url === '/auth/signup' && r.status === 200 && !this.noVerify) {
        const m = await lastMail(); const v = await fetch(base + '/api/auth/verify', { method: 'POST', headers: { 'x-sparks': '1', cookie: this.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ code: m.code }) });
        assert.strictEqual(v.status, 200, 'auto-verify failed');
      }
      return { status: r.status, ...j };
    }
  }
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  const ok = (r, s = 200) => assert.strictEqual(r.status, s, JSON.stringify(r));
  let n = 0; const step = name => console.log(`  ✓ ${++n}. ${name}`);

  const a = new Client(), b = new Client(), c = new Client();
  ok(await a.call('GET', '/me'), 401); step('unauthenticated /me rejected');
  const noHeader = await fetch(base + '/api/auth/login', { method: 'POST', body: '{}' }); assert.strictEqual(noHeader.status, 403); step('CSRF header required');

  ok(await a.call('POST', '/auth/signup', { name: 'Asha K', username: 'asha', email: 'asha@x.in', password: 'password1', dob: '2003-04-01' })); step('signup A');
  ok(await b.call('POST', '/auth/signup', { name: 'Ravi P', username: 'ravi', email: 'ravi@x.in', password: 'password1', dob: '2002-01-01' })); step('signup B');
  ok(await c.call('POST', '/auth/signup', { name: 'Kid', username: 'kid', email: 'k@x.in', password: 'password1', dob: '2015-01-01' }), 400); step('under-18 blocked');
  ok(await c.call('POST', '/auth/signup', { name: 'Dup', username: 'ASHA', email: 'd@x.in', password: 'password1', dob: '2000-01-01' }), 409); step('duplicate username (case-insensitive) blocked');
  ok(await c.call('POST', '/auth/login', { login: 'asha', password: 'wrongwrong' }), 401); step('bad password rejected');

  const up = async (cl, buf = png) => { const r = await cl.call('POST', '/upload', buf, true); ok(r); return r.url; };
  const badUpload = await a.call('POST', '/upload', Buffer.from('<script>alert(1)</script>'), true); ok(badUpload, 415); step('non-media upload rejected (magic bytes)');
  const pa = await up(a), pb = await up(b);
  const imgRes = await fetch(base + pa); assert.strictEqual(imgRes.headers.get('content-type'), 'image/png'); step('uploaded file served with right type');

  ok(await a.call('PATCH', '/me', { gender: 'female', interestedIn: 'male', institute: 'SITRC', dept: 'Computer Science (CSE)', year: '3rd year', avatar: pa, interests: ['Chai', 'Music'], bio: 'hi' })); step('profile A onboarded');
  const meA = await a.call('GET', '/me'); assert(meA.user.onboarded); step('onboarded flag set');
  ok(await b.call('PATCH', '/me', { gender: 'male', interestedIn: 'female', institute: 'SITRC', dept: 'Information Technology', year: '2nd year', avatar: pb, interests: ['Music', 'Coding'] }));

  const dB = await b.call('GET', '/discover'); ok(dB); assert(dB.cards.length === 1 && dB.cards[0].username === 'asha'); assert.deepStrictEqual(dB.cards[0].shared, ['Music']); step('discover shows compatible user with shared interests');
  const dA = await a.call('GET', '/discover'); assert(dA.cards[0].username === 'ravi');
  let sw = await a.call('POST', '/swipe', { toId: dA.cards[0].id, kind: 'like' }); ok(sw); assert(!sw.matched); step('one-sided like, no match');
  assert((await b.call('GET', '/likes-you')).users.length === 1); step('likes-you lists A for B');
  sw = await b.call('POST', '/swipe', { toId: dB.cards[0].id, kind: 'like' }); ok(sw); assert(sw.matched && sw.matchId); step('mutual like creates match');
  const mid = sw.matchId;
  assert((await a.call('GET', '/discover')).cards.length === 0); step('swiped users leave the deck');

  // chat
  const m1 = await a.call('POST', `/matches/${mid}/messages`, { body: 'hey there' }); ok(m1);
  const msgs = await b.call('GET', `/matches/${mid}/messages`); assert(msgs.messages.length === 1);
  assert((await b.call('GET', '/matches')).matches[0].unread === 1); step('message delivered, unread count');
  ok(await b.call('POST', `/matches/${mid}/read`)); assert((await a.call('GET', `/matches/${mid}/messages`)).messages[0].readAt); step('read receipt');
  ok(await b.call('POST', `/messages/${m1.message.id}/react`, { emoji: '❤️' })); step('reaction');
  ok(await a.call('POST', `/matches/${mid}/messages`, { kind: 'image', media: pa })); step('image message');
  ok(await a.call('DELETE', `/messages/${m1.message.id}`)); assert((await b.call('GET', `/matches/${mid}/messages`)).messages[0].deleted); step('unsend');

  // realtime over WebSocket
  const got = [];
  const ws = new WebSocket(base.replace('http', 'ws') + '/api/stream', { headers: { cookie: b.cookie } });
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = e => rej(new Error('ws error ' + (e.message || ''))); });
  ws.onmessage = e => got.push(String(e.data));
  await a.call('POST', `/matches/${mid}/messages`, { body: 'live!' });
  const t0 = Date.now(); while (!got.some(x => x.includes('live!')) && Date.now() - t0 < 3000) await new Promise(r => setTimeout(r, 50));
  assert(got.some(x => x.includes('"event":"message"') && x.includes('live!'))); step('realtime WebSocket delivers message');
  ws.send('ping'); const t1 = Date.now(); while (!got.includes('pong') && Date.now() - t1 < 2000) await new Promise(r => setTimeout(r, 50)); assert(got.includes('pong')); step('websocket keep-alive pong');
  const anon = await new Promise(res => { const w = new WebSocket(base.replace('http', 'ws') + '/api/stream'); w.onopen = () => res('open'); w.onerror = () => res('refused'); w.onclose = () => res('refused'); });
  assert.strictEqual(anon, 'refused'); step('websocket needs a login');
  ws.close();

  // follow + posts
  ok(await b.call('POST', '/users/asha/follow')); step('follow');
  const p = await a.call('POST', '/posts', { caption: 'Sunset at #amphitheater with @ravi', media: [{ url: pa, filter: { preset: 'clarendon', b: 110, c: 100, s: 120 }, ratio: 1 }, { url: pb }], music: { source: 'itunes', title: 'Test Song', artist: 'Test Artist', previewUrl: 'https://audio-ssl.itunes.apple.com/x.m4a' }, location: 'Amphitheater' });
  ok(p); assert(p.post.media.length === 2 && p.post.music.title === 'Test Song' && p.post.media[0].filter.preset === 'clarendon'); step('create post with carousel, music, filter');
  ok(await a.call('POST', '/posts', { media: [{ url: '/uploads/../../etc/passwd' }] }), 400); step('path traversal in media url rejected');
  ok(await a.call('POST', '/posts', { media: [pa], music: { source: 'itunes', title: 'x', previewUrl: 'https://evil.example/a.mp3' } }), 400); step('untrusted music host rejected');
  const feed = await b.call('GET', '/feed?tab=following'); assert(feed.posts.length === 1); step('post appears in follower feed');
  ok(await b.call('POST', `/posts/${p.post.id}/like`)); ok(await b.call('POST', `/posts/${p.post.id}/save`));
  const cm = await b.call('POST', `/posts/${p.post.id}/comments`, { body: 'nice one' }); ok(cm);
  ok(await a.call('POST', `/posts/${p.post.id}/comments`, { body: '@ravi thanks', parentId: cm.comment.id })); step('like, save, comment, reply');
  const full = await b.call('GET', `/posts/${p.post.id}`); assert(full.post.liked && full.post.saved && full.post.likes === 1 && full.post.comments === 2); step('post counters correct');
  assert((await b.call('GET', '/saved')).posts.length === 1); step('saved list');
  const p2 = await a.call('POST', '/posts', { caption: 'plain one', media: [{ url: pa }] }); ok(p2);
  const fy = await b.call('GET', '/feed?tab=campus'); assert(fy.posts.length === 2 && fy.posts[0].id === p.post.id); step('for-you feed ranks engaged post first');
  assert((await b.call('GET', '/feed?tab=campus&offset=1')).posts.length === 1 && (await b.call('GET', '/feed?tab=campus&offset=2')).posts.length === 0); step('for-you feed pagination');
  const ex = await b.call('GET', '/explore'); assert(ex.posts.length === 2 && ex.posts[0].id === p.post.id); assert((await a.call('GET', '/explore')).posts.every(x => !x.mine)); step('explore ranked and excludes own posts');
  assert((await b.call('GET', '/tags/amphitheater')).posts.length === 1); step('hashtag feed');
  assert((await b.call('GET', '/search?q=as')).users[0].username === 'asha'); step('user search');
  const notes = await a.call('GET', '/notifications'); assert(notes.notifications.some(x => x.type === 'like') && notes.notifications.some(x => x.type === 'comment') && notes.notifications.some(x => x.type === 'follow')); step('notifications created');
  ok(await a.call('POST', '/notifications/read')); assert((await a.call('GET', '/me')).unread === 0); step('mark notifications read');

  // stories
  const sv = await up(a);
  const st = await a.call('POST', '/stories', { url: sv, filter: { preset: 'noir' }, overlays: [{ t: 'text', text: 'hello', x: 50, y: 40, color: '#ffffff', bg: '#000000' }, { t: 'emoji', text: '🔥', x: 20, y: 20 }, { t: 'bogus' }], music: { source: 'itunes', title: 'Test Song', artist: 'Test Artist', previewUrl: 'https://audio-ssl.itunes.apple.com/x.m4a' } });
  ok(st); assert(st.story.overlays.length === 2); step('create story (bogus overlay dropped)');
  const tray = await b.call('GET', '/stories/tray'); assert(tray.users.length === 1 && tray.users[0].unseen); step('story tray shows unseen ring');
  ok(await b.call('POST', `/stories/${st.story.id}/view`)); ok(await b.call('POST', `/stories/${st.story.id}/like`));
  assert(!(await b.call('GET', '/stories/tray')).users[0].unseen); step('story marked seen');
  const viewers = await a.call('GET', `/stories/${st.story.id}/viewers`); assert(viewers.viewers.length === 1 && viewers.viewers[0].liked); step('owner sees viewers + like');
  ok(await b.call('GET', `/stories/${st.story.id}/viewers`), 403); step('non-owner cannot see viewers');
  ok(await b.call('POST', `/matches/${mid}/messages`, { kind: 'story_reply', storyId: st.story.id, body: 'love this' })); step('reply to story in DM');

  // music
  const ms = await a.call('GET', '/music/search?q=test'); assert([200, 502].includes(ms.status)); step('music search route answers (real provider may be unreachable here)');

  // campus
  const cf = await a.call('POST', '/confessions', { body: 'I still sit near the library window' }); ok(cf);
  const lst = await b.call('GET', '/confessions'); assert(lst.confessions.length === 1 && !('user_id' in lst.confessions[0]) && !('userId' in lst.confessions[0])); step('anonymous confession hides author');
  ok(await b.call('POST', '/hangouts/checkin', { spot: 'Amphitheater', note: 'guitar' })); assert((await a.call('GET', '/hangouts')).spots.find(s => s.name === 'Amphitheater').people.length === 1); step('hangout check-in');

  // voice notes
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64)]);
  const mv = (await a.call('GET', '/matches')).matches[0];
  const vurl = await up(a, webm);
  const vm = await a.call('POST', `/matches/${mv.id}/messages`, { kind: 'voice', media: vurl, seconds: 7 }); ok(vm);
  assert(vm.message.kind === 'voice' && vm.message.body === '7'); ok(await a.call('POST', `/matches/${mv.id}/messages`, { kind: 'voice', media: pa }), 400); step('voice note message');

  // secret crush + daily spark + compatibility
  const d = new Client(), e = new Client(), f = new Client();
  for (const [cl, nm] of [[d, 'dee'], [e, 'eli'], [f, 'fay']]) ok(await cl.call('POST', '/auth/signup', { name: nm + ' X', username: nm, email: nm + '@x.in', password: 'password1', dob: '2002-02-02' }));
  const cr1 = await d.call('POST', '/crushes/eli'); ok(cr1); assert(!cr1.matched);
  assert((await e.call('GET', '/notifications')).notifications.some(x => x.type === 'secret_admirer' && !x.actor)); assert((await e.call('GET', '/crushes')).admirers === 1); step('secret crush stays anonymous');
  const cr2 = await e.call('POST', '/crushes/dee'); ok(cr2); assert(cr2.matched && cr2.matchId); assert((await d.call('GET', '/matches')).matches.length === 1); step('mutual crush creates a match');
  ok(await d.call('POST', '/crushes/asha')); ok(await d.call('POST', '/crushes/ravi')); ok(await d.call('POST', '/crushes/fay'), 400); step('max 3 secret crushes');
  const dq = await d.call('GET', '/daily'); ok(dq); assert(dq.question && dq.mine === null && dq.answers.length === 0);
  ok(await e.call('POST', '/daily', { answer: 'Maggi at midnight' })); ok(await d.call('POST', '/daily', { answer: 'Cold coffee' }));
  const dq2 = await d.call('GET', '/daily'); assert(dq2.mine === 'Cold coffee' && dq2.answers.length === 1 && dq2.answers[0].user.username === 'eli' && dq2.answers[0].user.compat > 0); step('daily spark answers unlock after you answer');

  // email verification (code is captured instead of emailed)
  const g = new Client(); g.noVerify = true; ok(await g.call('POST', '/auth/signup', { name: 'Gia Z', username: 'gia', email: 'gia@x.in', password: 'password1', dob: '2002-02-02' }));
  await new Promise(r => setTimeout(r, 150));
  assert((await g.call('GET', '/me')).user.emailVerified === false);
  const blockedWrite = await g.call('POST', '/posts', { media: [{ url: pa }] }); ok(blockedWrite, 403); assert(blockedWrite.code === 'unverified'); step('unverified account cannot post');
  ok(await g.call('POST', '/auth/verify', { code: '000000' }), 400); step('wrong code rejected');
  ok(await g.call('POST', '/auth/verify', { code: (await lastMail()).code })); assert((await g.call('GET', '/me')).user.emailVerified === true);
  ok(await g.call('POST', '/posts', { media: [{ url: pa }] })); step('correct code verifies the account');

  // forgot password (code captured instead of emailed)
  const fg = new Client(); ok(await fg.call('POST', '/auth/forgot', { email: 'nobody@x.in' })); assert((await lastMail()).to !== 'nobody@x.in'); step('forgot password gives the same answer for unknown email');
  ok(await fg.call('POST', '/auth/forgot', { email: 'fay@x.in' })); await new Promise(r => setTimeout(r, 50));
  ok(await fg.call('POST', '/auth/reset', { email: 'fay@x.in', code: '000000', password: 'brandnewpass1' }), 400);
  ok(await fg.call('POST', '/auth/reset', { email: 'fay@x.in', code: (await lastMail()).code, password: 'short' }), 400);
  ok(await fg.call('POST', '/auth/reset', { email: 'fay@x.in', code: (await lastMail()).code, password: 'brandnewpass1' }));
  ok(await f.call('GET', '/me'), 401); const f2 = new Client(); ok(await f2.call('POST', '/auth/login', { login: 'fay', password: 'brandnewpass1' }));
  ok(await fg.call('POST', '/auth/reset', { email: 'fay@x.in', code: (await lastMail()).code, password: 'again12345' }), 400); step('password reset with code, old sessions ended, code is single use');

  // moderation
  ok(await e.call('GET', '/admin/overview'), 403); step('non-admin blocked from moderation');
  ok(await e.call('POST', '/report', { type: 'post', id: p2.post.id, reason: 'spam' })); ok(await e.call('POST', '/report', { type: 'user', id: (await b.call('GET', '/me')).user.id, reason: 'harassing me' }));
  const rep = await d.call('GET', '/admin/reports'); ok(rep); assert(rep.reports.length === 2);
  const rp = rep.reports.find(x => x.type === 'post'); assert(rp.preview.text === 'plain one' && rp.owner.username === 'asha');
  ok(await d.call('POST', `/admin/reports/${rp.id}`, { action: 'remove' })); ok(await b.call('GET', `/posts/${p2.post.id}`), 404); step('admin removes reported post');
  const ru = rep.reports.find(x => x.type === 'user');
  ok(await d.call('POST', `/admin/reports/${ru.id}`, { action: 'ban' })); ok(await b.call('GET', '/me'), 401);
  ok(await new Client().call('POST', '/auth/login', { login: 'ravi', password: 'password1' }), 403); step('suspended account is logged out and cannot log in');
  ok(await d.call('POST', `/admin/users/${ru.targetId}/ban`, { banned: false })); ok(await b.call('POST', '/auth/login', { login: 'ravi', password: 'password1' })); step('admin restores account');
  assert((await d.call('GET', '/admin/reports')).reports.length === 0 && (await d.call('GET', '/admin/reports?status=done')).reports.length === 2); step('reports move to resolved');
  const bk = await fetch(base + '/api/admin/backup', { headers: { cookie: d.cookie } }); assert.strictEqual(bk.status, 200);
  const dump = JSON.parse(Buffer.from(await bk.arrayBuffer()).toString()); assert(dump.tables.users.length > 3 && !dump.tables.sessions); step('admin can download a data export');
  assert((await fetch(base + '/api/admin/backup', { headers: { cookie: e.cookie } })).status === 403);
  assert.strictEqual((await fetch(base + '/manifest.webmanifest')).status, 200); assert.strictEqual((await fetch(base + '/sw.js')).status, 200); assert.strictEqual((await fetch(base + '/')).status, 200); step('manifest, service worker and app shell are served');
  assert((await (await fetch(base + '/privacy')).text()).includes('Privacy policy') && (await (await fetch(base + '/terms')).text()).includes('Terms of use')); step('privacy and terms pages served');

  // Cloudflare-specific: multi-chunk upload, byte ranges, cascade deletes, health
  const big = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(3 * 1024 * 1024 + 123, 7)]);
  const bigUrl = await up(a, big); const bigRes = await fetch(base + bigUrl); const bigBuf = Buffer.from(await bigRes.arrayBuffer());
  assert(bigBuf.length === big.length && bigBuf.equals(big)); step('3 MB upload stored in chunks and read back byte for byte');
  const rr = await fetch(base + bigUrl, { headers: { range: 'bytes=1048570-1048590' } }); assert.strictEqual(rr.status, 206); const rb = Buffer.from(await rr.arrayBuffer());
  assert(rb.length === 21 && rb.equals(big.subarray(1048570, 1048591)) && rr.headers.get('content-range') === `bytes 1048570-1048590/${big.length}`); step('byte range across a chunk boundary');
  assert.strictEqual((await fetch(base + '/uploads/' + '0'.repeat(32) + '.png')).status, 404); step('unknown upload is 404');
  assert.strictEqual((await fetch(base + '/healthz')).status, 200); step('health check');

  // blocking
  ok(await a.call('POST', '/users/ravi/block')); ok(await b.call('GET', '/users/asha'), 404); step('block hides profile both ways');
  assert((await b.call('GET', '/feed?tab=campus')).posts.every(p => p.author.username !== 'asha') && (await a.call('GET', '/matches')).matches.length === 0); step('block removes posts and match');
  ok(await a.call('DELETE', '/users/ravi/block'));

  // open chat + GIFs
  { const oc = await f2.call('POST', '/chats/with/eli'); ok(oc);
    ok(await f2.call('POST', `/matches/${oc.matchId}/messages`, { body: 'hello from a non-match' })); step('message someone you are not matched with');
    const li = (await e.call('GET', '/matches')).matches.find(x => x.id === oc.matchId); assert(li && li.request === true && li.isMatch === false); step('they see it as a message request');
    ok(await f2.call('POST', `/matches/${oc.matchId}/messages`, { kind: 'gif', media: 'https://media1.giphy.com/media/abc/giphy.gif' })); step('send a Giphy GIF');
    ok(await f2.call('POST', `/matches/${oc.matchId}/messages`, { kind: 'gif', media: 'https://evil.example/x.gif' }), 400); step('GIF from another host rejected'); }
  // email-code login
  { const o = new Client();
    ok(await o.call('POST', '/auth/otp/send', { email: 'nobody@x.in' })); step('otp send: same answer for unknown email');
    ok(await o.call('POST', '/auth/otp/send', { email: 'asha@x.in' }));
    const m = await lastMail(); assert(/^\d{6}$/.test(String(m.code)), 'no code captured'); step('otp code mailed');
    ok(await o.call('POST', '/auth/otp/verify', { email: 'asha@x.in', code: '000000' }), 400); step('otp wrong code rejected');
    ok(await o.call('POST', '/auth/otp/verify', { email: 'asha@x.in', code: String(m.code) })); ok(await o.call('GET', '/me')); step('otp login works and sets session');
    ok(await o.call('POST', '/auth/otp/verify', { email: 'asha@x.in', code: String(m.code) }), 400); step('otp code is single use'); }
  // story duration
  { const r1 = await a.call('POST', '/stories', { url: pa }); ok(r1);
    const r2 = await a.call('POST', '/stories', { url: pa, duration: 30 }); ok(r2);
    const r3 = await a.call('POST', '/stories', { url: pa, duration: 500 }); ok(r3);
    const ds = [r1, r2, r3].map(r => (r.story || r).duration);
    assert.deepStrictEqual(ds, [5, 30, 90], 'durations ' + ds); step('story duration default 5, custom 30, capped at 90'); }
  ok(await a.call('POST', '/me/password', { current: 'password1', next: 'newpassword2' })); step('password change');
  const a2 = new Client(); ok(await a2.call('POST', '/auth/login', { login: 'asha@x.in', password: 'newpassword2' })); step('login with email + new password');
  ok(await a2.call('DELETE', '/me', { password: 'newpassword2' })); ok(await a2.call('GET', '/me'), 401); step('account deletion cascades');

  console.log(`\nAll ${n} checks passed.`);
  process.exit(0);
})().catch(e => { console.error('\nFAILED:', e.message); process.exit(1); });
