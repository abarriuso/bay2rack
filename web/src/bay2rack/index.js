// Bay2Rack for the editor's core: everything the core asks of a product (web/README.md, "Another product").
import { t } from '../core/i18n.js';
import { S, UI } from '../core/state.js';
import { FILAMENTS } from './constants.js';
import { EXAMPLES, RESET_KEYS, SLUG } from './examples.js';
import { calc, usedMods, modKind, modLabel, fixingFits, fanPlaces, told } from './model.js';
import { kitList, pieceLabel } from './kit.js';
import { prebuilt } from './prebuilt.js';
import { shopping } from './shopping.js';
import { TABS, steps } from './steps.js';
import { legend } from './legend.js';
import { stepHelp, optionHelp, paramLabel, paramHelp, optionLabel, bomText, warnText } from './help.js';

const REPO = 'https://github.com/abarriuso/bay2rack';
const spec = (v) => {
  const c = calc(v);
  return [v.bays === 1 ? t('spec_bay') : t('spec_bays', { n: v.bays }), c.units ? t('spec_units', { n: c.units }) : null].filter(Boolean);
};
// how many bays a case of the 3D view has (its option says: "... - 4 bays"; auto: as many as it takes)
const caseBays = (id) => +(S.params.case_model?.options.find((o) => o.value === id)?.label.match(/(\d+) bays$/)?.[1] ?? Infinity);

// what the 3D view shows, in words: the build, or the piece
function describe(v) {
  if (v.part !== 'assembly') {
    const f = kitList(v, true).find((x) => Object.entries(x.part).every(([k, val]) => v[k] === val));
    return f ? pieceLabel(f, v) : '';
  }
  const c = calc(v);
  return [...spec(v), ...usedMods(v, c.units).filter((m) => m !== 'blank').map(modLabel), ...c.zones.map((z) => t('fill_' + z))].join(', ');
}

export const bay2rack = {
  id: 'bay2rack',
  name: 'Bay2Rack',
  site: 'https://bay2rack.pages.dev/',
  repo: REPO,
  licence: 'CC BY-NC-SA 4.0',
  guide: { en: `${REPO}/blob/main/docs/BUILD.md`, es: `${REPO}/blob/main/docs/BUILD.es.md` },

  // ---------------------------------------------------------------- the model and its settings
  source: 'bay2rack.scad',
  // What the editor shows before anything is touched (an address without settings): the PC of the film - four bays in
  // the homelab, a switch, the KVM on its side and a vent. Not the model's own defaults (those stay as the file has
  // them, and are what a link leaves out).
  start: { bays: 4, case_model: 'quiet_full', scene: 'homelab', rack_modules: 'uswflex,nkvm:side,vent', vent_style: 'dots' },
  // choices that had another name in older links
  renamed: { case_model: { definer5: 'quiet_mid', obsidian750d: 'window_full', antec300: 'mesh_compact', enthoopro: 'large_mid', definexlr2: 'quiet_full',
    haf932: 'mesh_full', stacker830: 'all_bays' } },
  // a choice another one made impossible moves to one that works
  normalize(v, patch) {
    if (!fixingFits(v, v.rack_fixing, v.rack_screw)) v.rack_fixing = ['square_nut', 'heatset'].find((f) => fixingFits(v, f, v.rack_screw)) ?? 'heatset';
    // fans side by side: no more than the roomiest place takes
    const fans = fanPlaces(v, calc(v));
    if (fans.length) v.fan_count = Math.max(1, Math.min(v.fan_count, 3, Math.max(...fans.map(([, n]) => n))));
    // the case of the 3D view grown out of by another change: the smallest that fits. (One picked just now stays.)
    if (!('case_model' in patch) && caseBays(v.case_model) < v.bays) v.case_model = 'auto';
  },
  builds: EXAMPLES,
  buildKeys: RESET_KEYS,
  slug: (key) => SLUG[key] ?? key,

  // ---------------------------------------------------------------- the editor
  tabs: TABS,
  steps,
  help: { step: stepHelp, option: optionHelp, param: paramHelp, paramLabel, optionLabel, warning: warnText, bom: bomText },
  // (v: what an older visit stored under another number does not count)
  ui: { v: 4, filament: 'beige', cables: true, side: true, sleeper: true },
  filaments: FILAMENTS,

  // ---------------------------------------------------------------- the kit
  pieces: kitList,
  pieceKeys: ['module_type', 'cover_type', 'btn_cap', 'pci_kind'],
  pieceLabel,
  shopping,
  zipName: (v, testsOnly) => (testsOnly ? 'bay2rack-tests.zip' : `bay2rack-kit-${v.bays}bay.zip`),
  prebuilt,

  // ---------------------------------------------------------------- the 3D view
  scene: () => import('./scene.js'),
  dress(scene) {
    if (UI.sleeper && scene.case) scene.case.style = 'sleeper';
    return scene;
  },
  // the view opens on the rack (in the homelab a little wider: its patch cords, the top of the tower), not on the whole
  // room; the rest is there to turn to
  focus(v) {
    const top = v.bays * 43.18 + 25;
    return v.case_view === 'tower' && v.scene === 'homelab' ? { min: [-112, -45, -32], max: [112, 40, top + 14] } : { min: [-95, -40, -25], max: [95, 40, top] };
  },
  viewKey: (v) => [v.part, v.bays, v.scene, v.case_view, v.module_type].join('|'),
  describe,
  legend,
  drawing: () => spec(S.lastShown?.values ?? S.values).join(', '),
  // the rack opening (it sizes what the steps offer), and the note that belongs to the Screws step -> the steps change
  onEchoes(echoes) {
    const opening = Number(echoes.find((e) => e.startsWith('bay2rack |'))?.match(/opening=([\d.]+)mm/)?.[1]) || told.opening;
    const note = echoes.find((e) => /^NOTE: the rack inserts leave/.test(e));
    const insert = note ? warnText(note.slice(6)) : '';
    const news = Math.abs(opening - told.opening) > 0.01 || insert !== told.insert;
    Object.assign(told, { opening, insert });
    return news;
  },
  quietNote: (line) => /^NOTE: (preview case|the rack inserts leave)/.test(line),

  // ---------------------------------------------------------------- the picture to share
  card(v) {
    const facts = spec(v), id = S.lastShown?.scene?.case?.id;
    const caseName = !id ? '' : UI.sleeper ? t('sleeperName') : t('case_m_' + id);
    const n = kitList(v).reduce((a, f) => a + f.qty, 0);
    const inside = [...new Set(usedMods(v, calc(v).units).filter((m) => m !== 'blank').map((m) => t('mod_' + modKind(m))))];
    return {
      file: `bay2rack-${v.bays}bay.png`,
      alt: t('card_alt', { facts: describe(v) }),
      rows: [[t('card_units'), facts.join(', ')], ...inside.slice(0, 1).map((x) => [t('tab_inside'), x]), [t('card_pieces'), String(n)],
        ...(caseName ? [[t('card_case'), caseName]] : [])],
    };
  },
};
