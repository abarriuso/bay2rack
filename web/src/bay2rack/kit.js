// The pieces of the kit: which ones a build needs, how many of each, and their names.
import { t } from '../core/i18n.js';
import { num } from '../core/dom.js';
import { TESTS } from './constants.js';
import { calc, ksTypes, modKind, modItems, modFile, modLabel, DEVICE_MODS, usedMods, zoneList, zoneBox, moduleBox, ksCapacity, patchSets, portLabels, patchOf, labelOf, btnRowOf } from './model.js';

// patch panels and labels with their own ports / text are numbered in the order they are in the rack (0 = not one)
// "Patch panel · 6 ports" -> "Patch panel 2 · 6 ports"; "Patch panel" -> "Patch panel 2"
const numbered = (label, n) => (label.includes(' · ') ? label.replace(' · ', ` ${n} · `) : `${label} ${n}`);
// (counting the bare patch / label too, so the names follow the rack: Patch panel 1, Patch panel 2…; 0 when it is the only one)
function ownIndex(m, v) {
  if (!['patch', 'label'].includes(modKind(m))) return 0;
  const all = [...new Set(usedMods(v, calc(v).units))].filter((x) => modKind(x) === modKind(m));
  return all.length > 1 ? all.indexOf(m) + 1 : 0;
}
export function kitList(v, withTests = false) {
  const c = calc(v);
  const files = [{ name: 'adapter.stl', qty: 1, part: { part: 'adapter' } }];
  // a letters piece only where there are letters: some text, port names that fit, a button panel
  const types = ksTypes(v);
  const portsLettered = (box, ty = types, names = undefined) => v.ks_labels && portLabels(v, ty, names).some(Boolean)
    && ksCapacity(box, v, ty) >= ty.length;
  const lettered = (fill, box) => (fill === 'label' && String(v.label_text).trim() !== '') || fill === 'buttons'
    || (fill === 'keystone' && portsLettered(box));
  const zl = zoneList(v, c);
  if (v.filler_mode === 'separate' && zl.length) {
    files.push({ name: 'filler.stl', qty: 1, part: { part: 'filler' } });
    if (v.labels_multicolour && lettered(zl[0][0], zoneBox(v, zl[0][1]))) files.push({ name: 'filler-labels.stl', qty: 1, part: { part: 'filler_labels' } });
    if (zl.length > 1) {
      files.push({ name: 'filler-2.stl', qty: 1, part: { part: 'filler_2' } });
      if (v.labels_multicolour && lettered(zl[1][0], zoneBox(v, zl[1][1]))) files.push({ name: 'filler-2-labels.stl', qty: 1, part: { part: 'filler_2_labels' } });
    }
  }
  const mods = usedMods(v, c.units);
  const fileOf = (m) => (m.includes(':') && ['patch', 'label'].includes(modKind(m)) ? `${modKind(m)}-${ownIndex(m, v) || 1}` : modFile(m));
  for (const m of new Set(mods)) {
    const qty = mods.filter((x) => x === m).length;
    const modLettered = modKind(m) === 'label' ? labelOf(m, v) !== '' : modKind(m) === 'patch'
      ? portsLettered(moduleBox(v), patchOf(m, v).types, patchOf(m, v).names) : lettered(m, moduleBox(v));
    files.push({ name: `module-${fileOf(m)}.stl`, qty, part: { part: 'rack_module', module_type: m } });
    if (v.labels_multicolour && (modLettered
        || (v.ks_labels && modKind(m) === 'nkvm' && modItems(m)[0] === 'ks')))
      files.push({ name: `module-${fileOf(m)}-labels.stl`, qty, part: { part: 'rack_module_labels', module_type: m } });
    if (modKind(m) === 'nkvm') {
      files.push({ name: `module-${modFile(m)}-lid.stl`, qty, part: { part: 'rack_module_lid', module_type: m } });
      if (v.nkvm_split && modItems(m)[0] !== 'ks')
        files.push({ name: `module-${modFile(m)}-mountain.stl`, qty,
          part: { part: 'rack_module_bay', module_type: m } });
    }
  }
  const btnSets = c.zones.filter((z) => z === 'buttons').length + mods.filter((m) => m === 'buttons').length;
  if (btnSets && v.btn_type === 'retro') {
    // (a row of your own: its buttons, each as many times as it is there)
    const own = btnRowOf(v).filter((x) => ['power', 'reset', 'turbo'].includes(x));
    const caps = btnRowOf(v).length ? own : ['power', ...(v.btn_count >= 2 ? ['reset'] : []), ...(v.btn_turbo ? ['turbo'] : [])];
    for (const cap of [...new Set(caps)])
      files.push({ name: `button-${cap}.stl`, qty: btnSets * caps.filter((x) => x === cap).length, part: { part: 'button_cap', btn_cap: cap } });
    if (caps.length) files.push({ name: 'button-carrier.stl', qty: btnSets, part: { part: 'button_carrier' } });
  }
  // the perforated covers of the floppy bays (the same piece for each)
  if (v.floppy_covers > 0) files.push({ name: 'floppy-cover.stl', qty: v.floppy_covers, part: { part: 'floppy_cover' } });
  if (v.rear_slots) for (const k of ['lan', 'power'])
    files.push({ name: `pci-bracket-${k}.stl`, qty: 1, part: { part: 'pci_bracket', pci_kind: k } });
  // covers only for the patch panels whose ports fit (the model leaves the others out), each with its own ports
  const sets = patchSets(v, c).filter(([box, ty]) => ksCapacity(box, v, ty) >= ty.length);
  for (const [kind, file] of [['cover', 'blank'], ['pass', 'pass']]) {
    const q = sets.reduce((n, [, ty]) => n + ty.filter((x) => x === kind).length, 0);
    if (q) files.push({ name: `keystone-${file}.stl`, qty: q, part: { part: 'keystone_cover', cover_type: file } });
  }
  const keystones = c.zones.includes('keystone') || mods.some((m) => modKind(m) === 'patch')
    || mods.some((m) => modKind(m) === 'nkvm' && (modItems(m)[0] === 'ks' || v.nkvm_keystones > 0));
  if (withTests) for (const x of [...TESTS.filter((x) => x !== 'test_keystone' || keystones), ...(btnSets ? ['test_button'] : [])])
    files.push({ name: `tests/${x}.stl`, qty: 1, part: { part: x } });
  return files;
}

