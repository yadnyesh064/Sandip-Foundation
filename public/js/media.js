// Media helpers: filters, image compression, upload pipeline, one-at-a-time audio player.
import { html, raw, esc, icon, uploadFile, toast, state, emit, on } from './lib.js';

// ---------- filters ----------
export const PRESETS = [
  { id: 'normal', name: 'Original', css: '' },
  { id: 'sunkiss', name: 'Sunkissed', css: 'sepia(.22) saturate(1.45) contrast(1.08) brightness(1.08)' },
  { id: 'clarity', name: 'Clarity', css: 'contrast(1.22) saturate(1.12) brightness(1.02)' },
  { id: 'chai', name: 'Chai', css: 'sepia(.38) saturate(1.25) hue-rotate(-12deg) contrast(1.05)' },
  { id: 'dusk', name: 'Dusk', css: 'hue-rotate(-18deg) saturate(1.25) brightness(.96) sepia(.14) contrast(1.06)' },
  { id: 'neon', name: 'Neon', css: 'saturate(1.9) contrast(1.15) hue-rotate(8deg) brightness(1.03)' },
  { id: 'pop', name: 'Pop', css: 'contrast(1.35) saturate(1.5) brightness(1.02)' },
  { id: 'fade', name: 'Faded', css: 'contrast(.86) brightness(1.1) saturate(.82) sepia(.08)' },
  { id: 'frost', name: 'Frost', css: 'hue-rotate(14deg) saturate(.92) brightness(1.1) contrast(.96)' },
  { id: 'retro', name: 'Retro', css: 'sepia(.5) contrast(.92) brightness(1.06) saturate(1.3)' },
  { id: 'mono', name: 'Mono', css: 'grayscale(1) contrast(1.05)' },
  { id: 'noir', name: 'Noir', css: 'grayscale(1) contrast(1.35) brightness(.9)' },
];
export const presetById = id => PRESETS.find(p => p.id === id) || PRESETS[0];

// Turn a stored filter {preset,b,c,s,w,f,v} into CSS. Stored values are numbers only, so this is safe.
export function filterCss(f) {
  if (!f) return 'none';
  const parts = [presetById(f.preset).css];
  if (f.b !== 100) parts.push(`brightness(${f.b / 100})`);
  if (f.c !== 100) parts.push(`contrast(${f.c / 100})`);
  if (f.s !== 100) parts.push(`saturate(${f.s / 100})`);
  if (f.w) parts.push(`sepia(${Math.abs(f.w) / 120}) hue-rotate(${f.w > 0 ? -f.w * .35 : -f.w * 1.1}deg)`);
  if (f.f) parts.push(`contrast(${1 - f.f / 320}) brightness(${1 + f.f / 600})`);
  return parts.filter(Boolean).join(' ') || 'none';
}
export const defaultFilter = () => ({ preset: 'normal', b: 100, c: 100, s: 100, w: 0, f: 0, v: 0 });
export const filterIsPlain = f => !f || (f.preset === 'normal' && f.b === 100 && f.c === 100 && f.s === 100 && !f.w && !f.f && !f.v);
export const filterStyle = f => `--filter:${filterCss(f)};--vig:${f?.v ? f.v / 100 : 0}`;

// one media element with its filter and vignette applied
export function mediaTag(m, { cls = '', ratio = true, autoplay = true, controls = false } = {}) {
  const style = filterStyle(m.filter) + (ratio && m.ratio ? `;aspect-ratio:${m.ratio}` : '');
  const el = m.type === 'video'
    ? `<video src="${esc(m.url)}" playsinline muted loop preload="metadata" ${autoplay ? 'data-autoplay' : ''} ${controls ? 'controls' : ''}></video>`
    : `<img src="${esc(m.url)}" alt="" loading="lazy" draggable="false">`;
  return raw(`<div class="mw ${cls}" style="${style}">${el}</div>`);
}

// ---------- image compression ----------
export async function prepareImage(file, maxSide = 1600, quality = .86) {
  if (!/^image\//.test(file.type) || file.type === 'image/gif') return { blob: file, ratio: await ratioOfImage(file) };
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) {
    if (/jpe?g|png|webp/.test(file.type)) return { blob: file, ratio: await ratioOfImage(file) };
    throw new Error('This photo format is not supported by your browser. Take a screenshot of it or save it as JPG.');
  }
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
  return { blob, ratio: c.width / c.height };
}
const ratioOfImage = file => new Promise(res => { const i = new Image(); i.onload = () => res(i.width / i.height); i.onerror = () => res(1); i.src = URL.createObjectURL(file); });
export const videoMeta = file => new Promise(res => {
  const v = document.createElement('video'); v.preload = 'metadata';
  v.onloadedmetadata = () => { res({ duration: v.duration, ratio: v.videoWidth / v.videoHeight || 1 }); URL.revokeObjectURL(v.src); };
  v.onerror = () => res({ duration: 0, ratio: 1 }); v.src = URL.createObjectURL(file);
});

