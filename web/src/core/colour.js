// The colour of the printed parts in the view: the filament, and the letters in a second one.
import { product } from './product.js';
import { t } from './i18n.js';
import { h } from './dom.js';
import { S, UI, saveUI, filamentHexes } from './state.js';
import { viewer, setColour } from './engine.js';
import { update } from './edit.js';
import { renderSteps } from './steps.js';
import { toggle } from './widgets.js';

// the colour of your filament: the presets and a picker for any other one
export function colourEditor() {
  const picker = h('input', { type: 'color', value: UI.custom, 'aria-label': t('fil_custom'),
    oninput: () => { setColour('custom', picker.value); label.classList.add('active'); },
    onchange: () => renderSteps() });
  const label = h('label', { className: `swatch custom${UI.filament === 'custom' ? ' active' : ''}`, title: t('fil_custom'),
    style: `--c:${UI.custom}` }, picker);
  const swatches = h('div', { className: 'swatches', dataset: { tip: t('filamentTip') } },
    Object.entries(product.filaments).map(([name, hex]) => h('button', {
      type: 'button', className: `swatch${UI.filament === name ? ' active' : ''}`, title: t('fil_' + name),
      'aria-label': t('fil_' + name), 'aria-pressed': String(UI.filament === name),
      style: `--c:#${hex[0].toString(16).padStart(6, '0')}`,
      onclick: () => { setColour(name); renderSteps(); },
    })), label);
  return swatches;
}

// multicolour: the letters print in a second filament, from their own STL files in the kit
export function multicolourEditor() {
  const multi = S.values.labels_multicolour;
  const lc = h('input', { type: 'color', value: UI.labelColour, 'aria-label': t('labelColour'),
    oninput: () => { UI.labelColour = lc.value; saveUI(); viewer?.setFilament(filamentHexes()); lcs.style.setProperty('--c', lc.value); } });
  const lcs = h('span', { className: 'swatch custom active', style: `--c:${UI.labelColour}` }, lc);
  return [toggle(t('multicolour'), multi, (on) => update({ labels_multicolour: on })),
    multi ? h('label', { className: 'param' }, h('span', { className: 'name', textContent: t('labelColour') }), lcs) : null,
    h('small', { className: 'hint', textContent: t(multi ? 'multicolourHint' : 'multicolourOff') })];
}
