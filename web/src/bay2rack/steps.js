// The steps of the editor, by tab: what each one shows, what it is set to when it is folded, and the parts of the build
// it changes (target: the names of the SCENE parts; owns: a click on such a part in the 3D view opens this step).
import { same } from '../core/customizer.js';
import { t, lang } from '../core/i18n.js';
import { h, num, svgEl } from '../core/dom.js';
import { S, UI } from '../core/state.js';
import { update, loadBuild } from '../core/edit.js';
import { tipOf, choice, chips, segmented, cards, select, faced, toggle, rowTitle, sliderRow } from '../core/widgets.js';
import { colourEditor, multicolourEditor } from '../core/colour.js';
import { ICONS } from './icons.js';
import { EXAMPLES } from './examples.js';
import { SCREWS, FIXINGS, BAY_FIXINGS, DEVICE_DIMS, FITS } from './constants.js';
import { calc, modKind, modLabel, placeMods, sideWall, fixingFits, fanPlaces, zoneList, isFan, told } from './model.js';
import { labelEditor, tolerancesEditor, contentsEditor, leftOut, fillEditor, deviceEntries, devicesEditor, portsEditor, buttonsEditor, previewEditor } from './editors.js';

export const TABS = ['case', 'inside', 'make', 'look'];

const hint = (key, vars) => h('small', { className: 'hint', textContent: t(key, vars) });
const vents = () => segmented('vent_style', ['slots', 'louvres', 'hex', 'dots'], (x) => t('vent_' + x));

