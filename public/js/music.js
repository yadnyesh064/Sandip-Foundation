// Music picker: search real song previews, or upload your own audio, then choose where the song starts.
// Resolves with a track, false (remove music) or null (cancelled).
import { html, sheet, icon, esc, get, debounce, toast, uploadFile, setHTML } from './lib.js';
import { player, pickFiles, registerTrack } from './media.js';

const audioLength = url => new Promise(res => {
  const a = new Audio(); a.preload = 'metadata';
  const done = v => { a.src = ''; res(v); };
  a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : 0);
  a.onerror = () => done(0); setTimeout(() => done(0), 6000); a.src = url;
});
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function pickMusic({ current = null, skipStart = false } = {}) {
  return new Promise(resolve => {
    let chosen, token = 0;
    const m = sheet(html`
      <div class="sheet-head"><h3 class="h2">Add music</h3><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
      <div id="mbody">
        <form class="search-field" id="mf">${icon('search', 'sm')}<input id="mq" type="search" placeholder="Search songs or artists" autocomplete="off" enterkeyhint="search"></form>
        <div class="music-list" id="mres"></div>
        <div class="music-foot">
          <button class="btn soft" id="mup">${icon('plus', 'sm')} Upload your own audio</button>
          ${current ? html`<button class="btn ghost" id="mrm">Remove music</button>` : ''}
        </div>
      </div>`, { onClose: () => { player.stop(); resolve(chosen ?? null); } });
    chosen = undefined;
    const res = m.$('#mres'), input = m.$('#mq');
    const hint = (icon_, title, text) => setHTML(res, html`<div class="empty small-empty">${icon(icon_, 'lg')}<b>${title}</b><span>${text}</span></div>`);
    hint('music', 'Find a song', 'Search to hear a 30-second preview, then tap Use.');

    const render = tracks => {
      if (!tracks.length) return hint('search', 'No songs found', 'Try the song title or the artist name.');
      setHTML(res, html`${tracks.map((t, i) => html`
        <div class="track" data-i="${i}">
          <button class="track-play" data-p="${i}" aria-label="Preview ${t.title}"><img src="${t.artwork}" alt="" loading="lazy" onerror="this.remove()"><span>${icon('play', 'sm fill')}</span></button>
          <div class="grow" data-p="${i}"><div class="bold truncate">${t.title}</div><div class="small muted truncate">${t.artist}</div></div>
          <button class="btn primary sm" data-use="${i}">Use</button>
        </div>`)}`);
      res._tracks = tracks;
    };
    const run = async () => {
      const q = input.value.trim(), mine = ++token;
      if (q.length < 2) return hint('music', 'Find a song', 'Search to hear a 30-second preview, then tap Use.');
      setHTML(res, html`<div class="loading-row"><span class="spinner"></span> Searching</div>`);
      try { const r = await get('/music/search?q=' + encodeURIComponent(q)); if (mine === token) render(r.tracks); }
      catch (e) { if (mine === token) hint('globe', 'Search unavailable', e.message); }
    };
    const search = debounce(run, 350);
    input.addEventListener('input', search);
    m.$('#mf').addEventListener('submit', e => { e.preventDefault(); input.blur(); run(); });
    setTimeout(() => input.focus(), 250);

    // step 2: choose the part of the song to use
    const choosePart = async track => {
      player.stop();
      const body = m.$('#mbody');
      setHTML(body, html`<div class="loading-row"><span class="spinner"></span> Loading song</div>`);
      const len = track.source === 'upload' ? await audioLength(track.previewUrl) : 30;
      const max = Math.floor(len - 8); // keep at least 8 seconds to play
      if (skipStart || !(max >= 2)) { chosen = registerTrack({ ...track, startAt: 0 }); return m.close(); }
      let start = 0;
      setHTML(body, html`
        <div class="track" style="margin:6px 0 14px"><div class="track-play"><img src="${track.artwork || ''}" alt="" onerror="this.remove()"></div>
          <div class="grow"><div class="bold truncate">${track.title}</div><div class="small muted truncate">${track.artist}</div></div></div>
        <label class="fld"><span>Start the song at <b id="sv">0:00</b></span>
          <input type="range" id="ss" min="0" max="${max}" step="1" value="0" aria-label="Start time"></label>
        <p class="small muted">${track.source === 'upload' ? `Your file is ${fmt(len)} long.` : 'Previews are 30 seconds long.'} Drag, then listen.</p>
        <div class="music-foot"><button class="btn primary" id="sd">Use this part</button></div>`);
      const play = () => player.play({ ...track, startAt: start });
      const slider = m.$('#ss');
      slider.oninput = () => { start = +slider.value; m.$('#sv').textContent = fmt(start); };
      slider.onchange = play;
      m.$('#sd').onclick = () => { chosen = registerTrack({ ...track, startAt: start }); m.close(); };
      play();
    };

    res.addEventListener('click', e => {
      const p = e.target.closest('[data-p]'), u = e.target.closest('[data-use]');
      if (p) { const t = res._tracks[+p.dataset.p]; player.toggle(t); res.querySelectorAll('.track').forEach(r => r.classList.remove('on')); if (player.isCurrent(t)) p.closest('.track').classList.add('on'); }
      if (u) choosePart({ ...res._tracks[+u.dataset.use] });
    });
    m.$('#mup').onclick = async () => {
      const [file] = await pickFiles({ accept: 'audio/*,.mp3,.m4a,.wav,.ogg' });
      if (!file) return;
      const btn = m.$('#mup'); btn.disabled = true; btn.textContent = 'Uploading…';
      try {
        const r = await uploadFile(file);
        if (r.type !== 'audio') throw new Error('That file is not audio.');
        choosePart({ source: 'upload', title: file.name.replace(/\.[^.]+$/, '').slice(0, 60), artist: 'Original audio', previewUrl: r.url });
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; btn.textContent = 'Upload your own audio'; }
    };
    const rm = m.$('#mrm'); if (rm) rm.onclick = () => { chosen = false; m.close(); };
  });
}
