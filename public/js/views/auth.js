// Welcome (log in / sign up) and the profile setup wizard.
import { html, raw, icon, iconFill, state, post, patch, setHTML, toast, uploadFile, esc, $, $$, avatar } from '../lib.js';
import { uploadMedia, pickFiles } from '../media.js';

export function welcome(app, done) {
  let mode = 'login';
  const maxDob = new Date(Date.now() - state.config.minAge * 365.25 * 86400000).toISOString().slice(0, 10);
  const draw = () => {
    setHTML(app, html`
    <div class="welcome">
      <section class="hero" aria-hidden="false">
        <a class="wordmark xl" href="#/">${iconFill('spark')}sparks</a>
        <div class="hero-art" aria-hidden="true">
          <span class="stk s1">hey, you also like chai? ☕</span><span class="stk s2">${iconFill('spark', 'sm')} 94% match</span>
          <span class="stk s3">${icon('music', 'sm')} now playing</span><span class="stk s4">🔒 secret crush</span><span class="stk s5">Daily Spark</span></div>
        <div class="hero-copy">
          <h1 class="display">Meet people from ${state.config.campus}.</h1>
          <ul class="hero-points">
            <li>${icon('film', 'sm')}Moments that disappear after 24 hours</li>
            <li>${icon('music', 'sm')}Posts and stories with music and filters</li>
            <li>${icon('spark', 'sm')}Swipe, secret crushes, voice notes and a daily question</li>
          </ul>
        </div>
      </section>
      <section class="auth-card">
        <div class="seg" role="tablist">
          <button role="tab" class="${mode === 'login' ? 'on' : ''}" data-mode="login" aria-selected="${mode === 'login'}">Log in</button>
          <button role="tab" class="${mode === 'signup' ? 'on' : ''}" data-mode="signup" aria-selected="${mode === 'signup'}">Create account</button>
        </div>
        <form id="af" class="col gap-lg" novalidate>
          ${mode === 'signup' ? html`
            <label class="fld"><span>Full name</span><input name="name" autocomplete="name" required maxlength="60" placeholder="Aarav Sharma"></label>
            <label class="fld"><span>Username</span><input name="username" autocomplete="username" required maxlength="24" placeholder="aarav.s" autocapitalize="none" spellcheck="false"></label>
            <label class="fld"><span>Email</span><input name="email" type="email" autocomplete="email" required placeholder="you@college.edu"></label>
            <label class="fld"><span>Password</span><input name="password" type="password" autocomplete="new-password" required minlength="8" placeholder="At least 8 characters"></label>
            <label class="fld"><span>Date of birth</span><input name="dob" type="date" required max="${maxDob}" min="1950-01-01"><small>You must be ${state.config.minAge} or older. Your age is shown, your birthday is not.</small></label>`
          : html`
            <label class="fld"><span>Username or email</span><input name="login" autocomplete="username" required autocapitalize="none" spellcheck="false"></label>
            <label class="fld"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>`}
          ${mode === 'login' ? html`<div class="row" style="justify-content:space-between;gap:12px;flex-wrap:wrap"><button type="button" class="link small" id="forgot">Forgot password?</button>${state.config.emailVerification ? html`<button type="button" class="link small" id="otp">Email me a login code</button>` : ''}</div>` : ''}
          <p class="form-error" id="aerr" role="alert" hidden></p>
          <button class="btn primary block lg" id="asub">${mode === 'login' ? 'Log in' : 'Create account'}</button>
        </form>
        <p class="tiny faint center" style="margin-top:10px">By continuing you agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy policy</a>.</p>
        <p class="small muted center" style="margin-top:14px">${mode === 'login' ? 'New here?' : 'Already have an account?'}
          <button class="link" data-mode="${mode === 'login' ? 'signup' : 'login'}">${mode === 'login' ? 'Create an account' : 'Log in'}</button></p>
      </section>
    </div>`);
    $('#af input')?.focus({ preventScroll: true });
  };
  draw();
  app.onclick = e => { if (e.target.closest('#forgot')) return forgot(app, () => welcome(app, done)); if (e.target.closest('#otp')) return otpLogin(app, () => welcome(app, done), async () => { app.onclick = app.onsubmit = null; await done(); }); const b = e.target.closest('[data-mode]'); if (b && b.dataset.mode !== mode) { mode = b.dataset.mode; draw(); } };
  app.onsubmit = async e => {
    e.preventDefault();
    const f = e.target; if (f.id !== 'af') return;
    const data = Object.fromEntries(new FormData(f)), err = $('#aerr'), btn = $('#asub');
    err.hidden = true;
    if (!f.checkValidity()) { err.textContent = [...f.elements].find(x => x.validationMessage)?.validationMessage || 'Check the form.'; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'One moment…';
    try { await post(mode === 'login' ? '/auth/login' : '/auth/signup', data); app.onclick = app.onsubmit = null; await done(); }
    catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = mode === 'login' ? 'Log in' : 'Create account'; }
  };
}