export function steps(v) {
  const c = calc(v);
  const placed = placeMods(v, c.units);
  const mods = placed.map((p) => p.m);
  const fills = c.zones;
  const has = (fill, mod = (m) => modKind(m) === fill) => fills.includes(fill) || mods.some(mod);
  // where in the build: the zones of the strip (bottom first) and the rack units (top first) that are this
  const where = (zoneOk, modOk) => [...zoneList(v, c).flatMap(([f], i) => (zoneOk(f) ? ['zone:' + i] : [])),
    ...placed.flatMap((p, k) => (modOk(p.m) ? ['unit:' + k] : []))];
  const list = [];
  const add = (tab, key, body, opts = {}) => list.push({ tab, key, body, ...opts });

  // ---------------------------------------------------------------- the case and its front
  add('case', 'start', () => startEditor());
  add('case', 'intent', () => intentEditor(v), { target: ['front'] });
  add('case', 'bays', () => [segmented('bays', [1, 2, 3, 4, 5, 6], String), hint('bays_hint')], { target: ['front'], owns: 'front' });
  add('case', 'front', () => [cards('front_style', [
    { value: 'plate', icon: ICONS.plate, label: t('opt_plate'), sub: t('opt_plate_sub') },
    { value: 'bezel', icon: ICONS.bezel, label: t('opt_bezel'), sub: t('opt_bezel_sub') },
  ], (x) => ({ filler_mode: x === 'bezel' ? 'integral' : 'separate' })),
  v.front_style === 'bezel' ? sliderRow('bezel_depth', t('bezel_depth_l')) : null, hint('front_hint')], { target: ['front'] });
  if (v.fit !== 'panel') add('case', 'fit', () => cards('fit', [
    { value: 'flush', icon: ICONS.flush, label: t('opt_flush'), sub: t(c.flushUnits ? 'inside_v' : 'inside_v0', { u: c.flushUnits, s: num(c.flushSpare) }) },
    { value: 'overhang', icon: ICONS.overhang, label: t('opt_overhang'), sub: t('overhang_v', { u: v.bays, s: num(c.over) }) },
  ]), { target: ['front'] });
  // the narrow 3.5in floppy bays: a perforated cover for each (its vents: the vented panel's pattern, chosen here when
  // the build has no vented panel)
  add('case', 'floppy', () => [segmented('floppy_covers', [0, 1, 2, 3, 4], (x) => (x ? String(x) : t('floppy_none'))),
    v.floppy_covers > 0 && !has('vent') ? vents() : null, hint('floppy_hint')],
  { fold: true, summary: v.floppy_covers ? t(v.floppy_covers > 1 ? 'floppy_ns' : 'floppy_n', { n: v.floppy_covers }) : t('floppy_none'), target: ['floppy'], owns: 'floppy' });

  // ---------------------------------------------------------------- what goes in it
  const left = leftOut(v, placed);
  const note = left.length ? t('modsLeftOut', { s: left.map(modLabel).join(', '), n: v.bays }) : '';
  if (note) S.notes.push(note);
  if (c.units > 0) add('inside', 'contents', () => [contentsEditor(placed, note), hint('contents_hint')], { target: ['units'], owns: 'unit' });
  if (c.hasSpare) add('inside', c.units > 0 ? 'fill' : 'fill_panel', fillEditor, { target: ['zones'], owns: 'zone' });
  // the strip's patch panel (and a bare patch module); a patch module with its own ports edits them in its row
  if (fills.includes('keystone') || mods.includes('patch')) add('inside', 'ports', () => portsEditor(6), { target: where((f) => f === 'keystone', (m) => m === 'patch') });
  if (has('buttons')) add('inside', 'buttons', buttonsEditor, { target: where((f) => f === 'buttons', (m) => m === 'buttons') });
  if (has('label')) add('inside', 'label', () => labelEditor(fills.includes('label') || mods.includes('label')),
    { target: where((f) => f === 'label', (m) => modKind(m) === 'label') });
  if (has('vent')) add('inside', 'vent', () => [vents(), sliderRow('vent_margin', t('vent_margin'))], { target: where((f) => f === 'vent', (m) => m === 'vent') });
  // fans: how many side by side (only where more than one fits: each place takes as many as fit, up to this), and the
  // thickness of the 40 mm ones (their screws); a single big fan has nothing to choose
  const fans = fanPlaces(v, c);
  const most = Math.min(3, Math.max(0, ...fans.map(([, n]) => n)));
  const has40 = fans.some(([f]) => f === 'fan40');
  if (most > 1 || has40) add('inside', 'fans', () => [
    most > 1 ? [rowTitle('fans_count'), h('div', { className: 'seg', dataset: { seg: 'fan_count' } }, [1, 2, 3].map((x) => choice('fan_count', x, String(x),
      { cls: 'seg-btn', disabled: x > most, tip: x > most ? t('fansMax', { n: most }) : undefined })))] : null,
    has40 ? [rowTitle('fans_thick'), segmented('fan40_t', [10, 20], (x) => `${x}\u00a0mm`)] : null], { target: where(isFan, isFan) });
  const devs = deviceEntries(mods);
  if (devs.length) add('inside', 'devices', () => devicesEditor(devs), { fold: true, summary: devs.map((e) => e.title).join(', '),
    target: where(() => false, (m) => modKind(m) === 'kvm' || !!DEVICE_DIMS[modKind(m)]) });
  // (the brackets are at the back: nothing in front to point at)
  add('inside', 'rear', () => toggle(t('rearSlots'), v.rear_slots, (on) => update({ rear_slots: on }), t('rearSlots_hint')));

  // ---------------------------------------------------------------- making it
  // (a panel-only front cut into the frame has no rack screws)
  const rackScrews = c.units > 0 || (v.filler_mode === 'separate' && c.zones.length > 0);
  add('make', 'iron', () => ironEditor(v));
  if (rackScrews) add('make', 'screw', () => rackScrewEditor(v), { target: ['posts'], owns: 'post' });
  add('make', 'bay_screw', () => [rowTitle('screwSize'), chips('bay_screw', ['M3', '6-32'], String), rowTitle('screwFix'),
    h('div', { className: 'chips' }, BAY_FIXINGS.map((f) => choice('bay_fixing', f, t('fixb_' + f), { tip: tipOf('fixb:' + f) })))]);
  add('make', 'multi', multicolourEditor);
  const changed = FITS.filter((k) => k in S.defaults && !same(v[k], S.defaults[k])).length;
  add('make', 'tol', () => tolerancesEditor(mods, fills), { fold: true, summary: changed ? t('sum_changed', { n: changed }) : t('sum_default') });

  // ---------------------------------------------------------------- only the 3D view
  add('look', 'colour', colourEditor);
  if (v.part === 'assembly') add('look', 'preview', previewEditor);
  return list;
}

