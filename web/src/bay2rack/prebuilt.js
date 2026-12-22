// The pieces made ahead (the repo's stl/), when one of its variants is exactly the build on screen.
import { same, fromPreset } from '../core/customizer.js';
import { BASE } from '../core/dom.js';
import { S } from '../core/state.js';

// what only changes the 3D view
const VIEW_ONLY = new Set(['part', 'print_orientation', 'explode', 'case_view', 'case_model', 'case_window', 'show_devices',
  'demo_devices', 'show_hardware', 'section', 'scene', 'module_type', 'cover_type']);

// -> [{ href, name, save }]
export function prebuilt(v, catalog) {
  const variant = catalog?.find((x) => {
    const want = { ...S.defaults };
    for (const [k, s] of Object.entries(S.presets[x.path] ?? {})) if (S.params[k]) want[k] = fromPreset(S.params[k], s);
    if (['part', 'module_type', 'cover_type'].some((k) => x.params[k] && x.params[k] !== v[k])) return false;
    return Object.keys(want).every((k) => VIEW_ONLY.has(k) || same(want[k], v[k]));
  });
  return (variant?.files ?? []).map((f) => ({ href: `${BASE}stl/${f}`, name: f.split('/').pop(), save: `bay2rack-${f.replaceAll('/', '-')}` }));
}