// ---------- setup wizard ----------
export function setup(app, done) {
  const cfg = state.config, me = state.me;
  const d = {
    avatar: me.avatar, gender: me.gender, interestedIn: me.interestedIn === 'everyone' && !me.gender ? '' : me.interestedIn,
    institute: me.institute || '', dept: me.dept || '', year: me.year || '', spot: me.spot || '',
    interests: [...(me.interests || [])], bio: me.bio || '',
  };
  const steps = ['photo', 'about', 'campus', 'vibe'];
  let step = 0, uploading = false;
  const chip = (on, label, attrs) => html`<button type="button" class="chip ${on ? 'on' : ''}" ${raw(attrs)} aria-pressed="${on}">${label}</button>`;

  const body = () => {
    switch (steps[step]) {
      case 'photo': return html`
        <h1 class="h1">Add your photo</h1><p class="muted">People are more likely to match with a clear photo of your face.</p>
        <button type="button" class="photo-drop" id="pick" aria-label="Choose a photo">
          ${d.avatar ? html`<img src="${d.avatar}" alt="Your photo">` : html`${icon('camera', 'lg')}<span>Choose a photo</span>`}
          ${uploading ? html`<span class="spinner big"></span>` : ''}
        </button>`;
      case 'about': return html`
        <h1 class="h1">About you</h1>
        <div class="fld"><span>I am</span><div class="chips">${[['male', 'Man'], ['female', 'Woman'], ['nonbinary', 'Non-binary']].map(([v, l]) => chip(d.gender === v, l, `data-g="${v}"`))}</div></div>
        <div class="fld"><span>Show me</span><div class="chips">${[['male', 'Men'], ['female', 'Women'], ['everyone', 'Everyone']].map(([v, l]) => chip(d.interestedIn === v, l, `data-i="${v}"`))}</div></div>`;
      case 'campus': {
        const inst = cfg.institutes.find(i => i.name === d.institute);
        return html`
        <h1 class="h1">Your campus</h1><p class="muted">Used to show you people nearby. You can change it any time.</p>
        <label class="fld"><span>Institute</span><select id="inst"><option value="">Select</option>${cfg.institutes.map(i => html`<option value="${i.name}" ${i.name === d.institute ? 'selected' : ''}>${i.name} - ${i.full}</option>`)}</select></label>
        <label class="fld"><span>Department</span><select id="dept" ${inst ? '' : 'disabled'}><option value="">Select</option>${(inst?.departments || []).map(x => html`<option ${x === d.dept ? 'selected' : ''}>${x}</option>`)}</select></label>
        <div class="fld"><span>Year</span><div class="chips">${cfg.years.map(y => chip(d.year === y, y, `data-y="${y}"`))}</div></div>
        <label class="fld"><span>Favourite spot <small>(optional)</small></span><select id="spot"><option value="">Skip</option>${cfg.spots.map(x => html`<option ${x === d.spot ? 'selected' : ''}>${x}</option>`)}</select></label>`;
      }
      case 'vibe': return html`
        <h1 class="h1">Your vibe</h1><p class="muted">Pick up to 8 interests. They help us find people you will click with.</p>
        <div class="chips">${cfg.interests.map(i => chip(d.interests.includes(i), i, `data-t="${esc(i)}"`))}</div>
        <label class="fld"><span>Bio <small>(optional)</small></span><textarea id="bio" rows="3" maxlength="300" placeholder="Chai over coffee. Always up for a late-night canteen run.">${d.bio}</textarea></label>`;
    }
  };
  const valid = () => ({ photo: !!d.avatar && !uploading, about: !!d.gender && !!d.interestedIn, campus: !!(d.institute && d.dept && d.year), vibe: d.interests.length >= 1 }[steps[step]]);
  const draw = () => {
    setHTML(app, html`
    <div class="setup">
      <div class="setup-card">
        <div class="setup-top"><a class="wordmark" href="#/">${iconFill('spark')}sparks</a><button class="link small" id="skip">Do this later</button></div>
        <div class="progress" role="progressbar" aria-valuemin="1" aria-valuemax="${steps.length}" aria-valuenow="${step + 1}">${steps.map((_, i) => html`<i class="${i <= step ? 'on' : ''}"></i>`)}</div>
        <div class="col gap-lg setup-body">${body()}</div>
        <p class="form-error" id="serr" hidden></p>
        <div class="row setup-nav">
          ${step ? html`<button class="btn ghost" id="back">Back</button>` : ''}<span class="grow"></span>
          <button class="btn primary lg" id="next" ${valid() ? '' : 'disabled'}>${step === steps.length - 1 ? 'Finish' : 'Continue'}</button>
        </div>
      </div>
    </div>`);
  };
  draw();
  const refreshNext = () => { $('#next').disabled = !valid(); };
  app.onclick = async e => {
    const t = e.target;
    if (t.closest('#skip')) { sessionStorage.setItem('sparks.skipSetup', '1'); app.onclick = app.onchange = null; return done(); }
    if (t.closest('#back')) { step--; return draw(); }
    if (t.closest('#pick')) {
      const [f] = await pickFiles({ accept: 'image/*' }); if (!f) return;
      uploading = true; draw();
      try { const r = await uploadMedia(f); d.avatar = r.url; } catch (ex) { toast(ex.message, 'error'); }
      uploading = false; return draw();
    }
    const g = t.closest('[data-g]'), i = t.closest('[data-i]'), y = t.closest('[data-y]'), tg = t.closest('[data-t]');
    if (g) { d.gender = g.dataset.g; if (!d.interestedIn) d.interestedIn = { male: 'female', female: 'male', nonbinary: 'everyone' }[d.gender]; return draw(); }
    if (i) { d.interestedIn = i.dataset.i; return draw(); }
    if (y) { d.year = y.dataset.y; return draw(); }
    if (tg) {
      const v = tg.dataset.t;
      if (d.interests.includes(v)) d.interests = d.interests.filter(x => x !== v);
      else if (d.interests.length < 8) d.interests.push(v); else toast('You can pick up to 8.');
      tg.classList.toggle('on', d.interests.includes(v)); tg.setAttribute('aria-pressed', d.interests.includes(v)); return refreshNext();
    }
    if (t.closest('#next')) {
      const btn = $('#next'); btn.disabled = true;
      const payload = { photo: { avatar: d.avatar }, about: { gender: d.gender, interestedIn: d.interestedIn }, campus: { institute: d.institute, dept: d.dept, year: d.year, spot: d.spot || null }, vibe: { interests: d.interests, bio: $('#bio')?.value ?? d.bio } }[steps[step]];
      try {
        const r = await patch('/me', payload); Object.assign(state.me, r.user);
        if (step < steps.length - 1) { step++; draw(); } else { toast('Your profile is ready'); app.onclick = app.onchange = null; done(); }
      } catch (ex) { const er = $('#serr'); er.textContent = ex.message; er.hidden = false; btn.disabled = false; }
    }
  };
  app.onchange = e => {
    if (e.target.id === 'inst') { d.institute = e.target.value; d.dept = ''; draw(); }
    if (e.target.id === 'dept') { d.dept = e.target.value; refreshNext(); }
    if (e.target.id === 'spot') d.spot = e.target.value;
  };
}

