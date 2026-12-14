// Music picker: search real song previews, or upload your own audio. Resolves with a track or null.
import { html, sheet, icon, esc, get, debounce, toast, uploadFile, setHTML, act } from './lib.js';
import { player, pickFiles, registerTrack } from './media.js';

export function pickMusic({ current = null } = {}) {
  return new Promise(resolve => {
    let chosen;
    const m = sheet(html`
      <div class="sheet-head"><h3 class="h2">Add music</h3><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div>
      <label class="search-field">${icon('search', 'sm')}<input id="mq" type="search" placeholder="Search songs or artists" autocomplete="off" enterkeyhint="search"></label>
      <div class="music-list" id="mres"></div>
      <div class="music-foot">
        <button class="btn soft" id="mup">${icon('plus', 'sm')} Upload your own audio</button>
        ${current ? html`<button class="btn ghost" id="mrm">Remove music</button>` : ''}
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
          <div class="grow"><div class="bold truncate">${t.title}</div><div class="small muted truncate">${t.artist}</div></div>
          <button class="btn primary sm" data-use="${i}">Use</button>
        </div>`)}`);
      res._tracks = tracks;
    };
    const search = debounce(async () => {
      const q = input.value.trim();
      if (q.length < 2) return hint('music', 'Find a song', 'Search to hear a 30-second preview, then tap Use.');
      setHTML(res, html`<div class="loading-row"><span class="spinner"></span> Searching</div>`);
      try { render((await get('/music/search?q=' + encodeURIComponent(q))).tracks); }
      catch (e) { hint('globe', 'Search unavailable', e.message); }
    }, 350);
    input.addEventListener('input', search);
    setTimeout(() => input.focus(), 250);

    res.addEventListener('click', e => {
      const p = e.target.closest('[data-p]'), u = e.target.closest('[data-use]');
      if (p) { const t = res._tracks[+p.dataset.p]; player.toggle(t); res.querySelectorAll('.track').forEach(r => r.classList.remove('on')); if (player.isCurrent(t)) p.closest('.track').classList.add('on'); }
      if (u) { chosen = registerTrack({ ...res._tracks[+u.dataset.use] }); m.close(); }
    });
    m.$('#mup').onclick = async () => {
      const [file] = await pickFiles({ accept: 'audio/*' });
      if (!file) return;
      const btn = m.$('#mup'); btn.disabled = true; btn.textContent = 'Uploading…';
      try {
        const r = await uploadFile(file);
        if (r.type !== 'audio') throw new Error('That file is not audio.');
        chosen = registerTrack({ source: 'upload', title: file.name.replace(/\.[^.]+$/, '').slice(0, 60), artist: 'Original audio', previewUrl: r.url });
        m.close();
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; btn.textContent = 'Upload your own audio'; }
    };
    const rm = m.$('#mrm'); if (rm) rm.onclick = () => { chosen = false; m.close(); };
  });
}