// a build to start from, over the first question
const isBuild = (k, v) => Object.entries(EXAMPLES[k]).every(([key, x]) => same(v[key], x));
function startEditor() {
  const now = Object.keys(EXAMPLES).find((k) => isBuild(k, S.values)) ?? '';
  const sel = select(null, [['', t('start_own')], ...Object.keys(EXAMPLES).map((k) => [k, t('ex_' + k)])], now, (k) => k && loadBuild(k));
  sel.setAttribute('aria-labelledby', 'q-start');
  return [faced(sel), now ? h('small', { className: 'hint', textContent: t('ex_' + now + '_tip') }) : null];
}

// what you want in the bays: a front with a fan or buttons (no rack), sockets on the front, or a rack for devices. It
// keeps your bays and front, and sets the fit and what goes in for that
function intentOf(v) {
  if (v.fit !== 'panel') return 'rack';
  return [v.spare_fill, ...(v.spare_pos === 'split' ? [v.spare_fill_2] : [])].includes('keystone') ? 'ports' : 'simple';
}
function intentPatch(k, v) {
  if (k === 'simple') return v.bays >= 3
    ? { fit: 'panel', filler_mode: 'integral', spare_pos: 'split', spare_split: 0.67, spare_fill: 'fan80', spare_fill_2: 'buttons', rear_slots: false }
    : { fit: 'panel', filler_mode: 'integral', spare_pos: 'top', spare_fill: v.bays >= 2 ? 'fan80' : 'vent', rear_slots: false };
  if (k === 'ports') return { fit: 'panel', filler_mode: 'integral', spare_pos: 'top', spare_fill: 'keystone', rear_slots: true };
  return { filler_mode: v.front_style === 'bezel' ? 'integral' : 'separate', fit: 'flush', spare_pos: 'top', spare_fill: 'keystone',
    rack_modules: S.defaults.rack_modules, rear_slots: true };
}
const INTENTS = { rack: ICONS.flush, ports: ICONS.sockets, simple: ICONS.panel };
function intentEditor(v) {
  const now = intentOf(v);
  return h('div', { className: 'cards' }, Object.entries(INTENTS).map(([k, icon]) => h('button', {
    type: 'button', className: `card-btn${now === k ? ' active' : ''}`, 'aria-pressed': String(now === k),
    onclick: () => now !== k && update(intentPatch(k, v)),
  }, svgEl(icon), h('strong', { textContent: t('intent_' + k) }), h('small', { textContent: t('intent_' + k + '_sub') }))));
}

// no soldering iron: nothing in the build takes a heat-set insert (nuts in the rack and the bay, the M3 screws straight
// into the plastic)
function ironEditor(v) {
  const none = v.rack_fixing !== 'heatset' && v.bay_fixing !== 'heatset' && v.m3_fixing !== 'heatset';
  return toggle(t('noIron'), none, (on) => update(on
    ? { rack_screw: fixingFits(v, 'square_nut', v.rack_screw) ? v.rack_screw : 'M5', rack_fixing: 'square_nut', bay_fixing: 'nut', m3_fixing: 'selftap' }
    : { rack_screw: S.defaults.rack_screw, rack_fixing: 'heatset', bay_fixing: 'heatset', m3_fixing: 'heatset' }), t('noIron_hint'));
}
function rackScrewEditor(v) {
  return [rowTitle('screwSize'), chips('rack_screw', SCREWS, String), rowTitle('screwFix'),
    h('div', { className: 'chips' }, FIXINGS.map((f) => {
      const fits = fixingFits(v, f, v.rack_screw);
      return choice('rack_fixing', f, t('fix_' + f), { disabled: !fits,
        tip: fits ? tipOf('fixing:' + f) : t('fixNoWall', { s: v.rack_screw, w: num(Math.max(0, sideWall(v, f))),
          x: ['M5', 'M4', 'M3'].filter((sz) => fixingFits(v, f, sz)).slice(0, 2).join(lang === 'es' ? ' o ' : ' or ') }) });
    })),
    told.insert && v.rack_fixing === 'heatset' ? h('small', { className: 'hint note' }, told.insert + ' ',
      v.rack_screw === 'M6' ? h('button', { type: 'button', className: 'link', textContent: t('useM5'), onclick: () => update({ rack_screw: 'M5' }) }) : null) : null];
}