// ---------- email verification ----------
export function verify(app, done) {
  let cooldown = 0, timer = null, sentOnce = false;
  const email = state.me.email;
  setHTML(app, html`
    <div class="setup"><div class="setup-card">
      <div class="setup-top"><a class="wordmark" href="#/">${iconFill('spark')}sparks</a><button class="link small" id="out">Log out</button></div>
      <div class="col gap-lg">
        <h1 class="h1">Check your email</h1>
        <p class="muted">We sent a 6-digit code to <b>${email}</b>. It can take a minute. Check spam if you do not see it.</p>
        <form id="vf" class="col gap-lg" novalidate>
          <label class="fld"><span>Verification code</span><input id="vc" class="code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" aria-label="6-digit code"></label>
          <p class="form-error" id="verr" role="alert" hidden></p>
          <button class="btn primary lg block" id="vgo" disabled>Verify</button>
        </form>
        <p class="small muted center">Did not get it? <button class="link" id="resend">Send a new code</button></p>
      </div></div></div>`);
  const err = $('#verr'), inp = $('#vc'), go = $('#vgo'), rs = $('#resend');
  const show = m => { err.textContent = m; err.hidden = !m; };
  inp.focus();
  inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 6); go.disabled = inp.value.length !== 6; if (inp.value.length === 6) $('#vf').requestSubmit(); });
  $('#vf').onsubmit = async e => {
    e.preventDefault(); if (go.disabled) return; show(''); go.disabled = true; go.textContent = 'Checking…';
    try { await post('/auth/verify', { code: inp.value }); toast('Email verified'); clearInterval(timer); done(); }
    catch (ex) { show(ex.message); go.disabled = false; go.textContent = 'Verify'; inp.select(); }
  };
  const tick = () => { rs.disabled = cooldown > 0; rs.textContent = cooldown > 0 ? `Send a new code (${cooldown}s)` : 'Send a new code'; };
  const startCooldown = () => { cooldown = 45; tick(); clearInterval(timer); timer = setInterval(() => { cooldown--; tick(); if (cooldown <= 0) clearInterval(timer); }, 1000); };
  rs.onclick = async () => { rs.disabled = true; try { await post('/auth/verify/send'); toast('New code sent'); startCooldown(); } catch (ex) { show(ex.message); rs.disabled = false; } };
  $('#out').onclick = async () => { clearInterval(timer); await post('/auth/logout'); state.me = null; location.reload(); };
  startCooldown();
  post('/auth/verify/send').catch(() => {}); // covers logins of accounts that never got a code; the server ignores it if one was just sent
}

