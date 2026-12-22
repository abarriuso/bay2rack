// The OpenSCAD engine (a worker, more for the kit), the renders it has made, and the start of the 3D view.
import { scadLiteral, same } from './customizer.js';
import { product } from './product.js';
import { t } from './i18n.js';
import { BASE, $, NARROW, h, idleMoment, afterFrame } from './dom.js';
import { S, UI, saveUI, filamentHexes } from './state.js';
import { meshesOf } from './mesh.js';
import { announce, setStatus } from './status.js';

// (render.js hands its render in: it needs the engine, and the engine calls it once it is ready)
let render = () => {};
export const onRender = (f) => { render = f; };

// The 3D view (three.js) and the engine (11 MB of WebAssembly) start on demand: the view when the editor comes near,
// the engine when it is on screen or a setting changes.
export let viewer = null;
export let viewerStarted = null;
let worker = null;
export function startEngine() {
  if (worker) return;
  S.engine = 'loading';
  if (!viewer?.model) setStatus(t('loading'), 'busy');
  worker = new Worker(new URL('./openscad-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onEngine;
  worker.postMessage({ type: 'init', base: BASE, source: product.source });
  startViewer();
}
// The view's start waits for a quiet moment of the page (three.js asking the GPU what it can do cannot be cut); the
// rest of it goes a few ms at a time after the frames.
export function startViewer() {
  viewerStarted ??= Promise.all([import('./viewer.js'), product.scene()]).then(async ([{ Viewer }, scene]) => {
    await idleMoment(300);
    viewer = new Viewer($('#view'), scene);
    viewer.setTheme(document.documentElement.dataset.theme);
    viewer.setFilament(filamentHexes());
    for (const k of Object.keys(viewer.show)) if (k in UI) viewer.show[k] = UI[k];
    dispatchEvent(new Event('editor:viewer'));
    await afterFrame();
    await viewer.light();
    if (S.wantRender) render();
  }).catch((e) => {
    console.warn(e);
    viewer = null;
    $('#view').replaceChildren(h('p', { className: 'no-view', textContent: t('noView') }));
    dispatchEvent(new Event('editor:noview'));
  });
  return viewerStarted;
}
const jobs = new Map();
let nextJob = 1;
// what the first engine has ready (its compiled WebAssembly, the fonts, the model): the kit's engines start from it
let shared = null;
function onEngine({ data: m }) {
  if (m.type === 'ready') {
    shared = m.shared ?? null;
    S.engine = 'ready';
    if (viewer?.model) announce(t('ready')); else setStatus(t('ready'), 'ok', true);
    if (S.wantRender) render();
  } else if (m.type === 'error') {
    S.engine = 'error';
    setStatus(t('engineError', { e: m.message }), 'error');
  } else if (m.type === 'result') {
    jobs.get(m.id)?.(m);
    jobs.delete(m.id);
  }
}
export const runJob = (defines, out) => new Promise((resolve) => {
  const id = nextJob++;
  jobs.set(id, resolve);
  worker.postMessage({ type: 'run', id, defines, out });
});
// the last renders, by their settings: going back to a piece or a view you had is instant
const done = new Map();
// The first look's build, made ahead (scripts/first-render.mjs, into docs/scroll/): on screen before the engine - 11 MB
// of WebAssembly, then the render - could have it. Only for the model it was made from (a
// sum of its source) and the very settings it was made with; anything else is rendered as always.
export const sumOf = (raw) => {
  const text = raw.replace(/\r\n/g, '\n');           // (the same sum for a file checked out with Windows' line ends)
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
};
// It is fetched - and read, off the page's thread (mesh.js) - while the 3D view starts (fetchFirst); which settings and which model it is for is checked when it is used.
let first = null;
export function fetchFirst() {
  if (first) return first;
  const meta = fetch(BASE + 'scad/first.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const data = meta.then((j) => (j ? fetch(BASE + 'scad/' + j.file).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : null));
  const meshes = data.then((b) => (b ? meshesOf(new Uint8Array(b)) : null));
  first = { meta, data, meshes };
  return first;
}
export function readyMade(defines, out) {
  const key = out + '\n' + defines.join('\n');
  if (done.has(key)) return Promise.resolve(done.get(key));
  const { meta, data, meshes } = fetchFirst();
  return Promise.all([meta, data]).then(([j, b]) => {
    if (!j || j.scad !== S.scadSum || j.key !== key || !b) return null;
    const res = { ok: true, code: 0, logs: j.logs, ms: j.ms, data: new Uint8Array(b), read: meshes };
    done.set(key, res);
    return res;
  });
}
export async function cachedJob(run, defines, out) {
  const key = out + '\n' + defines.join('\n');
  if (done.has(key)) { const r = done.get(key); done.delete(key); done.set(key, r); return { ...r, cached: true }; }
  const res = await run(defines, out);
  if (res.ok) {
    done.set(key, res);
    if (done.size > 40) done.delete(done.keys().next().value);
  }
  return res;
}
// The kit renders its pieces on a few more engines at once (each piece is its own OpenSCAD run): one per spare core,
// up to 3 more, none on a phone or a device with little memory (every engine holds the model and its geometry).
let pool = null;
export function kitEngines() {
  const spare = Math.min(3, (navigator.hardwareConcurrency || 2) - 2);
  if (spare < 1 || (navigator.deviceMemory ?? 8) < 4 || NARROW.matches) return Promise.resolve([]);
  pool ??= Array.from({ length: spare }, () => {
    const w = new Worker(new URL('./openscad-worker.js', import.meta.url), { type: 'module' });
    const pending = new Map();
    let next = 1;
    const ready = new Promise((resolve) => {
      w.onmessage = ({ data: m }) => {
        if (m.type === 'ready') resolve(true);
        else if (m.type === 'error') resolve(false);
        else if (m.type === 'result') { pending.get(m.id)?.(m); pending.delete(m.id); }
      };
    });
    w.postMessage({ type: 'init', base: BASE, source: product.source, shared });
    const run = (defines, out) => new Promise((resolve) => {
      const id = next++;
      pending.set(id, resolve);
      w.postMessage({ type: 'run', id, defines, out });
    });
    return ready.then((ok) => (ok ? run : null));
  });
  return Promise.all(pool).then((runs) => runs.filter(Boolean));
}
export const definesFor = (v) => Object.entries(v)
  .filter(([k, x]) => S.params[k] && (!same(x, S.defaults[k]) || k === 'part'))
  .map(([k, x]) => `${k}=${scadLiteral(S.params[k], x)}`);

// the colour of the printed parts in the view: a preset, or your own
export function setColour(name, hex) {
  UI.filament = name;
  if (hex) UI.custom = hex;
  saveUI();
  viewer?.setFilament(filamentHexes());
}