// one row per piece of the kit, with a name that says what it is
export function pieceLabel(f, v) {
  const p = f.part;
  const qty = f.qty > 1 ? ` × ${f.qty}` : '';
  if (p.part === 'adapter') {
    const c = calc(v);
    const w = v.front_style === 'bezel' ? 148 - v.bezel_clearance : 148;
    return `${t('piece_adapter')} · ${t('onBed', { w: num(w, 0), h: num(c.frameH, 0) })}`;
  }
  if (p.part === 'filler' || p.part === 'filler_2') {
    const z = calc(v).zones[p.part === 'filler' ? 0 : 1];
    return `${t(p.part === 'filler' ? 'piece_filler' : 'piece_filler2')} · ${t('fill_' + z)}`;
  }
  // a device's tray reads "Mount for…", so it is clear the device itself is not printed
  if (p.part === 'rack_module') return (DEVICE_MODS.includes(modKind(p.module_type)) ? t('piece_mount', { x: modLabel(p.module_type) })
    : modKind(p.module_type) === 'nkvm' && v.nkvm_split && modItems(p.module_type)[0] !== 'ks'
      ? `${modLabel(p.module_type)} · ${t('piece_plate')}` : ownIndex(p.module_type, v)
        ? numbered(modLabel(p.module_type), ownIndex(p.module_type, v)) : modLabel(p.module_type)) + qty;
  if (p.part.endsWith('_labels')) return `${t('piece_labels')} · ${p.part === 'filler_labels' ? t('piece_filler')
    : p.part === 'filler_2_labels' ? t('piece_filler2') : ownIndex(p.module_type, v)
      ? numbered(modLabel(p.module_type), ownIndex(p.module_type, v)) : modLabel(p.module_type)}`;
  if (p.part === 'rack_module_lid') return `${modLabel(p.module_type)} · ${t('piece_lid')}${qty}`;
  if (p.part === 'rack_module_bay') return `${modLabel(p.module_type)} · ${t('piece_mountain')}${qty}`;
  if (p.part === 'pci_bracket') return t('piece_pci_' + p.pci_kind);
  if (p.part === 'button_cap') return `${t('piece_button')} · ${t('cap_' + p.btn_cap)}${qty}`;
  if (p.part === 'button_carrier') return `${t('piece_carrier')}${qty}`;
  if (p.part === 'floppy_cover') return `${t('piece_floppy')}${qty}`;
  if (p.part === 'keystone_cover') return `${t('piece_cover')} · ${t('cover_' + p.cover_type)}${qty}`;
  if (p.part.startsWith('test_')) return `${t('piece_test')} · ${t(p.part)}`;
  return f.name;
}
