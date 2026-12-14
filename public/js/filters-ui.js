// Filter picker + fine-tune sliders shared by the post and story composers.
import { html, raw, esc, icon, setHTML } from './lib.js';
import { PRESETS, filterCss, defaultFilter, filterIsPlain } from './media.js';

const SLIDERS = [
  { k: 'b', label: 'Brightness', min: 60, max: 140, def: 100 },
  { k: 'c', label: 'Contrast', min: 60, max: 140, def: 100 },
  { k: 's', label: 'Saturation', min: 0, max: 200, def: 100 },
  { k: 'w', label: 'Warmth', min: -50, max: 50, def: 0 },
  { k: 'f', label: 'Fade', min: 0, max: 100, def: 0 },
  { k: 'v', label: 'Vignette', min: 0, max: 100, def: 0 },
];

// Renders into `box`. Returns { set(thumb, filter) } so the caller can switch the active media.
export function mountFilterEditor(box, { thumb, filter, onChange, dark = false }) {
  let f = { ...defaultFilter(), ...(filter || {}) }, tab = 'filters', img = thumb;
  const draw = () => {
    setHTML(box, html`
      <div class="fe ${dark ? 'dark' : ''}">
        <div class="fe-tabs" role="tablist">
          <button class="${tab === 'filters' ? 'on' : ''}" data-tab="filters" role="tab">Filters</button>
          <button class="${tab === 'adjust' ? 'on' : ''}" data-tab="adjust" role="tab">Adjust</button>
          ${filterIsPlain(f) ? '' : html`<button class="reset" data-reset>Reset</button>`}
        </div>
        ${tab === 'filters' ? html`
          <div class="fe-strip">${PRESETS.map(p => html`
            <button class="fe-thumb ${f.preset === p.id ? 'on' : ''}" data-preset="${p.id}" aria-pressed="${f.preset === p.id}">
              <span class="th" style="background-image:url('${raw(esc(img))}');filter:${raw(esc(p.css || 'none'))}"></span><small>${p.name}</small>
            </button>`)}</div>`
        : html`<div class="fe-sliders">${SLIDERS.map(s => html`
            <label class="slider"><span>${s.label}</span><input type="range" min="${s.min}" max="${s.max}" value="${f[s.k]}" data-k="${s.k}" aria-label="${s.label}"><output>${f[s.k] - s.def > 0 ? '+' : ''}${s.def === 0 || s.k === 'f' || s.k === 'v' ? f[s.k] : f[s.k] - s.def}</output></label>`)}</div>`}
      </div>`);
  };
  box.addEventListener('click', e => {
    const t = e.target.closest('[data-tab]'), p = e.target.closest('[data-preset]'), r = e.target.closest('[data-reset]');
    if (t) { tab = t.dataset.tab; draw(); }
    if (p) { f.preset = p.dataset.preset; onChange({ ...f }); draw(); }
    if (r) { f = defaultFilter(); onChange({ ...f }); draw(); }
  });
  box.addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k) return;
    f[k] = +e.target.value;
    const s = SLIDERS.find(x => x.k === k);
    e.target.nextElementSibling.textContent = (s.def === 0 || k === 'f' || k === 'v' ? f[k] : f[k] - s.def);
    onChange({ ...f });
  });
  draw();
  return { set(newThumb, newFilter) { img = newThumb; f = { ...defaultFilter(), ...(newFilter || {}) }; draw(); } };
}
