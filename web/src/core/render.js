// Rendering the settings and showing the result: the 3D view, the list of what is needed, the notes.
import { product } from './product.js';
import { t } from './i18n.js';
import { $, h, num, afterFrame } from './dom.js';
import { S, UI } from './state.js';
import { viewer, viewerStarted, startEngine, runJob, cachedJob, readyMade, definesFor } from './engine.js';
import { announce, setStatus } from './status.js';
import { meshesOf } from './mesh.js';
import { sfx } from './sound.js';
import { renderSteps, renderDock } from './steps.js';

let timer = null;
export function schedule(ms = 450) {
  clearTimeout(timer);
  timer = setTimeout(render, ms);
}

// the settings' render: its file and what it is asked with (the whole build comes coloured, a piece as its STL)
const mounted = (v) => v.part === 'assembly';
const jobOf = (values) => {
  const ext = mounted(values) ? '3mf' : 'stl';
  const defs = definesFor(values);
  if (ext === '3mf') defs.push('web_scene=true');
  return { ext, defs, key: ext + '\n' + defs.join('\n') };
};

let aheadKey = null, aheadTried = false, aheading = false;
export async function render() {
  if (S.kitBusy) { S.wantRender = true; return; }
  if (S.busy) { S.dirty = true; return; }
  // (the build made ahead first, if the view has nothing yet - even with the engine ready: it is there at once)
  if (S.engine !== 'ready' || (viewer && !viewer.model && !aheadTried)) { S.wantRender = true; ahead(); return; }
  if (aheading) { S.wantRender = true; return; }
  const values = { ...S.values };
  const { ext, defs, key } = jobOf(values);
  // (the build made ahead is on screen already: nothing to do)
  if (key === aheadKey) { aheadKey = null; S.wantRender = false; return; }
  aheadKey = null;
  S.busy = true; S.dirty = false; S.wantRender = false;
  setStatus(t('rendering'), 'busy');
  // (the visitor's own render - not the first model: a tick when it takes a moment, a chime when it is there)
  const theirs = !!viewer?.model;
  const working = theirs ? setTimeout(() => sfx.work(), 220) : 0;
  const t0 = performance.now();
  const res = await cachedJob(runJob, defs, 'out.' + ext);
  clearTimeout(working);
  await viewerStarted;                                    // (the 3D view loads alongside the engine)
  if (res.ok && ext === '3mf') {
    res.meshes = await meshesOf(res.data);                // (read off the page's thread)
    // the view's first model: the room around it made a piece at a time, a few ms after each frame
    if (viewer && !viewer.model) { await viewer.prepareScene(sceneOf(res)); await afterFrame(); }
  }
  S.busy = false;
  try {
    showResult(res, ext, values);
    if (theirs && !res.ok) sfx.fail();
    else if (theirs && !S.dirty && performance.now() - t0 > 220) sfx.done();
  } catch (e) {
    console.error(e);
    setStatus(t('failed'), 'error');
  }
  if (S.dirty || S.wantRender) render();
}

// The engine is not ready yet, the 3D view is: the build made ahead, if these are its settings (engine.js), on screen
// now - once; the engine renders whatever comes after
async function ahead() {
  if (!viewer || aheadTried) return;
  aheadTried = aheading = true;
  const values = { ...S.values };
  const { ext, defs, key } = jobOf(values);
  const res = await readyMade(defs, 'out.' + ext);
  if (res && ext === '3mf') {
    res.meshes = await (res.read ?? meshesOf(res.data));
    delete res.read;
    await viewer.prepareScene(sceneOf(res));
  }
  if (res) await afterFrame();                            // (laid out just after a frame)
  else startEngine();                                     // (not these settings: the engine renders them)
  aheading = false;
  if (res && !S.busy && !viewer.model && jobOf(S.values).key === key) {
    try {
      showResult(res, ext, values);
      aheadKey = key;
    } catch (e) { console.error(e); }
  }
  if (S.engine === 'ready' && S.wantRender) render();
}