// ---------- forgot password ----------
export function forgot(app, back) {
  let email = '';
  const frame = inner => setHTML(app, html`<div class="setup"><div class="setup-card"><div class="setup-top"><a class="wordmark" href="#/">${iconFill('spark')}sparks</a><button class="link small" id="fb">Back to log in</button></div><div class="col gap-lg">${inner}</div></div></div>`);
  const step1 = () => {
    frame(html`<h1 class="h1">Reset your password</h1><p class="muted">Enter the email you signed up with. We will send you a 6-digit code.</p>
      <form id="f1" class="col gap-lg" novalidate><label class="fld"><span>Email</span><input name="email" type="email" autocomplete="email" required value="${email}"></label>
      <p class="form-error" id="e1" role="alert" hidden></p><button class="btn primary lg block">Send code</button></form>`);
    $('#fb').onclick = back;
    $('#f1').onsubmit = async e => {
      e.preventDefault(); email = e.target.email.value.trim(); const er = $('#e1'); er.hidden = true;
      try { await post('/auth/forgot', { email }); step2(); } catch (ex) { er.textContent = ex.message; er.hidden = false; }
    };
  };
  const step2 = () => {
    frame(html`<h1 class="h1">Check your email</h1><p class="muted">If <b>${email}</b> has an account, a code is on its way. It expires in 10 minutes.</p>
      <form id="f2" class="col gap-lg" novalidate>
        <label class="fld"><span>6-digit code</span><input name="code" class="code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></label>
        <label class="fld"><span>New password</span><input name="password" type="password" autocomplete="new-password" minlength="8" placeholder="At least 8 characters"></label>
        <p class="form-error" id="e2" role="alert" hidden></p><button class="btn primary lg block">Set new password</button></form>
      <p class="small muted center"><button class="link" id="again">Use a different email</button></p>`);
    $('#fb').onclick = back; $('#again').onclick = step1;
    $('#f2').onsubmit = async e => {
      e.preventDefault(); const er = $('#e2'); er.hidden = true;
      try { await post('/auth/reset', { email, code: e.target.code.value, password: e.target.password.value }); toast('Password updated. Log in with it now.'); back(); }
      catch (ex) { er.textContent = ex.message; er.hidden = false; }
    };
  };
  step1();
}

