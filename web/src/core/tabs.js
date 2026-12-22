// What the 3D view shows: the whole build, or one piece of the kit as it goes on the printer.
import { product } from './product.js';
import { t } from './i18n.js';
import { $, h } from './dom.js';
import { S } from './state.js';
import { update } from './edit.js';
import { tipOf, faced } from './widgets.js';
import { schedule } from './render.js';

export function renderTabs() {
  const v = S.values;
  const pieces = product.pieces(v, true);
  const current = pieces.findIndex((f) => Object.entries(f.part).every(([k, x]) => v[k] === x));
  const mounted = v.part === 'assembly';
  const none = () => Object.fromEntries(product.pieceKeys.map((k) => [k, S.defaults[k]]));   // (what only says which piece)
  if (!mounted && current < 0 && pieces.length) {         // (the piece on screen is not in this build any more)
    Object.assign(v, none(), pieces[0].part);
    schedule();
    return renderTabs();
  }
  const key = (label, on, tip, go) => h('button', { type: 'button', className: `seg-btn${on ? ' active' : ''}`, 'aria-pressed': String(on),
    dataset: { tip }, onclick: go }, t(label));
  const seg = h('div', { className: 'seg', dataset: { seg: 'view' } },
    key('view_assembly', mounted, tipOf('part:assembly'), () => update({ part: 'assembly', ...none() })),
    key('view_pieces', !mounted, tipOf('part:pieces'), () => update({ ...pieces[Math.max(0, current)].part })));
  let pick = null;
  if (!mounted) {
    const sel = h('select', { className: 'select piece-select', 'aria-label': t('view_pieces'),
      onchange: () => update({ ...pieces[Number(sel.value)].part }) },
      pieces.map((f, i) => h('option', { value: i, textContent: product.pieceLabel(f, v) })));
    sel.value = String(Math.max(0, current));
    pick = faced(sel);
  }
  $('#tabs').replaceChildren(seg, ...(pick ? [pick] : []));
  $('#download').textContent = t(mounted ? 'downloadPreview' : 'downloadPart');
  showPrebuilt();
}

// the files made ahead for these very settings (the repo's stl/), if there are
function showPrebuilt() {
  const files = product.prebuilt?.(S.values, S.catalog) ?? [];
  const box = $('#prebuilt');
  box.hidden = !files.length;
  if (files.length) box.replaceChildren(h('span', { textContent: t('prebuilt') }), ...files.map(({ href, name, save }) => h('a', { href, download: save, textContent: name })));
}
