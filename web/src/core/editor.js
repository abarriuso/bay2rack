// Starts the editor on a page that has its markup (view.html, panel.html), its styles
// (editor.css) and a product registered (product.js).
import { parseCustomizer } from './customizer.js';
import { product } from './product.js';
import { t } from './i18n.js';
import { BASE, $, h, CALM } from './dom.js';
import { S, loadUI } from './state.js';
import { viewer, startEngine, sumOf, onRender } from './engine.js';
import { setStatus } from './status.js';
import { undo, redo, refresh, loadLink } from './edit.js';
import { showTab, revealPart, placeLine } from './steps.js';
import { buildAdvanced } from './params.js';
import { hashString, readHash } from './hash.js';
import { render, showEchoes, relabel } from './render.js';
import { downloadKit } from './kit.js';

onRender(render);                                         // (the engine's first build, once ready: engine.js)

// the settings a link carries (not a place in the page, #gallery)
const hasSettings = () => /=/.test(location.hash);

function wire() {
  $('#advanced').addEventListener('toggle', () => { if ($('#advanced').open && !$('#form').childElementCount) buildAdvanced(); });
  $('#download').onclick = () => S.result && h('a', { href: S.result.url, download: S.result.name }).click();
  $('#kit').onclick = () => downloadKit();
  $('#kitTests').onclick = () => downloadKit(true);
  $('#share').onclick = () => import('./share.js').then(({ share }) => share());
  $('#undo').onclick = undo;
  $('#redo').onclick = redo;
  $('#fit').onclick = () => viewer?.fit();
  // what does not fit: its list
  $('#fits').onclick = () => {
    showTab('out');
    const card = $('#warningsCard');
    card.scrollIntoView({ block: 'center', behavior: CALM.matches ? 'auto' : 'smooth' });
    card.focus({ preventScroll: true });
  };
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    // undo / redo, except while typing in a field (the field's own undo)
    if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && !/^(checkbox|range|color)$/.test(document.activeElement.type)) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
  });
  // a link opened in the same tab only changes the hash
  addEventListener('hashchange', () => { if (hasSettings() && location.hash !== hashString()) loadLink(location.hash); });
  addEventListener('editor:viewer', () => { viewer.onPick = revealPart; });
  new ResizeObserver(placeLine).observe($('#panelTabs'));
  wireFull();
}

// the view on the whole screen, the browser's own bars away where it lets a page do that (not on an iPhone)
function wireFull() {
  const key = $('#viewFull'), root = document.documentElement;
  const set = (on) => {
    if (root.classList.contains('view-full') === on) return;
    root.classList.toggle('view-full', on);
    const k = on ? 'view_full_off' : 'view_full';
    key.dataset.i18nTip = key.dataset.i18nAria = k;
    key.dataset.tip = t(k);
    key.setAttribute('aria-label', t(k));
    key.setAttribute('aria-pressed', String(on));
    dispatchEvent(new Event('editor:full'));
    if (on) root.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  key.onclick = () => set(!root.classList.contains('view-full'));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) set(false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
}

// everything the editor says, in the language now in use
export function relabelEditor() {
  relabel();
  if ($('#form').childElementCount) buildAdvanced();
  refresh();
  if (S.lastEcho) showEchoes(...S.lastEcho);
}

// files: a promise of [the model's source, its presets, the catalog of ready-made files]
export async function startEditor(files) {
  loadUI();
  let source;
  try {
    [source, S.presets, S.catalog] = await files;
  } catch (e) {
    console.warn(e);
    setStatus(t('modelError', { e: e.message }), 'error');
    return;
  }
  S.scadSum = sumOf(source);                              // (the build made ahead is only for this model: engine.js)
  S.sections = parseCustomizer(source);
  for (const s of S.sections) for (const p of s.params) { S.params[p.name] = p; S.defaults[p.name] = p.value; }
  S.values = { ...S.defaults };
  readHash();
  wire();
  refresh();
  if (hasSettings()) { S.wantRender = true; startEngine(); }
}

// the model's files, from where the site serves them
export const modelFiles = () => {
  const get = (path, as) => fetch(BASE + path, { priority: 'low' }).then((r) => {
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r[as]();
  });
  return Promise.all([
    get(`scad/${product.source}`, 'text'),
    get(`scad/${product.source.replace(/scad$/, 'json')}`, 'json').then((j) => j.parameterSets),
    get('stl/index.json', 'json').then((j) => j.variants).catch(() => null),
  ]);
};