// ---------- log in with a code sent to the email ----------
export function otpLogin(app, back, done) {
  let email = '';
  const frame = inner => setHTML(app, html`<div class="setup"><div class="setup-card"><div class="setup-top"><a class="wordmark" href="#/">${iconFill('spark')}sparks</a><button class="link small" id="ob">Back to log in</button></div><div class="col gap-lg setup-body">${inner}</div></div></div>`);
  const step1 = () => {
    frame(html`<h1 class="h1">Log in with a code</h1><p class="muted">No password needed. Enter your email and we will send you a 6-digit code.</p>
      <form id="o1" class="col gap-lg" novalidate><label class="fld"><span>Email</span><input name="email" type="email" autocomplete="email" required value="${email}"></label>
      <p class="form-error" id="oe1" role="alert" hidden></p><button class="btn primary lg block" id="os1">Send code</button></form>`);
    $('#ob').onclick = back; $('#o1').email.focus();
    $('#o1').onsubmit = async e => {
      e.preventDefault(); email = e.target.email.value.trim(); const er = $('#oe1'), b = $('#os1'); er.hidden = true; b.disabled = true;
      try { await post('/auth/otp/send', { email }); step2(); } catch (ex) { er.textContent = ex.message; er.hidden = false; b.disabled = false; }
    };
  };
  const step2 = () => {
    frame(html`<h1 class="h1">Check your email</h1><p class="muted">If <b>${email}</b> has an account, a code is on its way. It expires in 10 minutes.</p>
      <form id="o2" class="col gap-lg" novalidate>
        <label class="fld"><span>6-digit code</span><input name="code" class="code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></label>
        <p class="form-error" id="oe2" role="alert" hidden></p><button class="btn primary lg block" id="os2">Log in</button></form>
      <p class="small muted center"><button class="link" id="oresend">Send a new code</button> · <button class="link" id="oagain">Use a different email</button></p>`);
    $('#ob').onclick = back; $('#oagain').onclick = step1; $('#o2').code.focus();
    $('#oresend').onclick = async () => { try { await post('/auth/otp/send', { email }); toast('A new code is on its way.'); } catch (ex) { toast(ex.message, 'error'); } };
    $('#o2').onsubmit = async e => {
      e.preventDefault(); const er = $('#oe2'), b = $('#os2'); er.hidden = true; b.disabled = true;
      try { await post('/auth/otp/verify', { email, code: e.target.code.value }); await done(); }
      catch (ex) { er.textContent = ex.message; er.hidden = false; b.disabled = false; }
    };
  };
  step1();
}
