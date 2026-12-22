// The form with every parameter of the model, as the Customizer has them.
import { same } from './customizer.js';
import { product } from './product.js';
import { t } from './i18n.js';
import { $, h } from './dom.js';
import { S } from './state.js';
import { update } from './edit.js';
import { faced } from './widgets.js';

function control(p) {
  const set = (val) => update({ [p.name]: val });
  let input, field = null;
  if (p.widget === 'select') {
    input = h('select', { className: 'select' }, p.options.map((o) => h('option', { value: o.value, textContent: product.help.optionLabel(p, o) })));
    input.onchange = () => set(p.type === 'number' ? Number(input.value) : input.value);
    field = faced(input);                                   // (its choices are long: a face shows the chosen one)
  } else if (p.widget === 'check') {
    input = h('input', { type: 'checkbox', onchange: () => set(input.checked) });
  } else if (p.widget === 'slider') {
    const range = h('input', { type: 'range', min: p.min, max: p.max, step: p.step ?? 1 });
    const box = h('input', { type: 'number', min: p.min, max: p.max, step: p.step ?? 1, className: 'num' });
    range.oninput = () => { box.value = range.value; };
    range.onchange = () => set(Number(range.value));
    box.onchange = () => set(Number(box.value));
    input = h('span', { className: 'slider' }, range, box);
    input.setValue = (x) => { range.value = x; box.value = x; };
  } else if (p.widget === 'vector') {
    const boxes = p.value.map((_, i) => h('input', { type: 'number', step: 'any', min: p.min, max: p.max, className: 'num',
      onchange: () => set(boxes.map((b) => Number(b.value))) }));
    input = h('span', { className: 'vec' }, boxes);
    input.setValue = (x) => boxes.forEach((b, i) => { b.value = x[i]; });
  } else if (p.widget === 'number') {
    input = h('input', { type: 'number', step: 'any', className: 'num' });
    input.onchange = () => set(Number(input.value));
  } else {
    input = h('input', { type: 'text', className: 'text' });
    input.onchange = () => set(input.value);
  }
  input.setValue ??= (x) => { if (p.widget === 'check') input.checked = x; else input.value = x; };
  p.input = input;
  return h('label', { className: 'param', dataset: { tip: product.help.param(p) || undefined, tipTitle: `${product.help.paramLabel(p)}  ·  ${p.name}` } },
    h('span', { className: 'name', textContent: product.help.paramLabel(p) }), field ?? input);
}

// (built the first time it is opened: some two hundred controls)
export function buildAdvanced() {
  $('#form').replaceChildren(...S.sections.map((s) => h('details', { className: 'sec' },
    h('summary', { textContent: t('sec:' + s.name) }), s.params.map(control))));
  syncAdvanced();
}
export function syncAdvanced() {
  if (!$('#form').childElementCount) return;
  for (const p of Object.values(S.params)) {
    p.input?.setValue(S.values[p.name]);
    p.input?.closest('.param')?.classList.toggle('modified', !same(S.values[p.name], S.defaults[p.name]));
  }
}
