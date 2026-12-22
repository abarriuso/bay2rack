// The kit: every piece of the build rendered, zipped with its list and its settings.
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js';
import { same } from './customizer.js';
import { product } from './product.js';
import { t, lang } from './i18n.js';
import { $, h } from './dom.js';
import { S } from './state.js';
import { runJob, cachedJob, kitEngines, definesFor, startEngine } from './engine.js';
import { setStatus } from './status.js';
import { hashString } from './hash.js';
import { render } from './render.js';

const isTest = (f) => f.name.startsWith('tests/');
const keys = () => [$('#kit'), $('#kitTests')];

// (asked for before the engine is in: it waits for it)
const engineReady = async () => {
  startEngine();
  while (S.engine === 'loading') await new Promise((ok) => setTimeout(ok, 150));
  return S.engine === 'ready';
};

export async function downloadKit(testsOnly = false) {
  if (S.kitBusy) return;
  S.kitBusy = true;
  for (const b of keys()) b.disabled = true;
  try {
    if (await engineReady()) await makeKit(testsOnly);
  } finally {
    S.kitBusy = false;
    progress(null);
    for (const b of keys()) b.disabled = false;
    if (S.wantRender) render();
  }
}

// how far it is, on the key itself
function progress(k) {
  $('#kit').style.setProperty('--done', k ?? 0);
  $('#kit').classList.toggle('making', k != null);
}

async function makeKit(testsOnly) {
  const v = { ...S.values };
  const listed = testsOnly ? product.pieces(v, true).filter(isTest) : product.pieces(v, $('#withTests').checked);
  const say = (i, name) => { progress(i / listed.length); setStatus(t('kitStep', { i, n: listed.length, name }), 'busy'); };
  // every engine takes the next piece until there are none left
  say(0, listed[0]?.name ?? '');
  const engines = [runJob, ...(await kitEngines())];
  const results = [];
  let next = 0, finished = 0;
  await Promise.all(engines.map(async (run) => {
    while (next < listed.length) {
      const i = next++;
      results[i] = await cachedJob(run, definesFor({ ...v, ...listed[i].part }), 'out.stl');
      say(++finished, listed[i].name);
    }
  }));
  const files = [], zip = {}, dir = product.id + '/';
  for (const [i, f] of listed.entries()) {
    const res = results[i];
    // a letters piece with nothing in it (every port name blank) is left out, not a failure
    if (!res.ok && f.name.endsWith('-labels.stl') && res.logs.some((l) => /top level object is empty/i.test(l))) continue;
    if (!res.ok) { $('#log').textContent = res.logs.join('\n'); setStatus(t('kitFailed', { name: f.name }), 'error'); return; }
    files.push(f);
    zip[dir + f.name] = res.data;
  }
  const bom = await cachedJob(runJob, definesFor({ ...v, part: 'assembly' }), 'out.echo');
  const lines = [...bom.logs, ...(bom.data ? new TextDecoder().decode(bom.data).split(/\r?\n/) : [])];
  const needed = [...new Set(lines.map((l) => l.match(/^ECHO: "BOM \| (.*)"$/)?.[1]).filter(Boolean))].map(product.help.bom);
  zip[dir + 'README.txt'] = strToU8(readme(files, needed, v, testsOnly));
  zip[dir + 'settings.json'] = strToU8(JSON.stringify(Object.fromEntries(Object.entries(v).filter(([k, x]) => !same(x, S.defaults[k]))), null, 2));
  const blob = new Blob([zipSync(zip, { level: 6 })], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const zipName = product.zipName(v, testsOnly);
  h('a', { href: url, download: zipName }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  setStatus(t('kitDone', { n: files.length + 2 }), 'ok', true);
  // the finish screen: the pieces on print plates, rough filament and time, what to do next (loaded only now)
  const pieces = files.map((f) => ({ ...f, data: zip[dir + f.name] }));
  import('./finish.js').then(({ showFinish }) => showFinish({ pieces, blob, zipName, testsOnly })).catch((e) => console.warn(e));
}

function readme(files, needed, v, testsOnly) {
  return [
    `${t('readme_title', { name: product.name })} - ${new Date().toISOString().slice(0, 10)}`, '',
    t(testsOnly ? 'readme_tests' : 'readme_notes'), '', t('readme_printer'), '',
    t('readme_print'), ...files.filter(isTest).map((f) => `  1. ${f.qty} x ${f.name}  (${t('readme_' + f.part.part)})`),
    ...files.filter((f) => !isTest(f)).map((f) => `  2. ${f.qty} x ${f.name}`), '',
    t('readme_need'), ...needed.map((b) => `  - ${b}`), '',
    t('readme_guide'), `  ${product.guide[lang]}`, '',
    t('readme_settings'), `  ${product.site}${lang === 'es' ? 'es/' : ''}${hashString(v)}`, '',
    `${product.repo} · ${product.licence}`, '',
  ].join('\n');
}
