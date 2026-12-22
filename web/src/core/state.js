// The editor's state (S) and the view settings kept in this browser (UI).
import { product } from './product.js';
import { stored, store } from './dom.js';

export const S = {
  sections: [], params: {}, defaults: {}, values: {}, presets: {}, catalog: null,
  engine: 'off',            // off, loading, ready, error
  busy: false, dirty: false, wantRender: false, kitBusy: false,
  result: null, lastKey: '',
  notes: [],                // what the steps want said in the list of notes (a module left out...)
  warnings: 0,              // how many things do not fit, in the last render
  lastEcho: null,           // the last render's messages, shown again in the other language
  editFrom: null,           // where in the steps the last interaction was ({ target, at }), and
  pulse: null,              // the part of the edit waiting for its result (it flares in the 3D view)
};

// the view settings: the core's own, and the product's on top (loadUI, once the product is registered)
export const UI = { tab: null, custom: '#8f9aa8', labelColour: '#f2f3ef' };
export function loadUI() {
  Object.assign(UI, product.ui);
  try {
    const old = JSON.parse(stored('ui') || '{}');
    if (old.v === product.ui.v) Object.assign(UI, old);
  } catch { /* not ours */ }
}
export const saveUI = () => store('ui', JSON.stringify(UI));

// the colour of the printed parts: a preset, or your own (three close shades so the parts still read apart), and the
// letters of a second filament
const hex = (s, fallback) => parseInt(String(s).replace('#', ''), 16) || fallback;
export function filamentHexes() {
  const letters = hex(UI.labelColour, 0xf2f3ef);
  const preset = product.filaments[UI.filament];
  if (preset) return [...preset, letters];
  const c = hex(UI.custom, 0x808080);
  const shade = (k) => [16, 8, 0].reduce((acc, sh) => acc | (Math.min(255, Math.round(((c >> sh) & 255) + (255 - ((c >> sh) & 255)) * k)) << sh), 0);
  return [shade(0), shade(0.06), shade(0.12), letters];
}