// uploads a picked File, compressing images first. Returns {url, type, ratio}.
export async function uploadMedia(file, onProgress) {
  if (/^video\//.test(file.type)) {
    const meta = await videoMeta(file);
    if (meta.duration > 90) throw new Error('Videos can be up to 90 seconds long.');
    const r = await uploadFile(file, onProgress);
    return { url: r.url, type: 'video', ratio: Math.min(2, Math.max(.5, meta.ratio)) };
  }
  if (!/^image\//.test(file.type)) throw new Error('Choose a photo or a video.');
  const { blob, ratio } = await prepareImage(file);
  const r = await uploadFile(blob, onProgress);
  return { url: r.url, type: 'image', ratio: Math.min(2, Math.max(.5, ratio)) };
}

export function pickFiles({ accept = 'image/*,video/*', multiple = false, capture } = {}) {
  return new Promise(resolve => {
    // The input must live in the DOM: mobile Safari/Chrome can garbage-collect a detached input
    // before the picker closes, and then "change" never fires.
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept; input.multiple = multiple; if (capture) input.capture = capture;
    input.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;width:1px;height:1px';
    // No "window got focus, so give up" timer: slow phones deliver "change" seconds after focus returns,
    // and the chosen song or photo was silently thrown away.
    const finish = files => { input.remove(); resolve(files); };
    input.addEventListener('change', () => finish([...input.files]), { once: true });
    input.addEventListener('cancel', () => finish([]), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

// ---------- audio: one track plays at a time ----------
const audio = new Audio();
audio.loop = true; audio.preload = 'auto';
let current = null;
export const player = {
  get track() { return current; },
  get playing() { return !!current && !audio.paused; },
  async play(track) {
    if (!track) return;
    if (current && current.previewUrl === track.previewUrl && audio.paused && (current.startAt || 0) === (track.startAt || 0)) { if (track.clipLen) current = track; await audio.play().catch(() => {}); emit('audio', { track: current, playing: true }); return; }
    audio.src = track.previewUrl; current = track;
    audio.currentTime = track.startAt || 0;
    try {
      const starting = audio.play();
      emit('audio', { track, playing: true }); // show the pause button right away, even while the song is still loading
      await starting;
    }
    catch (e) {
      // Picking another song (or pausing) while this one loads rejects with AbortError. That is not a failure.
      if (current !== track || e.name === 'AbortError') return;
      current = null; emit('audio', { track: null, playing: false });
      toast(e.name === 'NotAllowedError' ? 'Tap again to play the music.' : 'This song could not be played. Try another one.', 'error');
    }
  },
  pause() { audio.pause(); emit('audio', { track: current, playing: false }); },
  stop() { audio.pause(); current = null; emit('audio', { track: null, playing: false }); },
  toggle(track) { return this.playing && current?.previewUrl === track.previewUrl ? this.pause() : this.play(track); },
  set muted(v) { audio.muted = v; },
  get muted() { return audio.muted; },
  isCurrent: t => !!current && current.previewUrl === t.previewUrl && !audio.paused,
};
// Mobile browsers only allow audio that was started by a tap. Stories and posts start music after an
// async fetch, so on the very first tap anywhere we "unlock" the shared element with a silent clip.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=';
let unlocked = false;
function unlockAudio() {
  if (unlocked) return; unlocked = true;
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach(ev => document.removeEventListener(ev, unlockAudio, true));
  if (current) return;
  audio.src = SILENCE; audio.muted = true;
  // If a real song was started while the silent clip was loading, leave it alone.
  audio.play().then(() => { audio.muted = false; if (current) return; audio.pause(); audio.removeAttribute('src'); audio.load(); }).catch(() => { audio.muted = false; });
}
['pointerdown', 'touchend', 'click', 'keydown'].forEach(ev => document.addEventListener(ev, unlockAudio, true));
// a track with clipLen repeats only that part of the song
audio.addEventListener('timeupdate', () => {
  if (!current?.clipLen) return;
  const from = current.startAt || 0;
  if (audio.currentTime >= from + current.clipLen || audio.currentTime < from - 1) audio.currentTime = from;
});
audio.addEventListener('ended', () => emit('audio', { track: current, playing: false }));
on('audio', () => document.querySelectorAll('[data-music]').forEach(el => {
  const url = el.dataset.music; el.classList.toggle('playing', !!current && current.previewUrl === url && !audio.paused);
}));

// Compact "now playing" chip used on posts, stories and profiles.
export function musicChip(m, { cls = '' } = {}) {
  if (!m) return '';
  registerTrack(m);
  const art = m.artwork ? `<img src="${esc(m.artwork)}" alt="" loading="lazy" onerror="this.remove()">` : `<span class="art-fallback">${icon('music', 'sm')}</span>`;
  return raw(`<button class="music-chip ${cls}" data-act="toggle-music" data-music="${esc(m.previewUrl)}" aria-label="Play ${esc(m.title)} by ${esc(m.artist)}">
    <i class="art">${art}</i><span class="eq" aria-hidden="true"><b></b><b></b><b></b></span>
    <span class="mt"><span class="truncate">${esc(m.title)}</span><small class="truncate">${esc(m.artist)}</small></span></button>`);
}
// a track is stored in the DOM by url; keep a registry so clicks can find the full object
const registry = new Map();
export const registerTrack = t => { if (t) registry.set(t.previewUrl, t); return t; };
export const trackByUrl = u => registry.get(u);