// the scene around the build (what it is mounted in, the cables), from its SCENE lines
function sceneOf(res) {
  const scene = { cables: [] };
  for (const l of res.logs) {
    const m = l.match(/^ECHO: "SCENE (.*)"$/);
    if (!m) continue;
    try {
      const d = JSON.parse(m[1]);
      if (d.cable) scene.cables.push(d.cable); else Object.assign(scene, d);
    } catch { /* ignore a malformed line */ }
  }
  return product.dress?.(scene) ?? scene;
}

function showResult(res, ext, values) {
  const echoes = res.logs.map((l) => l.match(/^ECHO: "(.*)"$/)?.[1]).filter(Boolean);
  const errors = res.logs.filter((l) => /^(ERROR|WARNING):/.test(l));
  $('#log').textContent = res.logs.join('\n');
  showEchoes(echoes, errors);
  $('#download').disabled = !res.ok;
  if (!res.ok) { setStatus(t('failed'), 'error'); return; }
  const key = product.viewKey(values);                    // (another piece, another size: the camera frames it anew)
  const scene = ext === '3mf' ? sceneOf(res) : null;
  viewer?.load(res.data.buffer, ext, { keepView: key === S.lastKey, focus: mounted(values) ? product.focus(values) : null, scene, meshes: res.meshes });
  delete res.meshes;                                      // (the view has them now; the render cache keeps the file only)
  // the edit made in a step has landed: its part flares once (the whole build only; a newer edit waits for its own)
  if (S.pulse && !S.dirty) {
    if (scene) viewer?.pulse(S.pulse);
    S.pulse = null;
  }
  S.lastKey = key;
  if (S.result) URL.revokeObjectURL(S.result.url);
  S.result = { url: URL.createObjectURL(new Blob([res.data])), name: `${product.id}-${values.part}.${ext}` };
  S.lastShown = { values, scene, ms: res.ms };
  relabel();
  setStatus(t('rendered', { s: num(res.ms / 1000) }), 'ok');
}

// what the last result says, in the language now in use
export function relabel() {
  const r = S.lastShown;
  if (!r) return;
  viewer?.setLabel(`${t('aria_view')} ${product.describe(r.values)}`);
  product.legend?.($('#legend'), UI.cables ? r.scene : null);
}

// the lines the model wrote: what is needed (BOM | ...), what does not fit (WARNING), what is good to know (NOTE)
export function showEchoes(echoes, errors) {
  S.lastEcho = [echoes, errors];
  if (product.onEchoes?.(echoes)) renderSteps();
  const own = echoes.filter((e) => /^(WARNING|NOTE)/.test(e) && !product.quietNote?.(e));
  const all = [...own, ...errors, ...S.notes.map((n) => 'NOTE: ' + n)];
  $('#bom').replaceChildren(...bomGroups(echoes.filter((e) => e.startsWith('BOM | ')).map((e) => e.slice(6))));
  $('#warnings').replaceChildren(...(all.length ? all : [t('allGood')]).map((w) =>
    h('li', { className: /^(WARNING|ERROR)/.test(w) ? 'warn' : /^NOTE/.test(w) ? 'note' : 'good',
      textContent: product.help.warning(w.replace(/^(WARNING|NOTE|ERROR): ?/, '')) })));
  const bad = all.filter((w) => /^(WARNING|ERROR)/.test(w)).length;
  if (bad !== S.warnings) announce(bad ? t(bad === 1 ? 'warnOne' : 'warnMany', { n: bad }) : t('allGood'));
  S.warnings = bad;
  renderDock();
}

// the list of what is needed, in groups: [title, lines]; a line "what: how much" has its name in bold
function bomGroups(lines) {
  if (!lines.length) return [h('li', { textContent: t(mounted(S.values) ? 'nothing' : 'nothingPiece') })];
  const line = (text) => {
    const [what, ...rest] = text.split(': ');
    return h('li', {}, rest.length ? [h('b', { textContent: what }), ' ' + rest.join(': ')] : what);
  };
  return product.shopping(lines, S.values).filter(([, items]) => items.length)
    .flatMap(([title, items]) => [h('li', { className: 'bom-group', textContent: title }), ...items.map(line)]);
}
