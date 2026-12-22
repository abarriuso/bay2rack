// Small controls the steps are built from.
import { t } from './i18n.js';
import { product } from './product.js';
import { h, svgEl } from './dom.js';
import { S, UI, saveUI } from './state.js';
import { update } from './edit.js';

// the help of a choice, "kind:value"
export const tipOf = (key) => product.help.option(key) || undefined;

// a choice that is off stays tappable: the tap shows why (tooltip.js), it changes nothing
export function choice(param, value, content, { cls = 'chip', tip, extra, disabled = false, flag = '' } = {}) {
  const active = S.values[param] === value;
  const b = h('button', {
    type: 'button', className: `${cls}${active ? ' active' : ''}${flag ? ' ' + flag : ''}${disabled ? ' off' : ''}`,
    onclick: () => { if (!disabled) update({ [param]: value, ...(extra ? extra(value) : {}) }); },
    dataset: { tip }, 'aria-pressed': String(active),
  }, content, disabled && tip ? h('span', { className: 'sr-only', textContent: `: ${tip}` }) : null);
  if (disabled) b.setAttribute('aria-disabled', 'true');
  return b;
}
export const chips = (param, values, label, tipPrefix) =>
  h('div', { className: 'chips' }, values.map((v) => choice(param, v, label(v), { tip: tipPrefix ? tipOf(tipPrefix + v) : undefined })));
export const segmented = (param, values, label, tip) =>
  h('div', { className: 'seg', dataset: { seg: param, tip } }, values.map((v) => choice(param, v, label(v), { cls: 'seg-btn' })));

export function cards(param, options, extra) {
  return h('div', { className: 'cards' }, options.map((o) => choice(param, o.value,
    [o.icon ? svgEl(o.icon) : null, h('strong', { textContent: o.label }), o.sub ? h('small', { textContent: o.sub }) : null],
    { cls: 'card-btn', extra, tip: o.tip })));
}

// options: [[value, label, disabled?]]; onPick(value) or update({param: value})
export function select(param, options, current, onPick) {
  const sel = h('select', { className: 'select', onchange: () => (onPick ? onPick(sel.value) : update({ [param]: sel.value })) },
    options.map(([v, l, off]) => h('option', { value: v, textContent: l, disabled: !!off })));
  sel.value = current ?? S.values[param];
  return sel;
}

// A list with long choices, its chosen one shown by a face over it: cut with an ellipsis where it does not fit (Safari
// cuts a list's own text mid-letter). The list stays the control - the taps, the keys, the screen reader; its own text
// is clear. Its value set from outside: sel.setValue(x).
export function faced(sel) {
  const face = h('span', { className: 'face', 'aria-hidden': 'true' });
  const show = () => { face.textContent = sel.selectedOptions[0]?.textContent ?? ''; };
  sel.addEventListener('change', show);
  sel.setValue = (x) => { sel.value = x; show(); };
  show();
  return h('span', { className: 'sel-face' }, sel, face);
}

// a switch; `hint`, a line under its name
export function toggle(label, on, set, hint = '') {
  return h('label', { className: 'toggle' },
    h('input', { type: 'checkbox', checked: on, onchange: (e) => set(e.target.checked) }), h('span', { className: 'track' }),
    h('span', {}, label, hint ? h('small', { className: 'toggle-hint', textContent: hint }) : null));
}

// a step: its title (with its help behind the i), and what it holds
const info = (key) => (product.help.step(key)
  ? h('button', { type: 'button', className: 'info', 'aria-label': `${t('aria_info')}: ${t('step_' + key)}`, textContent: 'i' }) : null);
const tipOfStep = (key) => ({ tip: product.help.step(key) || undefined, tipTitle: t('step_' + key) });
export function step(key, body) {
  return h('section', { className: 'step', dataset: { key } },
    h('header', { dataset: tipOfStep(key) }, h('h3', { id: 'q-' + key, textContent: t('step_' + key) }), info(key)),
    h('div', { className: 'body', role: 'group', 'aria-labelledby': 'q-' + key }, body));
}

// a step most people can leave as it is: closed, what it is set to on its title line, open when you want it
// (and it stays open across the re-renders, and the next visit)
export function foldStep(key, summary, body) {
  const open = new Set(UI.open ?? []);
  const d = h('details', { className: 'step fold', dataset: { key }, open: open.has(key) },
    h('summary', { dataset: tipOfStep(key) },
      h('h3', { id: 'q-' + key, textContent: t('step_' + key) }), h('span', { className: 'fold-sum', textContent: summary })),
    h('div', { className: 'body', role: 'group', 'aria-labelledby': 'q-' + key }, body));
  d.addEventListener('toggle', () => {
    const now = new Set(UI.open ?? []);
    if (d.open) now.add(key); else now.delete(key);
    UI.open = [...now];
    saveUI();
  });
  return d;
}

export const rowTitle = (key) => h('small', { className: 'row-title', textContent: t(key) });

// a slider + number box for one parameter, with its range from the .scad
export function sliderRow(name, label) {
  const p = S.params[name];
  const v = S.values[name];
  // (the wrapping label names the range only: the box gets its own name)
  const box = h('input', { type: 'number', className: 'num', min: p.min, max: p.max, step: p.step ?? 1, value: v, 'aria-label': label,
    onchange: () => update({ [name]: Number(box.value) }) });
  const range = h('input', { type: 'range', min: p.min, max: p.max, step: p.step ?? 1, value: v,
    oninput: () => { box.value = range.value; },
    onchange: () => update({ [name]: Number(range.value) }) });
  return h('label', { className: 'param', dataset: { tip: product.help.param(p) || undefined } },
    h('span', { className: 'name', textContent: label }), h('span', { className: 'slider' }, range, box));
}

export const withTitle = (sel, key) => { sel.dataset.title = key; return sel; };
